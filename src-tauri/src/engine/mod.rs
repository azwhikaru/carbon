pub mod classify;
pub mod hash;
pub mod hls;
pub mod limiter;
pub mod media;
pub mod probe;
pub mod worker;
pub mod writer;

#[cfg(test)]
mod tests;

use crate::engine::classify::{
    normalize_category_priority, read_file_header, resolve_category_dir_with_context,
    sanitize_subfolder,
};
use crate::engine::hls::{is_hls_url_or_mime, run_hls_download};
use crate::engine::limiter::{SpeedLimiter, SpeedMeter};
use crate::engine::media::{is_video_page_url, resolve_media_url};
use crate::engine::probe::{
    apply_default_user_agent, apply_header_overrides, filename_from_url, parse_http_date,
    probe_url, probe_url_with_options, sanitize_filename, sanitize_headers,
};
use crate::engine::worker::{run_download, DownloadOptions, RunOutcome, SharedProgress};
use crate::engine::writer::{finalize_file_with_policy, unique_file_path};
use crate::models::{
    AddTaskRequest, AppSettings, CategoryRule, DownloadTask, GlobalStats, HeaderOverride,
    ProbeResult, ProgressTick, SpeedSample, TaskStats, TaskStatus,
};
use crate::storage::Storage;
use reqwest::Client;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tokio::sync::RwLock;
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

pub trait EventSink: Send + Sync + 'static {
    fn on_progress(&self, ticks: Vec<ProgressTick>);
    fn on_task_updated(&self, task: DownloadTask);
    fn on_tasks_changed(&self);
    fn on_summary(&self, active_count: usize, total_speed: u64);
}

#[derive(Default)]
pub struct NoopEventSink;

impl EventSink for NoopEventSink {
    fn on_progress(&self, _ticks: Vec<ProgressTick>) {}
    fn on_task_updated(&self, _task: DownloadTask) {}
    fn on_tasks_changed(&self) {}
    fn on_summary(&self, _active_count: usize, _total_speed: u64) {}
}

const MAX_RAW_SAMPLES: usize = 7200;
const MAX_DISPLAY_SAMPLES: usize = 60;

struct ActiveHandle {
    run_id: u64,
    cancel: CancellationToken,
    progress: SharedProgress,
    meter: SpeedMeter,
    net_meter: SpeedMeter,
    disk_meter: SpeedMeter,
    started_instant: Instant,
    raw_samples: Vec<SpeedSample>,
    peak_net_bps: u64,
    peak_disk_bps: u64,
    tick_counter: u64,
}

fn downsample_samples(samples: &[SpeedSample], max_points: usize) -> Vec<SpeedSample> {
    if samples.len() <= max_points || max_points == 0 {
        return samples.to_vec();
    }
    let mut out = Vec::with_capacity(max_points);
    let len = samples.len();
    for i in 0..max_points {
        let start = i * len / max_points;
        let end = ((i + 1) * len / max_points).max(start + 1).min(len);
        let slice = &samples[start..end];
        let count = slice.len() as u64;
        let avg_net = slice.iter().map(|s| s.net_bps).sum::<u64>() / count;
        let avg_disk = slice.iter().map(|s| s.disk_bps).sum::<u64>() / count;
        out.push(SpeedSample {
            net_bps: avg_net,
            disk_bps: avg_disk,
        });
    }
    out
}

fn snapshot_active_stats(handle: &ActiveHandle, prior: &TaskStats, total_bytes: u64) -> TaskStats {
    let run_ms = handle.started_instant.elapsed().as_millis() as u64;
    let duration_ms = prior.duration_ms.saturating_add(run_ms);
    let avg_net_bps = if duration_ms > 0 {
        total_bytes.saturating_mul(1000) / duration_ms
    } else {
        prior.avg_net_bps
    };
    let avg_disk_bps = if duration_ms > 0 {
        total_bytes.saturating_mul(1000) / duration_ms
    } else {
        prior.avg_disk_bps
    };
    let mut combined = prior.samples.clone();
    combined.extend(handle.raw_samples.iter().cloned());
    let samples = downsample_samples(&combined, MAX_DISPLAY_SAMPLES);
    TaskStats {
        peak_net_bps: prior.peak_net_bps.max(handle.peak_net_bps),
        avg_net_bps,
        peak_disk_bps: prior.peak_disk_bps.max(handle.peak_disk_bps),
        avg_disk_bps,
        duration_ms,
        samples,
    }
}

struct EngineState {
    tasks: Vec<DownloadTask>,
    settings: AppSettings,
    global_stats: GlobalStats,
    client: Client,
    active: HashMap<String, ActiveHandle>,
    next_run_id: u64,
    dirty_persist: bool,
}

#[derive(Clone)]
pub struct DownloadEngine {
    inner: Arc<EngineInner>,
}

struct EngineInner {
    state: RwLock<EngineState>,
    limiter: Arc<SpeedLimiter>,
    storage: Storage,
    sink: Arc<dyn EventSink>,
    shutdown: CancellationToken,
}

pub fn now_millis() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

pub fn build_http_client(settings: &AppSettings) -> Result<Client, String> {
    let mut builder = Client::builder()
        .connect_timeout(Duration::from_secs(settings.timeout_secs.clamp(5, 120)))
        .danger_accept_invalid_certs(settings.ignore_tls_errors)
        .pool_max_idle_per_host(16)
        .redirect(reqwest::redirect::Policy::limited(10));

    match settings.proxy_mode.as_str() {
        "none" => {
            builder = builder.no_proxy();
        }
        "custom" => {
            let raw = settings.proxy_url.trim();
            if raw.is_empty() {
                return Err("Proxy address is required".to_string());
            }
            let normalized = if raw.contains("://") {
                raw.to_string()
            } else {
                format!("http://{raw}")
            };
            let mut proxy = reqwest::Proxy::all(&normalized)
                .map_err(|e| format!("Invalid proxy address: {e}"))?;
            let user = settings.proxy_username.trim();
            if !user.is_empty() {
                proxy = proxy.basic_auth(user, &settings.proxy_password);
            }
            builder = builder.proxy(proxy);
        }
        _ => {}
    }

    builder
        .build()
        .map_err(|e| format!("Failed to build HTTP client: {e}"))
}

pub fn normalize_category_rules(rules: Vec<CategoryRule>) -> Vec<CategoryRule> {
    rules
        .into_iter()
        .map(|r| {
            let folder = sanitize_subfolder(&r.folder);
            let extensions: Vec<String> = r
                .extensions
                .into_iter()
                .map(|e| e.trim().trim_start_matches('.').to_ascii_lowercase())
                .filter(|e| !e.is_empty())
                .collect();
            let id = if r.id.trim().is_empty() {
                Uuid::new_v4().to_string()
            } else {
                r.id.trim().to_string()
            };
            CategoryRule {
                id,
                folder,
                extensions,
            }
        })
        .collect()
}

pub fn normalize_header_overrides(rules: Vec<HeaderOverride>) -> Vec<HeaderOverride> {
    rules
        .into_iter()
        .map(|r| HeaderOverride {
            id: if r.id.trim().is_empty() {
                Uuid::new_v4().to_string()
            } else {
                r.id.trim().to_string()
            },
            name: r.name.trim().to_string(),
            value: r.value.trim().to_string(),
            enabled: r.enabled,
        })
        .collect()
}

pub fn record_completed_task(stats: &mut GlobalStats, task: &DownloadTask) {
    let size = task.total_size.unwrap_or(task.downloaded);
    let duration_ms = task.stats.duration_ms;
    let peak_net = task.stats.peak_net_bps.max(task.stats.avg_net_bps);
    let peak_disk = task.stats.peak_disk_bps.max(task.stats.avg_disk_bps);

    stats.total_files = stats.total_files.saturating_add(1);
    stats.total_bytes = stats.total_bytes.saturating_add(size);
    stats.total_duration_ms = stats.total_duration_ms.saturating_add(duration_ms);

    if size > 0 && size >= stats.largest_file_bytes {
        stats.largest_file_bytes = size;
        stats.largest_file_name = task.filename.clone();
    }
    if peak_net > 0 && peak_net >= stats.peak_speed_bps {
        stats.peak_speed_bps = peak_net;
        stats.peak_speed_file = task.filename.clone();
    }
    if duration_ms > 0 && duration_ms >= stats.longest_duration_ms {
        stats.longest_duration_ms = duration_ms;
        stats.longest_duration_file = task.filename.clone();
    }
    stats.peak_disk_bps = stats.peak_disk_bps.max(peak_disk);
    if let Some(done_at) = task.completed_at {
        stats.last_completed_at = Some(
            stats
                .last_completed_at
                .map(|prev| prev.max(done_at))
                .unwrap_or(done_at),
        );
    }
}

pub fn resolve_category_dir(base_dir: &Path, filename: &str, settings: &AppSettings) -> PathBuf {
    resolve_category_dir_with_context(base_dir, filename, None, None, settings)
}

impl DownloadEngine {
    pub fn new(storage: Storage, sink: Arc<dyn EventSink>) -> Self {
        let settings = storage.load_settings();
        let tasks = storage.load_tasks();
        let global_stats = match storage.load_stats() {
            Some(s) => s,
            None => {
                let mut seeded = GlobalStats::default();
                for t in &tasks {
                    if t.status == TaskStatus::Completed {
                        record_completed_task(&mut seeded, t);
                    }
                }
                let _ = storage.save_stats(&seeded);
                seeded
            }
        };
        let limiter = Arc::new(SpeedLimiter::new(settings.speed_limit_bps));
        let client = build_http_client(&settings)
            .or_else(|_| {
                let fallback = AppSettings {
                    proxy_mode: "system".to_string(),
                    ..Default::default()
                };
                build_http_client(&fallback)
            })
            .expect("failed to build HTTP client");

        let inner = Arc::new(EngineInner {
            state: RwLock::new(EngineState {
                tasks,
                settings,
                global_stats,
                client,
                active: HashMap::new(),
                next_run_id: 1,
                dirty_persist: false,
            }),
            limiter,
            storage,
            sink,
            shutdown: CancellationToken::new(),
        });

        let engine = Self { inner };
        engine.spawn_ticker();
        engine
    }

    pub async fn http_client(&self) -> Client {
        self.inner.state.read().await.client.clone()
    }

    fn spawn_ticker(&self) {
        let inner = self.inner.clone();
        tokio::spawn(async move {
            let mut interval = tokio::time::interval(Duration::from_millis(250));
            let mut last_persist = Instant::now();
            let mut last_active_count = 0usize;
            let mut last_total_speed = 0u64;

            loop {
                tokio::select! {
                    _ = inner.shutdown.cancelled() => break,
                    _ = interval.tick() => {}
                }

                let now = Instant::now();
                let mut ticks = Vec::new();
                let mut total_speed = 0u64;
                let active_count: usize;
                let mut should_persist = false;
                let tasks_to_save: Option<Vec<DownloadTask>>;

                {
                    let mut st = inner.state.write().await;
                    let active_ids: Vec<String> = st.active.keys().cloned().collect();
                    active_count = active_ids.len();

                    for id in active_ids {
                        let (dl, total, segs, speed, disk_speed, eta, sample) =
                            if let Some(handle) = st.active.get_mut(&id) {
                                let (dl, total, segs) = handle.progress.snapshot();
                                let (net_bytes, disk_bytes) = handle.progress.io_snapshot();
                                let dl_speed = handle.meter.record(dl, now);
                                let net_speed_raw = handle.net_meter.record(net_bytes, now);
                                let net_speed = net_speed_raw.max(dl_speed);
                                let disk_speed = handle.disk_meter.record(disk_bytes, now);
                                let eta = SpeedMeter::compute_eta(net_speed, dl, total);

                                handle.peak_net_bps = handle.peak_net_bps.max(net_speed);
                                handle.peak_disk_bps = handle.peak_disk_bps.max(disk_speed);
                                handle.tick_counter += 1;

                                let sample = if handle.tick_counter % 2 == 0 {
                                    let s = SpeedSample {
                                        net_bps: net_speed,
                                        disk_bps: disk_speed,
                                    };
                                    if handle.raw_samples.len() < MAX_RAW_SAMPLES {
                                        handle.raw_samples.push(s.clone());
                                    } else {
                                        handle.raw_samples.remove(0);
                                        handle.raw_samples.push(s.clone());
                                    }
                                    Some(s)
                                } else {
                                    None
                                };
                                (dl, total, segs, net_speed, disk_speed, eta, sample)
                            } else {
                                continue;
                            };
                        total_speed += speed;

                        let peak_net = st.active.get(&id).map(|h| h.peak_net_bps).unwrap_or(0);
                        let peak_disk = st.active.get(&id).map(|h| h.peak_disk_bps).unwrap_or(0);

                        if let Some(task) = st.tasks.iter_mut().find(|t| t.id == id) {
                            if task.status != TaskStatus::Downloading {
                                continue;
                            }
                            task.downloaded = dl;
                            task.total_size = total;
                            task.speed = speed;
                            task.disk_speed = disk_speed;
                            task.eta = eta;
                            task.segments = segs.clone();
                            task.stats.peak_net_bps = task.stats.peak_net_bps.max(peak_net);
                            task.stats.peak_disk_bps = task.stats.peak_disk_bps.max(peak_disk);
                            if let Some(ref s) = sample {
                                task.stats.samples.push(s.clone());
                                if task.stats.samples.len() > MAX_DISPLAY_SAMPLES {
                                    let drain = task.stats.samples.len() - MAX_DISPLAY_SAMPLES;
                                    task.stats.samples.drain(0..drain);
                                }
                            }
                        }

                        ticks.push(ProgressTick {
                            id,
                            downloaded: dl,
                            total_size: total,
                            speed,
                            disk_speed,
                            eta,
                            segments: segs,
                            sample,
                        });
                    }

                    if (active_count > 0 || st.dirty_persist)
                        && now.duration_since(last_persist) >= Duration::from_millis(1500)
                    {
                        should_persist = true;
                        st.dirty_persist = false;
                    }

                    tasks_to_save = if should_persist {
                        Some(st.tasks.clone())
                    } else {
                        None
                    };
                }

                if !ticks.is_empty() {
                    inner.sink.on_progress(ticks);
                }

                if active_count != last_active_count || total_speed != last_total_speed {
                    last_active_count = active_count;
                    last_total_speed = total_speed;
                    inner.sink.on_summary(active_count, total_speed);
                }

                if let Some(snapshot) = tasks_to_save {
                    last_persist = now;
                    let storage = inner.storage.clone();
                    let _ = tokio::task::spawn_blocking(move || storage.save_tasks(&snapshot)).await;
                }
            }
        });
    }

    pub async fn probe(
        &self,
        url: &str,
        headers: Option<HashMap<String, String>>,
    ) -> Result<ProbeResult, String> {
        let mut filtered = headers.map(|h| sanitize_headers(&h)).unwrap_or_default();
        let settings = self.get_settings().await;
        apply_default_user_agent(&mut filtered, &settings.user_agent);
        apply_header_overrides(&mut filtered, &settings.header_overrides);
        let client = self.http_client().await;
        probe_url(&client, url, &filtered).await
    }

    pub async fn list_tasks(&self) -> Vec<DownloadTask> {
        let tasks = {
            let st = self.inner.state.read().await;
            st.tasks.clone()
        };
        tokio::task::spawn_blocking(move || {
            let mut list = tasks;
            for t in &mut list {
                t.file_missing = t.status == TaskStatus::Completed
                    && !Path::new(&t.file_path).exists();
            }
            list
        })
        .await
        .unwrap_or_default()
    }

    pub async fn get_task(&self, id: &str) -> Option<DownloadTask> {
        let task = {
            let st = self.inner.state.read().await;
            st.tasks.iter().find(|t| t.id == id).cloned()
        }?;
        tokio::task::spawn_blocking(move || {
            let mut t = task;
            t.file_missing =
                t.status == TaskStatus::Completed && !Path::new(&t.file_path).exists();
            t
        })
        .await
        .ok()
    }

    pub async fn summary(&self) -> (usize, u64) {
        let st = self.inner.state.read().await;
        let active_count = st.active.len();
        let total_speed: u64 = st
            .tasks
            .iter()
            .filter(|t| t.status == TaskStatus::Downloading)
            .map(|t| t.speed)
            .sum();
        (active_count, total_speed)
    }

    pub async fn get_settings(&self) -> AppSettings {
        self.inner.state.read().await.settings.clone()
    }

    pub async fn get_global_stats(&self) -> GlobalStats {
        self.inner.state.read().await.global_stats.clone()
    }

    pub async fn reset_global_stats(&self) -> Result<GlobalStats, String> {
        let empty = GlobalStats::default();
        {
            let mut st = self.inner.state.write().await;
            st.global_stats = empty.clone();
        }
        let storage = self.inner.storage.clone();
        let to_save = empty.clone();
        tokio::task::spawn_blocking(move || storage.save_stats(&to_save))
            .await
            .map_err(|e| e.to_string())?
            .map_err(|e| e.to_string())?;
        Ok(empty)
    }

    pub async fn update_settings(&self, mut next: AppSettings) -> Result<AppSettings, String> {
        next.segments = next.segments.clamp(1, 64);
        next.max_concurrent = next.max_concurrent.clamp(1, 16);
        if !matches!(next.proxy_mode.as_str(), "system" | "none" | "custom") {
            next.proxy_mode = "system".to_string();
        }
        next.proxy_url = next.proxy_url.trim().to_string();
        next.proxy_username = next.proxy_username.trim().to_string();
        next.user_agent = next.user_agent.trim().to_string();
        if !matches!(next.verify_effect.as_str(), "wave" | "confetti" | "none") {
            next.verify_effect = "wave".to_string();
        }
        next.category_priority = normalize_category_priority(next.category_priority);
        next.category_rules = normalize_category_rules(next.category_rules);
        next.header_overrides = normalize_header_overrides(next.header_overrides);
        if !matches!(next.file_conflict.as_str(), "rename" | "overwrite" | "skip") {
            next.file_conflict = "rename".to_string();
        }
        next.max_retries = next.max_retries.min(10);
        next.timeout_secs = next.timeout_secs.clamp(5, 120);
        if !matches!(next.update_channel.as_str(), "stable" | "rolling") {
            next.update_channel = "stable".to_string();
        }
        if next.download_dir.trim().is_empty() {
            next.download_dir = crate::storage::default_download_dir()
                .to_string_lossy()
                .to_string();
        }

        // Validate and rebuild HTTP client before mutating active settings
        let new_client = build_http_client(&next)?;
        self.inner.limiter.set_limit(next.speed_limit_bps);

        {
            let mut st = self.inner.state.write().await;
            st.settings = next.clone();
            st.client = new_client;
        }

        let storage = self.inner.storage.clone();
        let to_save = next.clone();
        tokio::task::spawn_blocking(move || storage.save_settings(&to_save))
            .await
            .map_err(|e| e.to_string())?
            .map_err(|e| e.to_string())?;

        self.schedule().await;
        Ok(next)
    }

    pub async fn add_task(&self, req: AddTaskRequest) -> Result<DownloadTask, String> {
        let trimmed_url = req.url.trim().to_string();
        if trimmed_url.is_empty() {
            return Err("URL is required".to_string());
        }
        let parsed = url::Url::parse(&trimmed_url).map_err(|e| format!("Invalid URL: {e}"))?;
        if !matches!(parsed.scheme(), "http" | "https") {
            return Err("Unsupported URL scheme".to_string());
        }

        let mut headers = req
            .headers
            .as_ref()
            .map(sanitize_headers)
            .unwrap_or_default();

        let settings = self.get_settings().await;
        apply_default_user_agent(&mut headers, &settings.user_agent);
        apply_header_overrides(&mut headers, &settings.header_overrides);
        let has_override_name = req
            .filename
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .is_some();

        let desired_name = req
            .filename
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(sanitize_filename)
            .or_else(|| filename_from_url(&trimmed_url).map(|n| sanitize_filename(&n)))
            .unwrap_or_else(|| "download".to_string());

        let explicit_dir = req
            .save_dir
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty());

        let save_path = match explicit_dir {
            Some(dir) if Path::new(dir) != Path::new(&settings.download_dir) => {
                PathBuf::from(dir)
            }
            _ => resolve_category_dir(Path::new(&settings.download_dir), &desired_name, &settings),
        };
        let save_dir = save_path.to_string_lossy().to_string();

        let _ = fs::create_dir_all(&save_path);

        let final_path = if has_override_name {
            unique_file_path(&save_path, &desired_name)
        } else {
            save_path.join(&desired_name)
        };
        let final_name = final_path
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or(desired_name);

        let id = Uuid::new_v4().to_string();
        let temp_path = save_path.join(format!(".{id}.carbonpart"));
        let auto_start = req.auto_start.unwrap_or(true);

        // Insert into queue IMMEDIATELY so task always appears in the list even if cancelled/paused early
        let task = DownloadTask {
            id: id.clone(),
            url: trimmed_url.clone(),
            final_url: trimmed_url,
            filename: final_name,
            save_dir,
            file_path: final_path.to_string_lossy().to_string(),
            temp_path: temp_path.to_string_lossy().to_string(),
            total_size: None,
            downloaded: 0,
            speed: 0,
            disk_speed: 0,
            eta: None,
            status: if auto_start {
                TaskStatus::Queued
            } else {
                TaskStatus::Paused
            },
            supports_range: false,
            etag: None,
            last_modified: None,
            mime: None,
            headers,
            segments: Vec::new(),
            error: None,
            created_at: now_millis(),
            started_at: None,
            completed_at: None,
            filename_locked: has_override_name,
            file_missing: false,
            stats: TaskStats::default(),
        };

        {
            let mut st = self.inner.state.write().await;
            st.tasks.insert(0, task.clone());
        }

        self.persist_now().await;
        self.inner.sink.on_task_updated(task.clone());
        self.inner.sink.on_tasks_changed();

        if auto_start {
            self.schedule().await;
        }

        Ok(self.get_task(&id).await.unwrap_or(task))
    }

    pub async fn update_and_start_task(
        &self,
        id: &str,
        filename: Option<String>,
        save_dir: Option<String>,
    ) -> Result<DownloadTask, String> {
        let updated = {
            let mut st = self.inner.state.write().await;
            let settings = st.settings.clone();
            let task = st
                .tasks
                .iter_mut()
                .find(|t| t.id == id)
                .ok_or_else(|| "Task not found".to_string())?;

            let name = filename
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(sanitize_filename)
                .unwrap_or_else(|| task.filename.clone());
            if filename.as_deref().map(str::trim).filter(|s| !s.is_empty()).is_some() {
                task.filename_locked = true;
            }

            let dir_path = match save_dir.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                Some(d) if Path::new(d) != Path::new(&settings.download_dir) => PathBuf::from(d),
                _ => resolve_category_dir(Path::new(&settings.download_dir), &name, &settings),
            };
            let _ = fs::create_dir_all(&dir_path);

            let final_path = unique_file_path(&dir_path, &name);
            task.filename = final_path
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or(name);
            task.save_dir = dir_path.to_string_lossy().to_string();
            task.file_path = final_path.to_string_lossy().to_string();
            task.temp_path = dir_path
                .join(format!(".{}.carbonpart", task.id))
                .to_string_lossy()
                .to_string();
            task.status = TaskStatus::Queued;
            task.error = None;
            task.clone()
        };

        self.persist_now().await;
        self.inner.sink.on_task_updated(updated.clone());
        self.schedule().await;
        Ok(self.get_task(id).await.unwrap_or(updated))
    }

    pub async fn pause_task(&self, id: &str) -> Result<(), String> {
        let updated = {
            let mut st = self.inner.state.write().await;
            let removed_handle = st.active.remove(id);
            if let Some(ref handle) = removed_handle {
                handle.cancel.cancel();
            }
            if let Some(task) = st.tasks.iter_mut().find(|t| t.id == id) {
                if let Some(ref handle) = removed_handle {
                    let (dl, total, segs) = handle.progress.snapshot();
                    task.downloaded = dl;
                    task.total_size = total;
                    task.segments = segs;
                    task.stats = snapshot_active_stats(handle, &task.stats, dl);
                }
                if matches!(task.status, TaskStatus::Queued | TaskStatus::Downloading) {
                    task.status = TaskStatus::Paused;
                    task.speed = 0;
                    task.disk_speed = 0;
                    task.eta = None;
                    Some(task.clone())
                } else {
                    None
                }
            } else {
                return Err("Task not found".to_string());
            }
        };

        if let Some(t) = updated {
            self.persist_now().await;
            self.inner.sink.on_task_updated(t);
            self.schedule().await;
        }
        Ok(())
    }

    pub async fn pause_tasks(&self, ids: &[String]) {
        let id_set: std::collections::HashSet<&str> = ids.iter().map(String::as_str).collect();
        let changed = {
            let mut st = self.inner.state.write().await;
            let mut removed_handles: HashMap<String, ActiveHandle> = HashMap::new();
            for id in &id_set {
                if let Some(handle) = st.active.remove(*id) {
                    handle.cancel.cancel();
                    removed_handles.insert((*id).to_string(), handle);
                }
            }
            let mut changed = Vec::new();
            for task in &mut st.tasks {
                if !id_set.contains(task.id.as_str()) {
                    continue;
                }
                if let Some(handle) = removed_handles.get(&task.id) {
                    let (dl, total, segs) = handle.progress.snapshot();
                    task.downloaded = dl;
                    task.total_size = total;
                    task.segments = segs;
                    task.stats = snapshot_active_stats(handle, &task.stats, dl);
                }
                if matches!(task.status, TaskStatus::Queued | TaskStatus::Downloading) {
                    task.status = TaskStatus::Paused;
                    task.speed = 0;
                    task.disk_speed = 0;
                    task.eta = None;
                    changed.push(task.clone());
                }
            }
            changed
        };

        if !changed.is_empty() {
            self.persist_now().await;
            for t in changed {
                self.inner.sink.on_task_updated(t);
            }
            self.schedule().await;
        }
    }

    pub async fn resume_task(&self, id: &str) -> Result<(), String> {
        let updated = {
            let mut st = self.inner.state.write().await;
            if let Some(task) = st.tasks.iter_mut().find(|t| t.id == id) {
                if matches!(task.status, TaskStatus::Paused | TaskStatus::Error) {
                    task.status = TaskStatus::Queued;
                    task.error = None;
                    task.speed = 0;
                    task.disk_speed = 0;
                    task.eta = None;
                    Some(task.clone())
                } else {
                    None
                }
            } else {
                return Err("Task not found".to_string());
            }
        };

        if let Some(t) = updated {
            self.persist_now().await;
            self.inner.sink.on_task_updated(t);
            self.schedule().await;
        }
        Ok(())
    }

    pub async fn resume_tasks(&self, ids: &[String]) {
        let id_set: std::collections::HashSet<&str> = ids.iter().map(String::as_str).collect();
        let changed = {
            let mut st = self.inner.state.write().await;
            let mut changed = Vec::new();
            for task in &mut st.tasks {
                if id_set.contains(task.id.as_str())
                    && matches!(task.status, TaskStatus::Paused | TaskStatus::Error)
                {
                    task.status = TaskStatus::Queued;
                    task.error = None;
                    task.speed = 0;
                    task.disk_speed = 0;
                    task.eta = None;
                    changed.push(task.clone());
                }
            }
            changed
        };

        if !changed.is_empty() {
            self.persist_now().await;
            for t in changed {
                self.inner.sink.on_task_updated(t);
            }
            self.schedule().await;
        }
    }

    pub async fn retry_task(&self, id: &str) -> Result<(), String> {
        let (temp_to_remove, updated) = {
            let mut st = self.inner.state.write().await;
            if let Some(handle) = st.active.remove(id) {
                handle.cancel.cancel();
            }
            if let Some(task) = st.tasks.iter_mut().find(|t| t.id == id) {
                let temp = PathBuf::from(&task.temp_path);
                task.downloaded = 0;
                task.speed = 0;
                task.disk_speed = 0;
                task.eta = None;
                task.segments.clear();
                task.error = None;
                task.started_at = None;
                task.completed_at = None;
                task.stats = TaskStats::default();
                task.status = TaskStatus::Queued;
                (Some(temp), Some(task.clone()))
            } else {
                return Err("Task not found".to_string());
            }
        };

        if let Some(temp) = temp_to_remove {
            let _ = fs::remove_file(&temp);
            hls::cleanup_hls_cache(&temp);
        }
        if let Some(t) = updated {
            self.persist_now().await;
            self.inner.sink.on_task_updated(t);
            self.schedule().await;
        }
        Ok(())
    }

    pub async fn pause_all(&self) {
        let changed = {
            let mut st = self.inner.state.write().await;
            let active_map: HashMap<String, ActiveHandle> = st.active.drain().collect();
            for handle in active_map.values() {
                handle.cancel.cancel();
            }
            let mut changed = Vec::new();
            for task in &mut st.tasks {
                if let Some(handle) = active_map.get(&task.id) {
                    let (dl, total, segs) = handle.progress.snapshot();
                    task.downloaded = dl;
                    task.total_size = total;
                    task.segments = segs;
                    task.stats = snapshot_active_stats(handle, &task.stats, dl);
                }
                if matches!(task.status, TaskStatus::Queued | TaskStatus::Downloading) {
                    task.status = TaskStatus::Paused;
                    task.speed = 0;
                    task.disk_speed = 0;
                    task.eta = None;
                    changed.push(task.clone());
                }
            }
            changed
        };

        if !changed.is_empty() {
            self.persist_now().await;
            for t in changed {
                self.inner.sink.on_task_updated(t);
            }
        }
    }

    pub async fn resume_all(&self) {
        let changed = {
            let mut st = self.inner.state.write().await;
            let mut changed = Vec::new();
            for task in &mut st.tasks {
                if task.status == TaskStatus::Paused {
                    task.status = TaskStatus::Queued;
                    task.error = None;
                    changed.push(task.clone());
                }
            }
            changed
        };

        if !changed.is_empty() {
            self.persist_now().await;
            for t in changed {
                self.inner.sink.on_task_updated(t);
            }
            self.schedule().await;
        }
    }

    pub async fn retry_all_failed(&self) {
        let mut temps = Vec::new();
        let changed = {
            let mut st = self.inner.state.write().await;
            let mut changed = Vec::new();
            for task in &mut st.tasks {
                if task.status == TaskStatus::Error {
                    temps.push(PathBuf::from(&task.temp_path));
                    task.downloaded = 0;
                    task.speed = 0;
                    task.eta = None;
                    task.segments.clear();
                    task.error = None;
                    task.completed_at = None;
                    task.status = TaskStatus::Queued;
                    changed.push(task.clone());
                }
            }
            changed
        };

        for temp in temps {
            let _ = fs::remove_file(&temp);
            hls::cleanup_hls_cache(&temp);
        }

        if !changed.is_empty() {
            self.persist_now().await;
            for t in changed {
                self.inner.sink.on_task_updated(t);
            }
            self.schedule().await;
        }
    }

    pub async fn delete_task(&self, id: &str, delete_file: bool) -> Result<(), String> {
        let count = self.delete_tasks(&[id.to_string()], delete_file).await?;
        if count == 0 {
            return Err("Task not found".to_string());
        }
        Ok(())
    }

    pub async fn delete_tasks(&self, ids: &[String], delete_file: bool) -> Result<usize, String> {
        if ids.is_empty() {
            return Ok(0);
        }
        let id_set: std::collections::HashSet<&str> = ids.iter().map(String::as_str).collect();
        let (removed_tasks, cancels) = {
            let mut st = self.inner.state.write().await;
            let mut cancels = Vec::new();
            for id in &id_set {
                if let Some(h) = st.active.remove(*id) {
                    cancels.push(h.cancel);
                }
            }
            let mut removed = Vec::new();
            let mut kept = Vec::with_capacity(st.tasks.len());
            for task in st.tasks.drain(..) {
                if id_set.contains(task.id.as_str()) {
                    removed.push(task);
                } else {
                    kept.push(task);
                }
            }
            st.tasks = kept;
            (removed, cancels)
        };

        let removed_count = removed_tasks.len();
        if removed_count == 0 {
            return Ok(0);
        }

        if !cancels.is_empty() {
            for tok in cancels {
                tok.cancel();
            }
            // Brief wait so workers release file handles on Windows before unlinking
            tokio::time::sleep(Duration::from_millis(80)).await;
        }

        for removed in removed_tasks {
            if removed.status != TaskStatus::Completed {
                let _ = fs::remove_file(&removed.temp_path);
                hls::cleanup_hls_cache(Path::new(&removed.temp_path));
            }
            if delete_file && removed.status == TaskStatus::Completed {
                let _ = fs::remove_file(&removed.file_path);
            }
        }

        self.persist_now().await;
        self.inner.sink.on_tasks_changed();
        self.schedule().await;
        Ok(removed_count)
    }

    pub async fn clear_completed(&self) {
        let removed_count = {
            let mut st = self.inner.state.write().await;
            let before = st.tasks.len();
            st.tasks.retain(|t| t.status != TaskStatus::Completed);
            before - st.tasks.len()
        };

        if removed_count > 0 {
            self.persist_now().await;
            self.inner.sink.on_tasks_changed();
        }
    }

    pub async fn schedule(&self) {
        let to_spawn: Vec<(DownloadTask, usize, u64, CancellationToken, SharedProgress)> = {
            let mut st = self.inner.state.write().await;
            let max_concurrent = st.settings.max_concurrent.max(1);
            let segs_cfg = st.settings.segments.max(1);
            let mut slots = max_concurrent.saturating_sub(st.active.len());
            if slots == 0 {
                return;
            }

            let mut list = Vec::new();
            let mut changed_indices = Vec::new();

            for (idx, task) in st.tasks.iter().enumerate() {
                if slots == 0 {
                    break;
                }
                if task.status == TaskStatus::Queued && !st.active.contains_key(&task.id) {
                    changed_indices.push(idx);
                    slots -= 1;
                }
            }

            for idx in changed_indices {
                let run_id = st.next_run_id;
                st.next_run_id = st.next_run_id.wrapping_add(1).max(1);
                let (task_clone, task_id, progress) = {
                    let task = &mut st.tasks[idx];
                    task.status = TaskStatus::Downloading;
                    task.error = None;
                    task.speed = 0;
                    task.disk_speed = 0;
                    task.eta = None;
                    if task.started_at.is_none() {
                        task.started_at = Some(now_millis());
                    }
                    let progress = SharedProgress::from_task(task);
                    (task.clone(), task.id.clone(), progress)
                };
                let cancel = CancellationToken::new();
                st.active.insert(
                    task_id,
                    ActiveHandle {
                        run_id,
                        cancel: cancel.clone(),
                        progress: progress.clone(),
                        meter: SpeedMeter::new(),
                        net_meter: SpeedMeter::new(),
                        disk_meter: SpeedMeter::new(),
                        started_instant: Instant::now(),
                        raw_samples: Vec::new(),
                        peak_net_bps: 0,
                        peak_disk_bps: 0,
                        tick_counter: 0,
                    },
                );
                list.push((task_clone, segs_cfg, run_id, cancel, progress));
            }
            list
        };

        for (task, segs_cfg, run_id, cancel, progress) in to_spawn {
            self.inner.sink.on_task_updated(task.clone());
            self.spawn_worker(task, segs_cfg, run_id, cancel, progress);
        }
    }

    fn spawn_worker(
        &self,
        mut task: DownloadTask,
        segs_cfg: usize,
        run_id: u64,
        cancel: CancellationToken,
        progress: SharedProgress,
    ) {
        let engine = self.clone();
        let limiter = self.inner.limiter.clone();
        let task_id = task.id.clone();

        tokio::spawn(async move {
            let client = engine.http_client().await;
            let settings = engine.get_settings().await;
            apply_header_overrides(&mut task.headers, &settings.header_overrides);

            // Step 1: Deferred media extraction & probe inside worker so enqueue is instant
            let outcome = if task.total_size.is_none()
                && task.downloaded == 0
                && task.segments.is_empty()
            {
                let mut resolved_name_hint: Option<String> = None;
                if is_video_page_url(&task.url) && !is_hls_url_or_mime(&task.final_url, task.mime.as_deref()) {
                    let media_res = tokio::select! {
                        _ = cancel.cancelled() => None,
                        r = resolve_media_url(&client, &task.url, &task.headers, &settings) => r,
                    };
                    if cancel.is_cancelled() {
                        RunOutcome::Paused
                    } else {
                        if let Some(media) = media_res {
                            task.final_url = media.direct_url;
                            task.headers = media.headers;
                            apply_header_overrides(&mut task.headers, &settings.header_overrides);
                            resolved_name_hint = media.filename;
                        }
                        if is_hls_url_or_mime(&task.final_url, task.mime.as_deref()) {
                            engine.apply_hls_meta(&mut task, resolved_name_hint.as_deref(), &settings).await;
                            run_hls_download(client, task, segs_cfg, limiter, cancel, progress.clone()).await
                        } else {
                            engine.probe_and_run(client, task, resolved_name_hint.as_deref(), segs_cfg, limiter, cancel, progress.clone()).await
                        }
                    }
                } else if is_hls_url_or_mime(&task.final_url, task.mime.as_deref()) {
                    engine.apply_hls_meta(&mut task, None, &settings).await;
                    run_hls_download(client, task, segs_cfg, limiter, cancel, progress.clone()).await
                } else {
                    engine.probe_and_run(client, task, None, segs_cfg, limiter, cancel, progress.clone()).await
                }
            } else if is_hls_url_or_mime(&task.final_url, task.mime.as_deref()) {
                run_hls_download(client, task, segs_cfg, limiter, cancel, progress.clone()).await
            } else {
                let opts = DownloadOptions {
                    max_retries: settings.max_retries,
                    preallocate: settings.preallocate_file,
                    conflict_policy: settings.file_conflict.clone(),
                };
                run_download(client, task, segs_cfg, limiter, cancel, progress.clone(), opts).await
            };

            let (dl, total, segs) = progress.snapshot();
            let mut stats_to_save: Option<GlobalStats> = None;
            let updated = {
                let mut st = engine.inner.state.write().await;
                let matches_run = st
                    .active
                    .get(&task_id)
                    .map(|h| h.run_id == run_id)
                    .unwrap_or(false);
                if !matches_run {
                    // Task was already paused, retried, resumed with a newer run, or deleted
                    None
                } else {
                    let handle = st.active.remove(&task_id).expect("checked above");
                    let mut completed_snapshot: Option<DownloadTask> = None;
                    let task_updated = if let Some(t) = st.tasks.iter_mut().find(|t| t.id == task_id) {
                        t.downloaded = dl;
                        t.total_size = total;
                        t.segments = segs;
                        t.speed = 0;
                        t.disk_speed = 0;
                        t.eta = None;

                        match outcome {
                            RunOutcome::Completed {
                                final_path,
                                total_size,
                            } => {
                                let mut resolved_path = final_path;
                                let mut resolved_save_dir = t.save_dir.clone();
                                let mut resolved_name = resolved_path
                                    .file_name()
                                    .map(|n| n.to_string_lossy().to_string())
                                    .unwrap_or_else(|| t.filename.clone());

                                if settings.organize_by_category && settings.classify_by_signature {
                                    let base_dir = PathBuf::from(&settings.download_dir);
                                    let cur_dir = Path::new(&t.save_dir);
                                    let inside_base =
                                        cur_dir == base_dir || cur_dir.parent() == Some(base_dir.as_path());
                                    if inside_base {
                                        let path_for_read = resolved_path.clone();
                                        let header_bytes = tokio::task::spawn_blocking(move || {
                                            read_file_header(&path_for_read)
                                        })
                                        .await
                                        .ok()
                                        .flatten();
                                        let target_dir = resolve_category_dir_with_context(
                                            &base_dir,
                                            &resolved_name,
                                            t.mime.as_deref(),
                                            header_bytes.as_deref(),
                                            &settings,
                                        );
                                        if resolved_path.parent() != Some(target_dir.as_path()) {
                                            let dest = target_dir.join(&resolved_name);
                                            if let Ok(moved) = finalize_file_with_policy(
                                                &resolved_path,
                                                &dest,
                                                &settings.file_conflict,
                                            ) {
                                                resolved_save_dir =
                                                    target_dir.to_string_lossy().to_string();
                                                resolved_name = moved
                                                    .file_name()
                                                    .map(|n| n.to_string_lossy().to_string())
                                                    .unwrap_or(resolved_name);
                                                resolved_path = moved;
                                            }
                                        }
                                    }
                                }

                                if settings.keep_server_timestamp {
                                    if let Some(ref lm) = t.last_modified {
                                        if let Some(ts) = parse_http_date(lm) {
                                            let p = resolved_path.clone();
                                            let _ = std::fs::File::options()
                                                .write(true)
                                                .open(&p)
                                                .and_then(|f| f.set_modified(ts));
                                        }
                                    }
                                }

                                let run_ms = handle.started_instant.elapsed().as_millis().max(1) as u64;
                                let duration_ms = t.stats.duration_ms.saturating_add(run_ms).max(1);
                                let avg_net_bps = total_size.saturating_mul(1000) / duration_ms;
                                let avg_disk_bps = total_size.saturating_mul(1000) / duration_ms;
                                let peak_net_bps = t
                                    .stats
                                    .peak_net_bps
                                    .max(handle.peak_net_bps)
                                    .max(avg_net_bps);
                                let peak_disk_bps = t
                                    .stats
                                    .peak_disk_bps
                                    .max(handle.peak_disk_bps)
                                    .max(avg_disk_bps);

                                let mut combined = t.stats.samples.clone();
                                combined.extend(handle.raw_samples.iter().cloned());
                                if combined.is_empty() {
                                    combined.push(SpeedSample {
                                        net_bps: avg_net_bps,
                                        disk_bps: avg_disk_bps,
                                    });
                                }
                                let samples = downsample_samples(&combined, MAX_DISPLAY_SAMPLES);

                                t.stats = TaskStats {
                                    peak_net_bps,
                                    avg_net_bps,
                                    peak_disk_bps,
                                    avg_disk_bps,
                                    duration_ms,
                                    samples,
                                };
                                t.save_dir = resolved_save_dir;
                                t.file_path = resolved_path.to_string_lossy().to_string();
                                t.filename = resolved_name;
                                t.total_size = Some(total_size);
                                t.downloaded = total_size;
                                t.status = TaskStatus::Completed;
                                t.completed_at = Some(now_millis());
                                t.file_missing = false;
                                t.error = None;
                                completed_snapshot = Some(t.clone());
                            }
                            RunOutcome::Paused => {
                                t.stats = snapshot_active_stats(&handle, &t.stats, dl);
                                if t.status != TaskStatus::Completed {
                                    t.status = TaskStatus::Paused;
                                }
                            }
                            RunOutcome::Failed(err) => {
                                t.stats = snapshot_active_stats(&handle, &t.stats, dl);
                                t.status = TaskStatus::Error;
                                t.error = Some(err);
                            }
                        }
                        Some(t.clone())
                    } else {
                        None
                    };
                    if let Some(ref done) = completed_snapshot {
                        record_completed_task(&mut st.global_stats, done);
                        stats_to_save = Some(st.global_stats.clone());
                    }
                    task_updated
                }
            };

            if let Some(gs) = stats_to_save {
                let storage = engine.inner.storage.clone();
                let _ = tokio::task::spawn_blocking(move || storage.save_stats(&gs)).await;
            }
            if let Some(t) = updated {
                engine.persist_now().await;
                engine.inner.sink.on_task_updated(t);
            }
            engine.schedule().await;
        });
    }

    async fn apply_hls_meta(
        &self,
        task: &mut DownloadTask,
        name_hint: Option<&str>,
        settings: &AppSettings,
    ) {
        if let Some(hint) = name_hint {
            let cleaned = sanitize_filename(hint);
            let dir = resolve_category_dir(Path::new(&settings.download_dir), &cleaned, settings);
            let _ = fs::create_dir_all(&dir);
            let final_path = unique_file_path(&dir, &cleaned);
            task.filename = final_path
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or(cleaned);
            task.save_dir = dir.to_string_lossy().to_string();
            task.file_path = final_path.to_string_lossy().to_string();
            task.temp_path = dir
                .join(format!(".{}.carbonpart", task.id))
                .to_string_lossy()
                .to_string();
        }
        let updated = {
            let mut st = self.inner.state.write().await;
            if let Some(t) = st.tasks.iter_mut().find(|t| t.id == task.id) {
                t.final_url = task.final_url.clone();
                t.filename = task.filename.clone();
                t.save_dir = task.save_dir.clone();
                t.file_path = task.file_path.clone();
                t.temp_path = task.temp_path.clone();
                t.headers = task.headers.clone();
                Some(t.clone())
            } else {
                None
            }
        };
        if let Some(u) = updated {
            self.inner.sink.on_task_updated(u);
        }
    }

    #[allow(clippy::too_many_arguments)]
    async fn probe_and_run(
        &self,
        client: Client,
        mut task: DownloadTask,
        name_hint: Option<&str>,
        segs_cfg: usize,
        limiter: Arc<SpeedLimiter>,
        cancel: CancellationToken,
        progress: SharedProgress,
    ) -> RunOutcome {
        let settings = self.get_settings().await;
        let probed = tokio::select! {
            _ = cancel.cancelled() => return RunOutcome::Paused,
            r = probe_url_with_options(
                &client,
                &task.final_url,
                &task.headers,
                settings.use_server_filename,
                settings.use_server_mime,
            ) => r,
        };

        let probe = match probed {
            Ok(p) => p,
            Err(e) => return RunOutcome::Failed(e),
        };

        task.final_url = probe.final_url;
        task.total_size = probe.total_size;
        task.supports_range = probe.supports_range;
        task.etag = probe.etag;
        task.last_modified = probe.last_modified;
        task.mime = if settings.use_server_mime {
            probe.mime
        } else {
            None
        };

        if is_hls_url_or_mime(&task.final_url, task.mime.as_deref()) {
            self.apply_hls_meta(&mut task, name_hint, &settings).await;
            return run_hls_download(client, task, segs_cfg, limiter, cancel, progress).await;
        }

        // Update filename from probe/media hint unless user explicitly locked a filename
        let desired = if let Some(hint) = name_hint {
            sanitize_filename(hint)
        } else if task.filename_locked {
            task.filename.clone()
        } else {
            probe.filename
        };

        let current_dir = Path::new(&task.save_dir);
        let base_dir = Path::new(&settings.download_dir);
        let save_dir_path = if current_dir == base_dir
            || current_dir.parent() == Some(base_dir)
        {
            resolve_category_dir_with_context(
                base_dir,
                &desired,
                task.mime.as_deref(),
                None,
                &settings,
            )
        } else {
            current_dir.to_path_buf()
        };
        let _ = fs::create_dir_all(&save_dir_path);

        let final_path = match settings.file_conflict.as_str() {
            "skip" => {
                let candidate = save_dir_path.join(&desired);
                if candidate.exists() {
                    let existing_len = fs::metadata(&candidate).map(|m| m.len()).unwrap_or(0);
                    return RunOutcome::Completed {
                        final_path: candidate,
                        total_size: existing_len,
                    };
                }
                candidate
            }
            "overwrite" => save_dir_path.join(&desired),
            _ => unique_file_path(&save_dir_path, &desired),
        };
        task.filename = final_path
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or(desired);
        task.save_dir = save_dir_path.to_string_lossy().to_string();
        task.file_path = final_path.to_string_lossy().to_string();
        task.temp_path = save_dir_path
            .join(format!(".{}.carbonpart", task.id))
            .to_string_lossy()
            .to_string();

        if let Some(total) = task.total_size {
            progress.total_size.store(total, Ordering::Relaxed);
            progress.has_total_size.store(true, Ordering::Relaxed);
        }

        let updated = {
            let mut st = self.inner.state.write().await;
            if let Some(t) = st.tasks.iter_mut().find(|t| t.id == task.id) {
                t.final_url = task.final_url.clone();
                t.filename = task.filename.clone();
                t.save_dir = task.save_dir.clone();
                t.file_path = task.file_path.clone();
                t.temp_path = task.temp_path.clone();
                t.total_size = task.total_size;
                t.supports_range = task.supports_range;
                t.etag = task.etag.clone();
                t.last_modified = task.last_modified.clone();
                t.mime = task.mime.clone();
                Some(t.clone())
            } else {
                None
            }
        };
        if let Some(u) = updated {
            self.inner.sink.on_task_updated(u);
        }

        let opts = DownloadOptions {
            max_retries: settings.max_retries,
            preallocate: settings.preallocate_file,
            conflict_policy: settings.file_conflict.clone(),
        };
        run_download(client, task, segs_cfg, limiter, cancel, progress, opts).await
    }

    pub async fn persist_now(&self) {
        let snapshot = {
            let mut st = self.inner.state.write().await;
            st.dirty_persist = false;
            st.tasks.clone()
        };
        let storage = self.inner.storage.clone();
        let _ = tokio::task::spawn_blocking(move || storage.save_tasks(&snapshot)).await;
    }

    pub async fn shutdown_gracefully(&self) {
        self.pause_all().await;
        // Give active workers a brief window to flush local buffers
        for _ in 0..30 {
            if self.inner.state.read().await.active.is_empty() {
                break;
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        self.inner.shutdown.cancel();
        self.persist_now().await;
    }
}

pub async fn compute_file_sha256(file_path: PathBuf) -> Result<String, String> {
    hash::compute_file_hash(file_path, "sha256").await
}

pub async fn compute_file_hash(file_path: PathBuf, algorithm: &str) -> Result<String, String> {
    hash::compute_file_hash(file_path, algorithm).await
}

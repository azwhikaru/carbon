pub mod hls;
pub mod limiter;
pub mod media;
pub mod probe;
pub mod worker;
pub mod writer;

#[cfg(test)]
mod tests;

use crate::engine::hls::{is_hls_url_or_mime, run_hls_download};
use crate::engine::limiter::{SpeedLimiter, SpeedMeter};
use crate::engine::media::{is_video_page_url, resolve_media_url};
use crate::engine::probe::{filename_from_url, probe_url, sanitize_filename, sanitize_headers};
use crate::engine::worker::{run_download, RunOutcome, SharedProgress};
use crate::engine::writer::unique_file_path;
use crate::models::{
    AddTaskRequest, AppSettings, CategoryRule, DownloadTask, ProbeResult, ProgressTick, TaskStatus,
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

struct ActiveHandle {
    cancel: CancellationToken,
    progress: SharedProgress,
    meter: SpeedMeter,
}

struct EngineState {
    tasks: Vec<DownloadTask>,
    settings: AppSettings,
    client: Client,
    active: HashMap<String, ActiveHandle>,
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
        .connect_timeout(Duration::from_secs(20))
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

fn sanitize_subfolder(raw: &str) -> String {
    let base = raw.trim().replace("..", "");
    let cleaned: String = base
        .chars()
        .map(|c| match c {
            '/' | '\\' | '<' | '>' | ':' | '"' | '|' | '?' | '*' => '_',
            c if c.is_control() => '_',
            other => other,
        })
        .collect();
    cleaned.trim().trim_matches('.').to_string()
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

pub fn resolve_category_dir(base_dir: &Path, filename: &str, settings: &AppSettings) -> PathBuf {
    if !settings.organize_by_category {
        return base_dir.to_path_buf();
    }
    let ext = match filename.rfind('.') {
        Some(idx) if idx + 1 < filename.len() => filename[idx + 1..].to_ascii_lowercase(),
        _ => return base_dir.to_path_buf(),
    };
    for rule in &settings.category_rules {
        let folder = sanitize_subfolder(&rule.folder);
        if folder.is_empty() {
            continue;
        }
        if rule
            .extensions
            .iter()
            .any(|e| e.trim().trim_start_matches('.').eq_ignore_ascii_case(&ext))
        {
            return base_dir.join(folder);
        }
    }
    base_dir.to_path_buf()
}

impl DownloadEngine {
    pub fn new(storage: Storage, sink: Arc<dyn EventSink>) -> Self {
        let settings = storage.load_settings();
        let tasks = storage.load_tasks();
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
                client,
                active: HashMap::new(),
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

    async fn http_client(&self) -> Client {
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
                        let (dl, total, segs, speed, eta) = if let Some(handle) = st.active.get_mut(&id) {
                            let (dl, total, segs) = handle.progress.snapshot();
                            let speed = handle.meter.record(dl, now);
                            let eta = SpeedMeter::compute_eta(speed, dl, total);
                            (dl, total, segs, speed, eta)
                        } else {
                            continue;
                        };
                        total_speed += speed;

                        if let Some(task) = st.tasks.iter_mut().find(|t| t.id == id) {
                            task.downloaded = dl;
                            task.total_size = total;
                            task.speed = speed;
                            task.eta = eta;
                            task.segments = segs.clone();
                        }

                        ticks.push(ProgressTick {
                            id,
                            downloaded: dl,
                            total_size: total,
                            speed,
                            eta,
                            segments: segs,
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
        let filtered = headers.map(|h| sanitize_headers(&h)).unwrap_or_default();
        let client = self.http_client().await;
        probe_url(&client, url, &filtered).await
    }

    pub async fn list_tasks(&self) -> Vec<DownloadTask> {
        let st = self.inner.state.read().await;
        st.tasks.clone()
    }

    pub async fn get_task(&self, id: &str) -> Option<DownloadTask> {
        let st = self.inner.state.read().await;
        st.tasks.iter().find(|t| t.id == id).cloned()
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

    pub async fn update_settings(&self, mut next: AppSettings) -> Result<AppSettings, String> {
        next.segments = next.segments.clamp(1, 64);
        next.max_concurrent = next.max_concurrent.clamp(1, 16);
        if !matches!(next.proxy_mode.as_str(), "system" | "none" | "custom") {
            next.proxy_mode = "system".to_string();
        }
        next.proxy_url = next.proxy_url.trim().to_string();
        next.proxy_username = next.proxy_username.trim().to_string();
        next.category_rules = normalize_category_rules(next.category_rules);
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

        let headers = req
            .headers
            .as_ref()
            .map(sanitize_headers)
            .unwrap_or_default();

        let settings = self.get_settings().await;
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
            completed_at: None,
            filename_locked: has_override_name,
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
            if let Some(handle) = st.active.get(id) {
                handle.cancel.cancel();
            }
            if let Some(task) = st.tasks.iter_mut().find(|t| t.id == id) {
                if matches!(task.status, TaskStatus::Queued | TaskStatus::Downloading) {
                    task.status = TaskStatus::Paused;
                    task.speed = 0;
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

    pub async fn resume_task(&self, id: &str) -> Result<(), String> {
        let updated = {
            let mut st = self.inner.state.write().await;
            if let Some(task) = st.tasks.iter_mut().find(|t| t.id == id) {
                if matches!(task.status, TaskStatus::Paused | TaskStatus::Error) {
                    task.status = TaskStatus::Queued;
                    task.error = None;
                    task.speed = 0;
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

    pub async fn retry_task(&self, id: &str) -> Result<(), String> {
        let (temp_to_remove, updated) = {
            let mut st = self.inner.state.write().await;
            if let Some(handle) = st.active.get(id) {
                handle.cancel.cancel();
            }
            if let Some(task) = st.tasks.iter_mut().find(|t| t.id == id) {
                let temp = PathBuf::from(&task.temp_path);
                task.downloaded = 0;
                task.speed = 0;
                task.eta = None;
                task.segments.clear();
                task.error = None;
                task.completed_at = None;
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
            let mut changed = Vec::new();
            for handle in st.active.values() {
                handle.cancel.cancel();
            }
            for task in &mut st.tasks {
                if matches!(task.status, TaskStatus::Queued | TaskStatus::Downloading) {
                    task.status = TaskStatus::Paused;
                    task.speed = 0;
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
        let (removed, cancel_tok) = {
            let mut st = self.inner.state.write().await;
            let cancel = st.active.remove(id).map(|h| h.cancel);
            let idx = st
                .tasks
                .iter()
                .position(|t| t.id == id)
                .ok_or_else(|| "Task not found".to_string())?;
            let removed = st.tasks.remove(idx);
            (removed, cancel)
        };

        if let Some(tok) = cancel_tok {
            tok.cancel();
            // Brief wait so worker releases file handle on Windows before unlinking
            tokio::time::sleep(Duration::from_millis(80)).await;
        }

        if removed.status != TaskStatus::Completed {
            let _ = fs::remove_file(&removed.temp_path);
            hls::cleanup_hls_cache(Path::new(&removed.temp_path));
        }
        if delete_file && removed.status == TaskStatus::Completed {
            let _ = fs::remove_file(&removed.file_path);
        }

        self.persist_now().await;
        self.inner.sink.on_tasks_changed();
        self.schedule().await;
        Ok(())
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
        let to_spawn: Vec<(DownloadTask, usize, CancellationToken, SharedProgress)> = {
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
                let (task_clone, task_id, progress) = {
                    let task = &mut st.tasks[idx];
                    task.status = TaskStatus::Downloading;
                    task.error = None;
                    task.speed = 0;
                    task.eta = None;
                    let progress = SharedProgress::from_task(task);
                    (task.clone(), task.id.clone(), progress)
                };
                let cancel = CancellationToken::new();
                st.active.insert(
                    task_id,
                    ActiveHandle {
                        cancel: cancel.clone(),
                        progress: progress.clone(),
                        meter: SpeedMeter::new(),
                    },
                );
                list.push((task_clone, segs_cfg, cancel, progress));
            }
            list
        };

        for (task, segs_cfg, cancel, progress) in to_spawn {
            self.inner.sink.on_task_updated(task.clone());
            self.spawn_worker(task, segs_cfg, cancel, progress);
        }
    }

    fn spawn_worker(
        &self,
        mut task: DownloadTask,
        segs_cfg: usize,
        cancel: CancellationToken,
        progress: SharedProgress,
    ) {
        let engine = self.clone();
        let limiter = self.inner.limiter.clone();
        let task_id = task.id.clone();

        tokio::spawn(async move {
            let client = engine.http_client().await;
            let settings = engine.get_settings().await;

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
                run_download(client, task, segs_cfg, limiter, cancel, progress.clone()).await
            };

            let (dl, total, segs) = progress.snapshot();
            let updated = {
                let mut st = engine.inner.state.write().await;
                st.active.remove(&task_id);
                if let Some(t) = st.tasks.iter_mut().find(|t| t.id == task_id) {
                    t.downloaded = dl;
                    t.total_size = total;
                    t.segments = segs;
                    t.speed = 0;
                    t.eta = None;

                    match outcome {
                        RunOutcome::Completed {
                            final_path,
                            total_size,
                        } => {
                            t.file_path = final_path.to_string_lossy().to_string();
                            if let Some(name) = final_path.file_name() {
                                t.filename = name.to_string_lossy().to_string();
                            }
                            t.total_size = Some(total_size);
                            t.downloaded = total_size;
                            t.status = TaskStatus::Completed;
                            t.completed_at = Some(now_millis());
                            t.error = None;
                        }
                        RunOutcome::Paused => {
                            if t.status != TaskStatus::Completed {
                                t.status = TaskStatus::Paused;
                            }
                        }
                        RunOutcome::Failed(err) => {
                            t.status = TaskStatus::Error;
                            t.error = Some(err);
                        }
                    }
                    Some(t.clone())
                } else {
                    None
                }
            };

            engine.persist_now().await;
            if let Some(t) = updated {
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
        let probed = tokio::select! {
            _ = cancel.cancelled() => return RunOutcome::Paused,
            r = probe_url(&client, &task.final_url, &task.headers) => r,
        };

        let probe = match probed {
            Ok(p) => p,
            Err(e) => return RunOutcome::Failed(e),
        };

        let settings = self.get_settings().await;
        task.final_url = probe.final_url;
        task.total_size = probe.total_size;
        task.supports_range = probe.supports_range;
        task.etag = probe.etag;
        task.last_modified = probe.last_modified;
        task.mime = probe.mime;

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
            resolve_category_dir(base_dir, &desired, &settings)
        } else {
            current_dir.to_path_buf()
        };
        let _ = fs::create_dir_all(&save_dir_path);

        let final_path = unique_file_path(&save_dir_path, &desired);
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

        run_download(client, task, segs_cfg, limiter, cancel, progress).await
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
    tokio::task::spawn_blocking(move || -> Result<String, String> {
        use sha2::{Digest, Sha256};
        use std::io::Read;

        let mut file = fs::File::open(&file_path).map_err(|e| format!("File error: {e}"))?;
        let mut hasher = Sha256::new();
        let mut buf = vec![0u8; 256 * 1024];
        loop {
            let n = file.read(&mut buf).map_err(|e| format!("Read error: {e}"))?;
            if n == 0 {
                break;
            }
            hasher.update(&buf[..n]);
        }
        Ok(format!("{:x}", hasher.finalize()))
    })
    .await
    .map_err(|e| format!("Hash task error: {e}"))?
}

use crate::engine::limiter::SpeedLimiter;
use crate::engine::probe::build_request_headers;
use crate::engine::worker::{RunOutcome, SharedProgress};
use crate::engine::writer::finalize_file;
use crate::models::{DownloadTask, SegmentState};
use reqwest::Client;
use std::fs::{self, File};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::Semaphore;
use tokio::task::JoinSet;
use tokio_util::sync::CancellationToken;
use url::Url;

const HLS_MAX_RETRIES: u32 = 3;

#[derive(Debug, Clone)]
pub struct HlsPlaylist {
    pub init_url: Option<String>,
    pub segments: Vec<String>,
    pub is_fmp4: bool,
}

pub fn is_hls_url_or_mime(url: &str, mime: Option<&str>) -> bool {
    let lower_path = url
        .split(['?', '#'])
        .next()
        .unwrap_or(url)
        .to_ascii_lowercase();
    if lower_path.ends_with(".m3u8") {
        return true;
    }
    if let Some(m) = mime {
        let lm = m.to_ascii_lowercase();
        if lm.contains("mpegurl") {
            return true;
        }
    }
    false
}

pub fn is_master_playlist(body: &str) -> bool {
    body.lines()
        .any(|l| l.trim_start().starts_with("#EXT-X-STREAM-INF:"))
}

pub fn parse_master_playlist(base_url: &str, body: &str) -> Option<String> {
    let base = Url::parse(base_url).ok()?;
    let mut best: Option<(u64, String)> = None;
    let mut pending_bw: Option<u64> = None;

    for raw in body.lines() {
        let line = raw.trim();
        if line.is_empty() {
            continue;
        }
        if let Some(attrs) = line.strip_prefix("#EXT-X-STREAM-INF:") {
            let bw = attrs
                .split(',')
                .find_map(|kv| {
                    let (k, v) = kv.trim().split_once('=')?;
                    if k.trim().eq_ignore_ascii_case("BANDWIDTH") {
                        v.trim().parse::<u64>().ok()
                    } else {
                        None
                    }
                })
                .unwrap_or(0);
            pending_bw = Some(bw);
            continue;
        }
        if line.starts_with('#') {
            continue;
        }
        if let Some(bw) = pending_bw.take() {
            if let Ok(resolved) = base.join(line) {
                match &best {
                    Some((best_bw, _)) if bw <= *best_bw => {}
                    _ => best = Some((bw, resolved.to_string())),
                }
            }
        }
    }

    best.map(|(_, u)| u)
}

pub fn parse_media_playlist(base_url: &str, body: &str) -> Result<HlsPlaylist, String> {
    let base = Url::parse(base_url).map_err(|e| format!("Invalid playlist URL: {e}"))?;
    let mut init_url: Option<String> = None;
    let mut segments = Vec::new();
    let mut is_fmp4 = false;

    for raw in body.lines() {
        let line = raw.trim();
        if line.is_empty() {
            continue;
        }
        if let Some(key_attrs) = line.strip_prefix("#EXT-X-KEY:") {
            if !key_attrs.to_ascii_uppercase().contains("METHOD=NONE") {
                return Err("Encrypted stream is not supported".to_string());
            }
            continue;
        }
        if let Some(map_attrs) = line.strip_prefix("#EXT-X-MAP:") {
            if let Some(uri) = extract_quoted_attr(map_attrs, "URI") {
                if let Ok(resolved) = base.join(&uri) {
                    init_url = Some(resolved.to_string());
                    is_fmp4 = true;
                }
            }
            continue;
        }
        if line.starts_with('#') {
            continue;
        }
        let resolved = base
            .join(line)
            .map_err(|e| format!("Invalid segment URL: {e}"))?;
        segments.push(resolved.to_string());
    }

    if segments.is_empty() {
        return Err("Empty stream playlist".to_string());
    }

    Ok(HlsPlaylist {
        init_url,
        segments,
        is_fmp4,
    })
}

fn extract_quoted_attr(attrs: &str, name: &str) -> Option<String> {
    let target = format!("{name}=");
    for part in attrs.split(',') {
        let p = part.trim();
        if p.len() > target.len() && p[..target.len()].eq_ignore_ascii_case(&target) {
            return Some(p[target.len()..].trim().trim_matches('"').to_string());
        }
    }
    None
}

fn hls_cache_dir(temp_path: &Path) -> PathBuf {
    let mut os = temp_path.as_os_str().to_os_string();
    os.push(".hls");
    PathBuf::from(os)
}

async fn fetch_text(
    client: &Client,
    url: &str,
    headers: &std::collections::HashMap<String, String>,
) -> Result<(String, String), String> {
    let hdrs = build_request_headers(headers);
    let resp = client
        .get(url)
        .headers(hdrs)
        .send()
        .await
        .map_err(|e| format!("Playlist request failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Server returned HTTP {}", resp.status().as_u16()));
    }
    let final_url = resp.url().to_string();
    let text = resp
        .text()
        .await
        .map_err(|e| format!("Playlist read failed: {e}"))?;
    Ok((final_url, text))
}

async fn download_segment_file(
    client: &Client,
    url: &str,
    headers: &std::collections::HashMap<String, String>,
    dest: &Path,
    limiter: &Arc<SpeedLimiter>,
    cancel: &CancellationToken,
) -> Result<u64, String> {
    let mut attempt = 0u32;
    loop {
        if cancel.is_cancelled() {
            return Err("Cancelled".to_string());
        }
        let hdrs = build_request_headers(headers);
        let resp = match client.get(url).headers(hdrs).send().await {
            Ok(r) if r.status().is_success() => r,
            Ok(r) => {
                if attempt < HLS_MAX_RETRIES && (r.status().as_u16() == 429 || r.status().is_server_error()) {
                    attempt += 1;
                    tokio::select! {
                        _ = cancel.cancelled() => return Err("Cancelled".to_string()),
                        _ = tokio::time::sleep(Duration::from_millis(400 * (1 << (attempt - 1)))) => continue,
                    }
                }
                return Err(format!("Segment HTTP {}", r.status().as_u16()));
            }
            Err(e) => {
                if attempt < HLS_MAX_RETRIES {
                    attempt += 1;
                    tokio::select! {
                        _ = cancel.cancelled() => return Err("Cancelled".to_string()),
                        _ = tokio::time::sleep(Duration::from_millis(400 * (1 << (attempt - 1)))) => continue,
                    }
                }
                return Err(format!("Segment network error: {e}"));
            }
        };

        let bytes = match resp.bytes().await {
            Ok(b) => b,
            Err(e) => {
                if attempt < HLS_MAX_RETRIES {
                    attempt += 1;
                    tokio::select! {
                        _ = cancel.cancelled() => return Err("Cancelled".to_string()),
                        _ = tokio::time::sleep(Duration::from_millis(400 * (1 << (attempt - 1)))) => continue,
                    }
                }
                return Err(format!("Segment read error: {e}"));
            }
        };

        limiter.consume(bytes.len(), cancel).await;
        if cancel.is_cancelled() {
            return Err("Cancelled".to_string());
        }

        let len = bytes.len() as u64;
        let out_path = dest.to_path_buf();
        tokio::task::spawn_blocking(move || -> io::Result<()> {
            let tmp = out_path.with_extension("tmp");
            fs::write(&tmp, &bytes)?;
            fs::rename(&tmp, &out_path)?;
            Ok(())
        })
        .await
        .map_err(|e| format!("Write join error: {e}"))?
        .map_err(|e| format!("Segment write error: {e}"))?;

        return Ok(len);
    }
}

pub async fn run_hls_download(
    client: Client,
    task: DownloadTask,
    concurrency: usize,
    limiter: Arc<SpeedLimiter>,
    cancel: CancellationToken,
    progress: SharedProgress,
) -> RunOutcome {
    // 1. Fetch playlist (resolve master -> best variant if needed)
    let (mut playlist_url, mut body) = tokio::select! {
        _ = cancel.cancelled() => return RunOutcome::Paused,
        res = fetch_text(&client, &task.final_url, &task.headers) => match res {
            Ok(pair) => pair,
            Err(e) => return RunOutcome::Failed(e),
        }
    };

    if is_master_playlist(&body) {
        let best_url = match parse_master_playlist(&playlist_url, &body) {
            Some(u) => u,
            None => return RunOutcome::Failed("No playable variant in playlist".to_string()),
        };
        let next = tokio::select! {
            _ = cancel.cancelled() => return RunOutcome::Paused,
            res = fetch_text(&client, &best_url, &task.headers) => match res {
                Ok(pair) => pair,
                Err(e) => return RunOutcome::Failed(e),
            }
        };
        playlist_url = next.0;
        body = next.1;
    }

    let playlist = match parse_media_playlist(&playlist_url, &body) {
        Ok(p) => p,
        Err(e) => return RunOutcome::Failed(e),
    };

    let temp_path = PathBuf::from(&task.temp_path);
    let cache_dir = hls_cache_dir(&temp_path);
    if let Err(e) = fs::create_dir_all(&cache_dir) {
        return RunOutcome::Failed(format!("Cache directory error: {e}"));
    }

    // Download optional fMP4 init segment first
    let init_path = cache_dir.join("init.seg");
    if let Some(ref init_url) = playlist.init_url {
        if !init_path.exists() {
            if let Err(e) = download_segment_file(&client, init_url, &task.headers, &init_path, &limiter, &cancel).await {
                return if cancel.is_cancelled() {
                    RunOutcome::Paused
                } else {
                    RunOutcome::Failed(e)
                };
            }
        }
    }

    let total_count = playlist.segments.len();
    // Initialize grid/bar segments with unit length (1 per HLS segment) so BitComet grid lights up live
    {
        let mut segs = progress.segments.lock().unwrap();
        *segs = (0..total_count)
            .map(|i| {
                let seg_file = cache_dir.join(format!("{i:06}.seg"));
                let done = if seg_file.exists() { 1 } else { 0 };
                SegmentState {
                    id: i,
                    start: i as u64,
                    end: i as u64,
                    downloaded: done,
                }
            })
            .collect();
    }

    // Total size in HLS mode tracks downloaded bytes once known, or segment progress cleanly
    let done_bytes = Arc::new(AtomicU64::new(0));
    let mut existing_bytes = 0u64;
    for i in 0..total_count {
        let p = cache_dir.join(format!("{i:06}.seg"));
        if let Ok(m) = fs::metadata(&p) {
            existing_bytes += m.len();
        }
    }
    done_bytes.store(existing_bytes, Ordering::Relaxed);
    progress.downloaded.store(existing_bytes, Ordering::Relaxed);
    progress.has_total_size.store(false, Ordering::Relaxed);

    let sem = Arc::new(Semaphore::new(concurrency.clamp(1, 16)));
    let mut join_set = JoinSet::new();

    for (idx, seg_url) in playlist.segments.iter().enumerate() {
        let seg_file = cache_dir.join(format!("{idx:06}.seg"));
        if seg_file.exists() {
            continue;
        }
        let permit_sem = sem.clone();
        let c = client.clone();
        let hdrs = task.headers.clone();
        let lim = limiter.clone();
        let tok = cancel.clone();
        let prog = progress.clone();
        let bytes_ctr = done_bytes.clone();
        let url_owned = seg_url.clone();

        join_set.spawn(async move {
            let _permit = match permit_sem.acquire().await {
                Ok(p) => p,
                Err(_) => return Err("Cancelled".to_string()),
            };
            let written = download_segment_file(&c, &url_owned, &hdrs, &seg_file, &lim, &tok).await?;
            let total_dl = bytes_ctr.fetch_add(written, Ordering::Relaxed) + written;
            prog.downloaded.store(total_dl, Ordering::Relaxed);
            let mut segs = prog.segments.lock().unwrap();
            if let Some(s) = segs.get_mut(idx) {
                s.downloaded = 1;
            }
            Ok::<(), String>(())
        });
    }

    let mut first_error: Option<String> = None;
    while let Some(res) = join_set.join_next().await {
        match res {
            Ok(Ok(())) => {}
            Ok(Err(err)) => {
                if !cancel.is_cancelled() && first_error.is_none() {
                    first_error = Some(err);
                }
                cancel.cancel();
            }
            Err(je) => {
                if !cancel.is_cancelled() && first_error.is_none() {
                    first_error = Some(format!("Worker error: {je}"));
                }
                cancel.cancel();
            }
        }
    }

    if cancel.is_cancelled() {
        return if let Some(err) = first_error {
            RunOutcome::Failed(err)
        } else {
            RunOutcome::Paused
        };
    }

    // Assemble segments in strict order into temp_path
    let final_ext = if playlist.is_fmp4 { "mp4" } else { "ts" };
    let desired_final = adjust_hls_extension(Path::new(&task.file_path), final_ext);
    let cache_clone = cache_dir.clone();
    let temp_clone = temp_path.clone();

    let assembled = tokio::task::spawn_blocking(move || -> io::Result<u64> {
        let mut out = File::create(&temp_clone)?;
        let mut total = 0u64;
        if init_path.exists() {
            let mut f = File::open(&init_path)?;
            total += io::copy(&mut f, &mut out)?;
        }
        for i in 0..total_count {
            let seg_file = cache_clone.join(format!("{i:06}.seg"));
            let mut f = File::open(&seg_file)?;
            total += io::copy(&mut f, &mut out)?;
        }
        out.sync_all()?;
        Ok(total)
    })
    .await;

    let total_size = match assembled {
        Ok(Ok(n)) => n,
        Ok(Err(e)) => return RunOutcome::Failed(format!("Assembly error: {e}")),
        Err(e) => return RunOutcome::Failed(format!("Assembly join error: {e}")),
    };

    let _ = fs::remove_dir_all(&cache_dir);
    progress.total_size.store(total_size, Ordering::Relaxed);
    progress.has_total_size.store(true, Ordering::Relaxed);
    progress.downloaded.store(total_size, Ordering::Relaxed);

    match finalize_file(&temp_path, &desired_final) {
        Ok(path) => RunOutcome::Completed {
            final_path: path,
            total_size,
        },
        Err(e) => RunOutcome::Failed(format!("Finalize failed: {e}")),
    }
}

fn adjust_hls_extension(path: &Path, ext: &str) -> PathBuf {
    let current = path
        .extension()
        .map(|e| e.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();
    if current == "m3u8" || current.is_empty() {
        path.with_extension(ext)
    } else {
        path.to_path_buf()
    }
}

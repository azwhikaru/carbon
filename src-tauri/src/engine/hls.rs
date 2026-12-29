use crate::engine::limiter::SpeedLimiter;
use crate::engine::probe::build_request_headers;
use crate::engine::worker::{RunOutcome, SharedProgress};
use crate::engine::writer::finalize_file;
use crate::models::{DownloadTask, SegmentState};
use aes::cipher::{block_padding::Pkcs7, BlockDecryptMut, KeyIvInit};
use reqwest::Client;
use std::collections::HashMap;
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

type Aes128CbcDec = cbc::Decryptor<aes::Aes128>;

const HLS_MAX_RETRIES: u32 = 3;

#[derive(Debug, Clone)]
pub struct HlsKeyInfo {
    pub uri: String,
    pub iv: Option<[u8; 16]>,
}

#[derive(Debug, Clone)]
pub struct HlsPlaylist {
    pub init_url: Option<String>,
    pub media_sequence: u64,
    pub key: Option<HlsKeyInfo>,
    pub segments: Vec<String>,
    pub is_fmp4: bool,
}

pub fn cleanup_hls_cache(temp_path: &Path) {
    let dir = hls_cache_dir(temp_path);
    if dir.exists() {
        let _ = fs::remove_dir_all(dir);
    }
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

fn parse_hex_iv(raw: &str) -> Option<[u8; 16]> {
    let hex = raw
        .trim()
        .strip_prefix("0x")
        .or_else(|| raw.trim().strip_prefix("0X"))
        .unwrap_or(raw.trim());
    if hex.len() > 32 || hex.is_empty() {
        return None;
    }
    let padded = format!("{hex:0>32}");
    let mut out = [0u8; 16];
    for i in 0..16 {
        out[i] = u8::from_str_radix(&padded[i * 2..i * 2 + 2], 16).ok()?;
    }
    Some(out)
}

pub fn parse_media_playlist(base_url: &str, body: &str) -> Result<HlsPlaylist, String> {
    let base = Url::parse(base_url).map_err(|e| format!("Invalid playlist URL: {e}"))?;
    let mut init_url: Option<String> = None;
    let mut media_sequence: u64 = 0;
    let mut key: Option<HlsKeyInfo> = None;
    let mut segments = Vec::new();
    let mut is_fmp4 = false;

    for raw in body.lines() {
        let line = raw.trim();
        if line.is_empty() {
            continue;
        }
        if let Some(seq_str) = line.strip_prefix("#EXT-X-MEDIA-SEQUENCE:") {
            media_sequence = seq_str.trim().parse::<u64>().unwrap_or(0);
            continue;
        }
        if let Some(key_attrs) = line.strip_prefix("#EXT-X-KEY:") {
            let method = extract_attr_value(key_attrs, "METHOD")
                .unwrap_or_default()
                .to_ascii_uppercase();
            if method == "NONE" {
                key = None;
            } else if method == "AES-128" {
                let raw_uri = extract_attr_value(key_attrs, "URI")
                    .ok_or_else(|| "Missing encryption key URI".to_string())?;
                let resolved_uri = base
                    .join(&raw_uri)
                    .map_err(|e| format!("Invalid key URI: {e}"))?
                    .to_string();
                let iv = extract_attr_value(key_attrs, "IV").and_then(|s| parse_hex_iv(&s));
                key = Some(HlsKeyInfo {
                    uri: resolved_uri,
                    iv,
                });
            } else {
                return Err(format!("Unsupported stream encryption: {method}"));
            }
            continue;
        }
        if let Some(map_attrs) = line.strip_prefix("#EXT-X-MAP:") {
            if let Some(uri) = extract_attr_value(map_attrs, "URI") {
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
        media_sequence,
        key,
        segments,
        is_fmp4,
    })
}

fn extract_attr_value(attrs: &str, name: &str) -> Option<String> {
    let target = format!("{name}=");
    let mut rest = attrs;
    while !rest.is_empty() {
        let trimmed = rest.trim_start();
        if trimmed.len() >= target.len() && trimmed[..target.len()].eq_ignore_ascii_case(&target) {
            let after_eq = &trimmed[target.len()..];
            if let Some(quoted) = after_eq.strip_prefix('"') {
                let end = quoted.find('"')?;
                return Some(quoted[..end].to_string());
            }
            let end = after_eq.find(',').unwrap_or(after_eq.len());
            return Some(after_eq[..end].trim().to_string());
        }
        // Advance to next comma outside quotes
        let mut in_quotes = false;
        let mut next_idx = trimmed.len();
        for (i, c) in trimmed.char_indices() {
            if c == '"' {
                in_quotes = !in_quotes;
            } else if c == ',' && !in_quotes {
                next_idx = i + 1;
                break;
            }
        }
        rest = &trimmed[next_idx..];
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
    headers: &HashMap<String, String>,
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

async fn fetch_aes_key(
    client: &Client,
    url: &str,
    headers: &HashMap<String, String>,
) -> Result<[u8; 16], String> {
    let hdrs = build_request_headers(headers);
    let resp = client
        .get(url)
        .headers(hdrs)
        .send()
        .await
        .map_err(|e| format!("Key request failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Key HTTP {}", resp.status().as_u16()));
    }
    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("Key read failed: {e}"))?;
    if bytes.len() != 16 {
        return Err(format!("Invalid AES-128 key length: {}", bytes.len()));
    }
    let mut key = [0u8; 16];
    key.copy_from_slice(&bytes);
    Ok(key)
}

fn decrypt_aes128_cbc(ciphertext: &[u8], key: &[u8; 16], iv: &[u8; 16]) -> Result<Vec<u8>, String> {
    let mut buf = ciphertext.to_vec();
    let decrypted = Aes128CbcDec::new(key.into(), iv.into())
        .decrypt_padded_mut::<Pkcs7>(&mut buf)
        .map_err(|e| format!("Decryption failed: {e}"))?;
    Ok(decrypted.to_vec())
}

async fn download_segment_file(
    client: &Client,
    url: &str,
    headers: &HashMap<String, String>,
    dest: &Path,
    decrypt: Option<([u8; 16], [u8; 16])>,
    limiter: &Arc<SpeedLimiter>,
    cancel: &CancellationToken,
    progress: &SharedProgress,
) -> Result<u64, String> {
    let mut attempt = 0u32;
    loop {
        if cancel.is_cancelled() {
            return Err("Cancelled".to_string());
        }
        let hdrs = build_request_headers(headers);
        let resp = match tokio::select! {
            _ = cancel.cancelled() => return Err("Cancelled".to_string()),
            r = client.get(url).headers(hdrs).send() => r,
        } {
            Ok(r) if r.status().is_success() => r,
            Ok(r) => {
                if attempt < HLS_MAX_RETRIES
                    && (r.status().as_u16() == 429 || r.status().is_server_error())
                {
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

        let raw_bytes = match tokio::select! {
            _ = cancel.cancelled() => return Err("Cancelled".to_string()),
            b = resp.bytes() => b,
        } {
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

        limiter.consume(raw_bytes.len(), cancel).await;
        if cancel.is_cancelled() {
            return Err("Cancelled".to_string());
        }
        progress
            .net_received
            .fetch_add(raw_bytes.len() as u64, Ordering::Relaxed);

        let payload = if let Some((key, iv)) = decrypt {
            decrypt_aes128_cbc(&raw_bytes, &key, &iv)?
        } else {
            raw_bytes.to_vec()
        };

        let len = payload.len() as u64;
        let out_path = dest.to_path_buf();
        tokio::task::spawn_blocking(move || -> io::Result<()> {
            let tmp = out_path.with_extension("tmp");
            fs::write(&tmp, &payload)?;
            fs::rename(&tmp, &out_path)?;
            Ok(())
        })
        .await
        .map_err(|e| format!("Write join error: {e}"))?
        .map_err(|e| format!("Segment write error: {e}"))?;

        progress.disk_written.fetch_add(len, Ordering::Relaxed);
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

    // Fetch optional AES-128 key once before downloading segments
    let aes_key: Option<([u8; 16], Option<[u8; 16]>)> = if let Some(ref k) = playlist.key {
        let fetched = tokio::select! {
            _ = cancel.cancelled() => return RunOutcome::Paused,
            res = fetch_aes_key(&client, &k.uri, &task.headers) => match res {
                Ok(key_bytes) => key_bytes,
                Err(e) => return RunOutcome::Failed(e),
            }
        };
        Some((fetched, k.iv))
    } else {
        None
    };

    let temp_path = PathBuf::from(&task.temp_path);
    let cache_dir = hls_cache_dir(&temp_path);
    if let Err(e) = fs::create_dir_all(&cache_dir) {
        return RunOutcome::Failed(format!("Cache directory error: {e}"));
    }

    // Optional fMP4 init segment
    let init_path = cache_dir.join("init.seg");
    if let Some(ref init_url) = playlist.init_url {
        if !init_path.exists() {
            let init_decrypt = aes_key.map(|(k, iv_opt)| {
                let iv = iv_opt.unwrap_or((playlist.media_sequence as u128).to_be_bytes());
                (k, iv)
            });
            if let Err(e) = download_segment_file(
                &client,
                init_url,
                &task.headers,
                &init_path,
                init_decrypt,
                &limiter,
                &cancel,
                &progress,
            )
            .await
            {
                return if cancel.is_cancelled() {
                    RunOutcome::Paused
                } else {
                    RunOutcome::Failed(e)
                };
            }
        }
    }

    let total_count = playlist.segments.len();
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
    progress.net_received.store(existing_bytes, Ordering::Relaxed);
    progress.disk_written.store(existing_bytes, Ordering::Relaxed);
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
        let decrypt = aes_key.map(|(k, iv_opt)| {
            let seq = playlist.media_sequence.saturating_add(idx as u64);
            let iv = iv_opt.unwrap_or((seq as u128).to_be_bytes());
            (k, iv)
        });

        join_set.spawn(async move {
            let _permit = match permit_sem.acquire().await {
                Ok(p) => p,
                Err(_) => return Err("Cancelled".to_string()),
            };
            let written = download_segment_file(
                &c,
                &url_owned,
                &hdrs,
                &seg_file,
                decrypt,
                &lim,
                &tok,
                &prog,
            )
            .await?;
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

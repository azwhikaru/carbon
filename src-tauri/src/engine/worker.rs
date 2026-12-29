use crate::engine::limiter::SpeedLimiter;
use crate::engine::probe::build_request_headers;
use crate::engine::writer::{finalize_file_with_policy, PositionedWriter};
use crate::models::{DownloadTask, SegmentState};
use futures_util::StreamExt;
use reqwest::header::{HeaderValue, IF_RANGE, RANGE};
use reqwest::{Client, StatusCode};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::task::JoinSet;
use tokio_util::sync::CancellationToken;

pub const MIN_SEGMENT_SIZE: u64 = 512 * 1024; // 512 KB
pub const MIN_SPLIT_REMAINING: u64 = 1024 * 1024; // 1 MB
const WRITE_BUFFER_CAP: usize = 256 * 1024; // 256 KB

#[derive(Debug, Clone)]
pub struct DownloadOptions {
    pub max_retries: u32,
    pub preallocate: bool,
    pub conflict_policy: String,
}

impl Default for DownloadOptions {
    fn default() -> Self {
        Self {
            max_retries: 3,
            preallocate: true,
            conflict_policy: "rename".to_string(),
        }
    }
}

#[derive(Clone)]
pub struct SharedProgress {
    pub downloaded: Arc<AtomicU64>,
    pub net_received: Arc<AtomicU64>,
    pub disk_written: Arc<AtomicU64>,
    pub segments: Arc<Mutex<Vec<SegmentState>>>,
    pub total_size: Arc<AtomicU64>, // 0 means unknown unless has_total_size is true
    pub has_total_size: Arc<AtomicBool>,
}

impl SharedProgress {
    pub fn from_task(task: &DownloadTask) -> Self {
        let initial_downloaded: u64 = if !task.segments.is_empty() {
            task.segments.iter().map(|s| s.downloaded).sum()
        } else {
            task.downloaded
        };
        Self {
            downloaded: Arc::new(AtomicU64::new(initial_downloaded)),
            net_received: Arc::new(AtomicU64::new(initial_downloaded)),
            disk_written: Arc::new(AtomicU64::new(initial_downloaded)),
            segments: Arc::new(Mutex::new(task.segments.clone())),
            total_size: Arc::new(AtomicU64::new(task.total_size.unwrap_or(0))),
            has_total_size: Arc::new(AtomicBool::new(task.total_size.is_some())),
        }
    }

    pub fn snapshot(&self) -> (u64, Option<u64>, Vec<SegmentState>) {
        let dl = self.downloaded.load(Ordering::Relaxed);
        let total = if self.has_total_size.load(Ordering::Relaxed) {
            Some(self.total_size.load(Ordering::Relaxed))
        } else {
            None
        };
        let segs = self.segments.lock().unwrap().clone();
        (dl, total, segs)
    }

    pub fn io_snapshot(&self) -> (u64, u64) {
        (
            self.net_received.load(Ordering::Relaxed),
            self.disk_written.load(Ordering::Relaxed),
        )
    }
}

pub enum RunOutcome {
    Completed { final_path: PathBuf, total_size: u64 },
    Paused,
    Failed(String),
}

struct SharedCtx {
    client: Client,
    url: String,
    headers: HashMap<String, String>,
    if_range: Option<String>,
    writer: PositionedWriter,
    limiter: Arc<SpeedLimiter>,
    cancel: CancellationToken,
    progress: SharedProgress,
    fallback_to_single: AtomicBool,
    max_retries: u32,
}

pub fn init_segments(total_size: u64, max_segments: usize) -> Vec<SegmentState> {
    if total_size == 0 {
        return Vec::new();
    }
    let desired = max_segments.max(1) as u64;
    let by_size = (total_size / MIN_SEGMENT_SIZE).max(1);
    let count = desired.min(by_size) as usize;

    let mut segments = Vec::with_capacity(count);
    let base = total_size / count as u64;
    let rem = total_size % count as u64;
    let mut cursor = 0u64;

    for i in 0..count {
        let len = base + if (i as u64) < rem { 1 } else { 0 };
        let end = cursor + len - 1;
        segments.push(SegmentState {
            id: i,
            start: cursor,
            end,
            downloaded: 0,
        });
        cursor = end + 1;
    }
    segments
}

pub async fn run_download(
    client: Client,
    task: DownloadTask,
    configured_segments: usize,
    limiter: Arc<SpeedLimiter>,
    cancel: CancellationToken,
    progress: SharedProgress,
    opts: DownloadOptions,
) -> RunOutcome {
    let temp_path = PathBuf::from(&task.temp_path);
    let final_path = PathBuf::from(&task.file_path);

    let use_multi = task.supports_range
        && task.total_size.map(|s| s >= MIN_SPLIT_REMAINING).unwrap_or(false);

    if use_multi {
        let total = task.total_size.unwrap();
        // Initialize segments if empty (fresh start)
        {
            let mut segs = progress.segments.lock().unwrap();
            if segs.is_empty() {
                *segs = init_segments(total, configured_segments);
                progress.downloaded.store(0, Ordering::Relaxed);
            } else {
                let sum: u64 = segs.iter().map(|s| s.downloaded).sum();
                progress.downloaded.store(sum, Ordering::Relaxed);
            }
        }

        let prealloc = if opts.preallocate { Some(total) } else { None };
        let writer = match PositionedWriter::open_or_create(&temp_path, prealloc) {
            Ok(w) => w,
            Err(e) => return RunOutcome::Failed(format!("File error: {e}")),
        };

        let seg_cancel = cancel.child_token();

        let ctx = Arc::new(SharedCtx {
            client: client.clone(),
            url: task.final_url.clone(),
            headers: task.headers.clone(),
            if_range: task.etag.clone().or_else(|| task.last_modified.clone()),
            writer,
            limiter: limiter.clone(),
            cancel: seg_cancel.clone(),
            progress: progress.clone(),
            fallback_to_single: AtomicBool::new(false),
            max_retries: opts.max_retries,
        });

        let initial_incomplete: Vec<usize> = {
            let segs = progress.segments.lock().unwrap();
            segs.iter()
                .enumerate()
                .filter(|(_, s)| !s.is_complete())
                .map(|(idx, _)| idx)
                .collect()
        };

        let mut workers = JoinSet::new();
        for idx in initial_incomplete {
            let c = ctx.clone();
            workers.spawn(async move { worker_loop(c, idx).await });
        }

        let mut first_error: Option<String> = None;
        while let Some(res) = workers.join_next().await {
            match res {
                Ok(Ok(())) => {}
                Ok(Err(err)) => {
                    if first_error.is_none() && !seg_cancel.is_cancelled() {
                        first_error = Some(err);
                    }
                    if !ctx.fallback_to_single.load(Ordering::Relaxed) {
                        seg_cancel.cancel();
                    }
                }
                Err(join_err) => {
                    if first_error.is_none() && !seg_cancel.is_cancelled() {
                        first_error = Some(format!("Worker error: {join_err}"));
                    }
                    seg_cancel.cancel();
                }
            }
        }

        let need_fallback = ctx.fallback_to_single.load(Ordering::Relaxed);
        let _ = ctx.writer.sync_data();
        drop(ctx);

        if need_fallback && !cancel.is_cancelled() {
            // Server ignored Range mid-download; fall back cleanly to single stream
            progress.segments.lock().unwrap().clear();
            progress.downloaded.store(0, Ordering::Relaxed);
            progress.net_received.store(0, Ordering::Relaxed);
            progress.disk_written.store(0, Ordering::Relaxed);
            return run_single_stream(
                client,
                task,
                temp_path,
                final_path,
                limiter,
                cancel,
                progress,
                opts,
            )
            .await;
        }

        if cancel.is_cancelled() {
            return RunOutcome::Paused;
        }

        if seg_cancel.is_cancelled() {
            return if let Some(err) = first_error {
                RunOutcome::Failed(err)
            } else {
                RunOutcome::Paused
            };
        }

        if let Some(err) = first_error {
            return RunOutcome::Failed(err);
        }

        // Verify all segments completed
        let total_written: u64 = progress.segments.lock().unwrap().iter().map(|s| s.downloaded).sum();
        if total_written != total {
            return RunOutcome::Failed(format!(
                "Incomplete download ({total_written}/{total} bytes)"
            ));
        }

        return match finalize_file_with_policy(&temp_path, &final_path, &opts.conflict_policy) {
            Ok(path) => RunOutcome::Completed {
                final_path: path,
                total_size: total,
            },
            Err(e) => RunOutcome::Failed(format!("Finalize failed: {e}")),
        };
    }

    run_single_stream(client, task, temp_path, final_path, limiter, cancel, progress, opts).await
}

#[allow(clippy::too_many_arguments)]
async fn run_single_stream(
    client: Client,
    task: DownloadTask,
    temp_path: PathBuf,
    final_path: PathBuf,
    limiter: Arc<SpeedLimiter>,
    cancel: CancellationToken,
    progress: SharedProgress,
    opts: DownloadOptions,
) -> RunOutcome {
    let headers = build_request_headers(&task.headers);
    let mut attempt = 0u32;
    let max_retries = opts.max_retries;

    loop {
        if cancel.is_cancelled() {
            return RunOutcome::Paused;
        }

        let resp_res = tokio::select! {
            _ = cancel.cancelled() => return RunOutcome::Paused,
            r = client.get(&task.final_url).headers(headers.clone()).send() => r,
        };
        let resp = match resp_res {
            Ok(r) if r.status().is_success() => r,
            Ok(r) => {
                let code = r.status().as_u16();
                if attempt < max_retries && (code == 429 || code >= 500) {
                    attempt += 1;
                    if sleep_backoff(attempt, &cancel).await {
                        return RunOutcome::Paused;
                    }
                    continue;
                }
                return RunOutcome::Failed(format!("Server returned HTTP {code}"));
            }
            Err(e) => {
                if attempt < max_retries {
                    attempt += 1;
                    if sleep_backoff(attempt, &cancel).await {
                        return RunOutcome::Paused;
                    }
                    continue;
                }
                return RunOutcome::Failed(format!("Network error: {e}"));
            }
        };

        if let Some(len) = resp.content_length() {
            progress.total_size.store(len, Ordering::Relaxed);
            progress.has_total_size.store(true, Ordering::Relaxed);
        }

        let writer = match PositionedWriter::open_truncate(&temp_path) {
            Ok(w) => w,
            Err(e) => return RunOutcome::Failed(format!("File error: {e}")),
        };

        progress.downloaded.store(0, Ordering::Relaxed);
        progress.net_received.store(0, Ordering::Relaxed);
        progress.disk_written.store(0, Ordering::Relaxed);
        progress.segments.lock().unwrap().clear();

        let mut stream = resp.bytes_stream();
        let mut buf: Vec<u8> = Vec::with_capacity(WRITE_BUFFER_CAP);
        let mut offset = 0u64;
        let mut failed_err: Option<String> = None;

        while let Some(item) = tokio::select! {
            _ = cancel.cancelled() => None,
            next = stream.next() => next,
        } {
            match item {
                Ok(chunk) => {
                    limiter.consume(chunk.len(), &cancel).await;
                    if cancel.is_cancelled() {
                        break;
                    }
                    progress
                        .net_received
                        .fetch_add(chunk.len() as u64, Ordering::Relaxed);
                    buf.extend_from_slice(&chunk);
                    if buf.len() >= WRITE_BUFFER_CAP {
                        let written = buf.len() as u64;
                        if let Err(e) = flush_buffer(&writer, offset, &mut buf).await {
                            failed_err = Some(format!("Write error: {e}"));
                            break;
                        }
                        offset += written;
                        progress.disk_written.fetch_add(written, Ordering::Relaxed);
                        progress.downloaded.store(offset, Ordering::Relaxed);
                    }
                }
                Err(e) => {
                    failed_err = Some(format!("Stream error: {e}"));
                    break;
                }
            }
        }

        if !buf.is_empty() && failed_err.is_none() {
            let written = buf.len() as u64;
            if let Err(e) = flush_buffer(&writer, offset, &mut buf).await {
                failed_err = Some(format!("Write error: {e}"));
            } else {
                offset += written;
                progress.disk_written.fetch_add(written, Ordering::Relaxed);
                progress.downloaded.store(offset, Ordering::Relaxed);
            }
        }

        let _ = writer.sync_data();
        drop(writer);

        if cancel.is_cancelled() {
            return RunOutcome::Paused;
        }

        if let Some(err) = failed_err {
            if attempt < max_retries {
                attempt += 1;
                if sleep_backoff(attempt, &cancel).await {
                    return RunOutcome::Paused;
                }
                continue;
            }
            return RunOutcome::Failed(err);
        }

        progress.total_size.store(offset, Ordering::Relaxed);
        progress.has_total_size.store(true, Ordering::Relaxed);

        return match finalize_file_with_policy(&temp_path, &final_path, &opts.conflict_policy) {
            Ok(path) => RunOutcome::Completed {
                final_path: path,
                total_size: offset,
            },
            Err(e) => RunOutcome::Failed(format!("Finalize failed: {e}")),
        };
    }
}

async fn worker_loop(ctx: Arc<SharedCtx>, initial_idx: usize) -> Result<(), String> {
    let mut seg_idx = initial_idx;

    loop {
        download_segment(&ctx, seg_idx).await?;
        if ctx.cancel.is_cancelled() {
            return Ok(());
        }

        // Dynamic work stealing: split the unfinished segment with the largest remaining bytes
        match steal_segment(&ctx.progress) {
            Some(new_idx) => seg_idx = new_idx,
            None => return Ok(()),
        }
    }
}

fn steal_segment(progress: &SharedProgress) -> Option<usize> {
    let mut segs = progress.segments.lock().unwrap();
    let mut best: Option<(usize, u64)> = None;

    for (idx, seg) in segs.iter().enumerate() {
        let rem = seg.remaining();
        if rem >= MIN_SPLIT_REMAINING {
            match best {
                Some((_, best_rem)) if rem <= best_rem => {}
                _ => best = Some((idx, rem)),
            }
        }
    }

    let (victim_idx, rem) = best?;
    let victim = &mut segs[victim_idx];
    let cur_pos = victim.current_pos();
    let old_end = victim.end;
    let mid = cur_pos + rem / 2;
    if mid >= old_end {
        return None;
    }

    victim.end = mid;
    let new_id = segs.len();
    segs.push(SegmentState {
        id: new_id,
        start: mid + 1,
        end: old_end,
        downloaded: 0,
    });
    Some(new_id)
}

async fn download_segment(ctx: &Arc<SharedCtx>, seg_idx: usize) -> Result<(), String> {
    let mut attempt = 0u32;

    loop {
        if ctx.cancel.is_cancelled() {
            return Ok(());
        }

        let (req_start, req_end) = {
            let segs = ctx.progress.segments.lock().unwrap();
            let seg = &segs[seg_idx];
            if seg.is_complete() {
                return Ok(());
            }
            (seg.current_pos(), seg.end)
        };

        let mut headers = build_request_headers(&ctx.headers);
        let range_val = format!("bytes={req_start}-{req_end}");
        if let Ok(hv) = HeaderValue::from_str(&range_val) {
            headers.insert(RANGE, hv);
        }
        if let Some(ref ir) = ctx.if_range {
            if let Ok(hv) = HeaderValue::from_str(ir) {
                headers.insert(IF_RANGE, hv);
            }
        }

        let resp = match tokio::select! {
            _ = ctx.cancel.cancelled() => return Ok(()),
            r = ctx.client.get(&ctx.url).headers(headers).send() => r,
        } {
            Ok(r) => r,
            Err(e) => {
                if ctx.cancel.is_cancelled() {
                    return Ok(());
                }
                if attempt < ctx.max_retries {
                    attempt += 1;
                    if sleep_backoff(attempt, &ctx.cancel).await {
                        return Ok(());
                    }
                    continue;
                }
                return Err(format!("Network error: {e}"));
            }
        };

        let status = resp.status();
        if status == StatusCode::OK {
            // Server ignored Range or resource changed (If-Range mismatch)
            ctx.fallback_to_single.store(true, Ordering::Relaxed);
            ctx.cancel.cancel();
            return Err("Range unsupported by server".to_string());
        }

        if status != StatusCode::PARTIAL_CONTENT {
            let code = status.as_u16();
            if attempt < ctx.max_retries && (code == 429 || code >= 500) {
                attempt += 1;
                if sleep_backoff(attempt, &ctx.cancel).await {
                    return Ok(());
                }
                continue;
            }
            return Err(format!("Server returned HTTP {code}"));
        }

        // Successful connection resets retry count
        attempt = 0;

        let mut stream = resp.bytes_stream();
        let mut buf: Vec<u8> = Vec::with_capacity(WRITE_BUFFER_CAP);
        let mut buf_start = req_start;
        let mut write_cursor = req_start;
        let mut seg_done = false;
        let mut retry_needed = false;

        while let Some(item) = tokio::select! {
            _ = ctx.cancel.cancelled() => None,
            next = stream.next() => next,
        } {
            let chunk = match item {
                Ok(c) => c,
                Err(e) => {
                    if !ctx.cancel.is_cancelled() {
                        // Flush already-buffered bytes before retrying
                        if !buf.is_empty() {
                            flush_segment_buffer(ctx, seg_idx, buf_start, &mut buf).await?;
                        }
                        if attempt < ctx.max_retries {
                            attempt += 1;
                            if sleep_backoff(attempt, &ctx.cancel).await {
                                return Ok(());
                            }
                            retry_needed = true;
                            break;
                        }
                        return Err(format!("Stream error: {e}"));
                    }
                    break;
                }
            };

            if chunk.is_empty() {
                continue;
            }

            // Re-read current segment end in case a peer stole our tail
            let current_end = {
                let segs = ctx.progress.segments.lock().unwrap();
                segs[seg_idx].end
            };

            if write_cursor > current_end {
                seg_done = true;
                break;
            }

            let allowed = (current_end - write_cursor + 1) as usize;
            let take_len = chunk.len().min(allowed);
            let slice = &chunk[..take_len];

            ctx.limiter.consume(take_len, &ctx.cancel).await;
            if ctx.cancel.is_cancelled() {
                break;
            }

            // Re-check after limiter wait in case end shrank while waiting
            let latest_end = {
                let segs = ctx.progress.segments.lock().unwrap();
                segs[seg_idx].end
            };
            if write_cursor > latest_end {
                seg_done = true;
                break;
            }
            let final_take = slice.len().min((latest_end - write_cursor + 1) as usize);
            ctx.progress
                .net_received
                .fetch_add(final_take as u64, Ordering::Relaxed);
            buf.extend_from_slice(&slice[..final_take]);
            write_cursor += final_take as u64;

            if buf.len() >= WRITE_BUFFER_CAP || write_cursor > latest_end {
                flush_segment_buffer(ctx, seg_idx, buf_start, &mut buf).await?;
                buf_start = write_cursor;
            }

            if write_cursor > latest_end {
                seg_done = true;
                break;
            }
        }

        if !buf.is_empty() {
            flush_segment_buffer(ctx, seg_idx, buf_start, &mut buf).await?;
        }

        if retry_needed {
            continue;
        }

        if ctx.cancel.is_cancelled() || seg_done {
            return Ok(());
        }

        // Check whether server closed stream early before reaching segment end
        let remaining = {
            let segs = ctx.progress.segments.lock().unwrap();
            segs[seg_idx].remaining()
        };
        if remaining == 0 {
            return Ok(());
        }

        if attempt < ctx.max_retries {
            attempt += 1;
            if sleep_backoff(attempt, &ctx.cancel).await {
                return Ok(());
            }
            continue;
        }

        return Err("Connection closed prematurely".to_string());
    }
}

async fn flush_buffer(writer: &PositionedWriter, offset: u64, buf: &mut Vec<u8>) -> std::io::Result<()> {
    if buf.is_empty() {
        return Ok(());
    }
    let w = writer.clone();
    let data = std::mem::replace(buf, Vec::with_capacity(WRITE_BUFFER_CAP));
    tokio::task::spawn_blocking(move || w.write_all_at(offset, &data))
        .await
        .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e))?
}

async fn flush_segment_buffer(
    ctx: &Arc<SharedCtx>,
    seg_idx: usize,
    offset: u64,
    buf: &mut Vec<u8>,
) -> Result<(), String> {
    if buf.is_empty() {
        return Ok(());
    }
    let len = buf.len() as u64;
    flush_buffer(&ctx.writer, offset, buf)
        .await
        .map_err(|e| format!("Write error: {e}"))?;
    ctx.progress.disk_written.fetch_add(len, Ordering::Relaxed);

    let mut segs = ctx.progress.segments.lock().unwrap();
    let seg = &mut segs[seg_idx];
    let new_dl = (offset + len).saturating_sub(seg.start);
    let added = new_dl.saturating_sub(seg.downloaded);
    if new_dl > seg.downloaded {
        seg.downloaded = new_dl.min(seg.total_len());
    }
    drop(segs);
    if added > 0 {
        ctx.progress.downloaded.fetch_add(added, Ordering::Relaxed);
    }
    Ok(())
}

async fn sleep_backoff(attempt: u32, cancel: &CancellationToken) -> bool {
    let ms = 500u64.saturating_mul(1u64 << attempt.saturating_sub(1).min(4));
    tokio::select! {
        _ = cancel.cancelled() => true,
        _ = tokio::time::sleep(Duration::from_millis(ms)) => false,
    }
}

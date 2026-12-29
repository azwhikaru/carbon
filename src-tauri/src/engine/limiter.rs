use std::collections::VecDeque;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};
use tokio::sync::Mutex;
use tokio_util::sync::CancellationToken;

struct BucketState {
    tokens: f64,
    last_refill: Instant,
}

pub struct SpeedLimiter {
    limit_bps: AtomicU64,
    bucket: Mutex<BucketState>,
}

impl SpeedLimiter {
    pub fn new(limit_bps: u64) -> Self {
        Self {
            limit_bps: AtomicU64::new(limit_bps),
            bucket: Mutex::new(BucketState {
                tokens: 0.0,
                last_refill: Instant::now(),
            }),
        }
    }

    pub fn set_limit(&self, limit_bps: u64) {
        self.limit_bps.store(limit_bps, Ordering::Relaxed);
    }

    pub fn get_limit(&self) -> u64 {
        self.limit_bps.load(Ordering::Relaxed)
    }

    pub async fn consume(&self, bytes: usize, cancel: &CancellationToken) {
        if bytes == 0 {
            return;
        }
        let mut remaining = bytes as f64;
        loop {
            let limit = self.limit_bps.load(Ordering::Relaxed);
            if limit == 0 || cancel.is_cancelled() {
                return;
            }

            let wait = {
                let mut state = self.bucket.lock().await;
                let now = Instant::now();
                let elapsed = now.duration_since(state.last_refill).as_secs_f64();
                state.last_refill = now;

                let rate = limit as f64;
                // Allow a small burst (0.25s) so multiple segments stay smooth
                let burst = (rate * 0.25).max(32.0 * 1024.0);
                state.tokens = (state.tokens + elapsed * rate).min(burst);

                if state.tokens >= remaining {
                    state.tokens -= remaining;
                    return;
                }

                if state.tokens > 0.0 {
                    remaining -= state.tokens;
                    state.tokens = 0.0;
                }

                let needed_secs = (remaining / rate).min(0.05);
                Duration::from_secs_f64(needed_secs.max(0.002))
            };

            tokio::select! {
                _ = cancel.cancelled() => return,
                _ = tokio::time::sleep(wait) => {}
            }
        }
    }
}

pub struct SpeedMeter {
    samples: VecDeque<(Instant, u64)>,
    window: Duration,
    smoothed_bps: f64,
}

impl SpeedMeter {
    pub fn new() -> Self {
        Self {
            samples: VecDeque::with_capacity(16),
            window: Duration::from_secs(3),
            smoothed_bps: 0.0,
        }
    }

    pub fn record(&mut self, downloaded: u64, now: Instant) -> u64 {
        self.samples.push_back((now, downloaded));
        while self.samples.len() > 2 {
            if let Some((front_t, _)) = self.samples.front() {
                if now.duration_since(*front_t) > self.window {
                    self.samples.pop_front();
                } else {
                    break;
                }
            }
        }

        if self.samples.len() < 2 {
            return 0;
        }

        let (t0, b0) = self.samples.front().copied().unwrap();
        let dt = now.duration_since(t0).as_secs_f64();
        if dt < 0.08 {
            return self.smoothed_bps.round() as u64;
        }

        let raw_bps = downloaded.saturating_sub(b0) as f64 / dt;
        if self.smoothed_bps <= 0.0 {
            self.smoothed_bps = raw_bps;
        } else {
            self.smoothed_bps = self.smoothed_bps * 0.35 + raw_bps * 0.65;
        }
        self.smoothed_bps.round().max(0.0) as u64
    }

    pub fn compute_eta(speed_bps: u64, downloaded: u64, total_size: Option<u64>) -> Option<u64> {
        let total = total_size?;
        if speed_bps == 0 || downloaded >= total {
            return None;
        }
        let rem = total - downloaded;
        Some((rem + speed_bps - 1) / speed_bps)
    }

    pub fn reset(&mut self) {
        self.samples.clear();
        self.smoothed_bps = 0.0;
    }
}

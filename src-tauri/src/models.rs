use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TaskStatus {
    Queued,
    Downloading,
    Paused,
    Completed,
    Error,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SegmentState {
    pub id: usize,
    pub start: u64,
    pub end: u64, // inclusive
    pub downloaded: u64,
}

impl SegmentState {
    pub fn total_len(&self) -> u64 {
        if self.end >= self.start {
            self.end - self.start + 1
        } else {
            0
        }
    }

    pub fn remaining(&self) -> u64 {
        self.total_len().saturating_sub(self.downloaded)
    }

    pub fn current_pos(&self) -> u64 {
        self.start.saturating_add(self.downloaded)
    }

    pub fn is_complete(&self) -> bool {
        self.downloaded >= self.total_len()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpeedSample {
    pub net_bps: u64,
    pub disk_bps: u64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskStats {
    pub peak_net_bps: u64,
    pub avg_net_bps: u64,
    pub peak_disk_bps: u64,
    pub avg_disk_bps: u64,
    pub duration_ms: u64,
    #[serde(default)]
    pub samples: Vec<SpeedSample>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadTask {
    pub id: String,
    pub url: String,
    pub final_url: String,
    pub filename: String,
    pub save_dir: String,
    pub file_path: String,
    pub temp_path: String,
    pub total_size: Option<u64>,
    pub downloaded: u64,
    #[serde(default)]
    pub speed: u64,
    #[serde(default)]
    pub disk_speed: u64,
    #[serde(default)]
    pub eta: Option<u64>,
    pub status: TaskStatus,
    pub supports_range: bool,
    pub etag: Option<String>,
    pub last_modified: Option<String>,
    pub mime: Option<String>,
    #[serde(default)]
    pub headers: HashMap<String, String>,
    #[serde(default)]
    pub segments: Vec<SegmentState>,
    pub error: Option<String>,
    pub created_at: i64,
    #[serde(default)]
    pub started_at: Option<i64>,
    pub completed_at: Option<i64>,
    #[serde(default)]
    pub filename_locked: bool,
    #[serde(default)]
    pub file_missing: bool,
    #[serde(default)]
    pub stats: TaskStats,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub current_version: String,
    pub latest_version: String,
    pub has_update: bool,
    pub tag_name: String,
    pub release_url: String,
    pub download_url: Option<String>,
    pub published_at: Option<String>,
    pub prerelease: bool,
    pub channel: String,
    pub build_sha: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddTaskRequest {
    pub url: String,
    pub filename: Option<String>,
    pub save_dir: Option<String>,
    pub headers: Option<HashMap<String, String>>,
    pub auto_start: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProbeResult {
    pub final_url: String,
    pub filename: String,
    pub total_size: Option<u64>,
    pub supports_range: bool,
    pub etag: Option<String>,
    pub last_modified: Option<String>,
    pub mime: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CategoryRule {
    pub id: String,
    pub folder: String,
    pub extensions: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HeaderOverride {
    pub id: String,
    pub name: String,
    pub value: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct GlobalStats {
    pub total_files: u64,
    pub total_bytes: u64,
    pub total_duration_ms: u64,
    pub largest_file_bytes: u64,
    pub largest_file_name: String,
    pub peak_speed_bps: u64,
    pub peak_speed_file: String,
    pub longest_duration_ms: u64,
    pub longest_duration_file: String,
    pub peak_disk_bps: u64,
    pub last_completed_at: Option<i64>,
}

pub fn default_category_rules() -> Vec<CategoryRule> {
    let ext = |items: &[&str]| items.iter().map(|s| (*s).to_string()).collect();
    vec![
        CategoryRule {
            id: "video".to_string(),
            folder: "Video".to_string(),
            extensions: ext(&["mp4", "mkv", "mov", "avi", "webm", "flv", "wmv", "m4v", "ts"]),
        },
        CategoryRule {
            id: "audio".to_string(),
            folder: "Music".to_string(),
            extensions: ext(&["mp3", "flac", "wav", "aac", "ogg", "m4a", "opus", "wma"]),
        },
        CategoryRule {
            id: "compressed".to_string(),
            folder: "Compressed".to_string(),
            extensions: ext(&["zip", "rar", "7z", "tar", "gz", "bz2", "xz", "zst", "iso", "dmg"]),
        },
        CategoryRule {
            id: "documents".to_string(),
            folder: "Documents".to_string(),
            extensions: ext(&["pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "md", "csv", "epub"]),
        },
        CategoryRule {
            id: "programs".to_string(),
            folder: "Programs".to_string(),
            extensions: ext(&["exe", "msi", "msix", "appimage", "deb", "rpm", "pkg", "apk"]),
        },
        CategoryRule {
            id: "images".to_string(),
            folder: "Images".to_string(),
            extensions: ext(&["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "avif", "heic", "ico"]),
        },
    ]
}

fn default_progress_style() -> String {
    "bar".to_string()
}

fn default_proxy_mode() -> String {
    "system".to_string()
}

fn default_true() -> bool {
    true
}

fn default_verify_effect() -> String {
    "wave".to_string()
}

fn default_file_conflict() -> String {
    "rename".to_string()
}

fn default_max_retries() -> u32 {
    3
}

fn default_timeout_secs() -> u64 {
    20
}

fn default_update_channel() -> String {
    "stable".to_string()
}

fn default_category_priority() -> Vec<String> {
    vec![
        "extension".to_string(),
        "mime".to_string(),
        "signature".to_string(),
    ]
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AppSettings {
    pub download_dir: String,
    pub segments: usize,
    pub max_concurrent: usize,
    pub speed_limit_bps: u64,
    pub close_to_tray: bool,
    pub start_minimized: bool,
    pub auto_start: bool,
    pub confirm_browser_downloads: bool,
    pub theme: String,
    pub language: String,
    #[serde(default = "default_progress_style")]
    pub progress_style: String,
    #[serde(default = "default_proxy_mode")]
    pub proxy_mode: String,
    #[serde(default)]
    pub proxy_url: String,
    #[serde(default)]
    pub proxy_username: String,
    #[serde(default)]
    pub proxy_password: String,
    #[serde(default)]
    pub user_agent: String,
    #[serde(default = "default_true")]
    pub use_browser_headers: bool,
    #[serde(default = "default_verify_effect")]
    pub verify_effect: String,
    #[serde(default = "default_true")]
    pub organize_by_category: bool,
    #[serde(default = "default_true")]
    pub classify_by_extension: bool,
    #[serde(default = "default_true")]
    pub classify_by_mime: bool,
    #[serde(default = "default_true")]
    pub classify_by_signature: bool,
    #[serde(default = "default_category_priority")]
    pub category_priority: Vec<String>,
    #[serde(default = "default_category_rules")]
    pub category_rules: Vec<CategoryRule>,
    #[serde(default)]
    pub header_overrides: Vec<HeaderOverride>,
    #[serde(default = "default_true")]
    pub use_server_filename: bool,
    #[serde(default = "default_true")]
    pub use_server_mime: bool,
    #[serde(default = "default_file_conflict")]
    pub file_conflict: String,
    #[serde(default = "default_true")]
    pub preallocate_file: bool,
    #[serde(default)]
    pub keep_server_timestamp: bool,
    #[serde(default = "default_max_retries")]
    pub max_retries: u32,
    #[serde(default = "default_timeout_secs")]
    pub timeout_secs: u64,
    #[serde(default)]
    pub ignore_tls_errors: bool,
    #[serde(default = "default_update_channel")]
    pub update_channel: String,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            download_dir: crate::storage::default_download_dir()
                .to_string_lossy()
                .to_string(),
            segments: 8,
            max_concurrent: 3,
            speed_limit_bps: 0,
            close_to_tray: true,
            start_minimized: false,
            auto_start: false,
            confirm_browser_downloads: false,
            theme: "system".to_string(),
            language: "auto".to_string(),
            progress_style: "bar".to_string(),
            proxy_mode: "system".to_string(),
            proxy_url: String::new(),
            proxy_username: String::new(),
            proxy_password: String::new(),
            user_agent: String::new(),
            use_browser_headers: true,
            verify_effect: default_verify_effect(),
            organize_by_category: true,
            classify_by_extension: true,
            classify_by_mime: true,
            classify_by_signature: true,
            category_priority: default_category_priority(),
            category_rules: default_category_rules(),
            header_overrides: Vec::new(),
            use_server_filename: true,
            use_server_mime: true,
            file_conflict: default_file_conflict(),
            preallocate_file: true,
            keep_server_timestamp: false,
            max_retries: default_max_retries(),
            timeout_secs: default_timeout_secs(),
            ignore_tls_errors: false,
            update_channel: default_update_channel(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProgressTick {
    pub id: String,
    pub downloaded: u64,
    pub total_size: Option<u64>,
    pub speed: u64,
    pub disk_speed: u64,
    pub eta: Option<u64>,
    pub segments: Vec<SegmentState>,
    #[serde(default)]
    pub sample: Option<SpeedSample>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BridgeConfirmPayload {
    pub url: String,
    pub filename: Option<String>,
    pub headers: HashMap<String, String>,
    pub total_size: Option<u64>,
    pub mime: Option<String>,
}

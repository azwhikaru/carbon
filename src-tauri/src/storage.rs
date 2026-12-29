use crate::models::{AppSettings, DownloadTask, GlobalStats, TaskStatus};
use serde::{de::DeserializeOwned, Serialize};
use std::fs::{self, File};
use std::io::{self, Write};
use std::path::{Path, PathBuf};

pub fn default_download_dir() -> PathBuf {
    if let Some(dirs) = directories::UserDirs::new() {
        if let Some(dl) = dirs.download_dir() {
            return dl.to_path_buf();
        }
        return dirs.home_dir().to_path_buf();
    }
    std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."))
}

pub fn default_data_dir() -> PathBuf {
    if let Some(proj) = directories::ProjectDirs::from("dev", "carbon", "Carbon") {
        return proj.data_local_dir().to_path_buf();
    }
    default_download_dir().join(".carbon")
}

#[derive(Debug, Clone)]
pub struct Storage {
    data_dir: PathBuf,
}

impl Storage {
    pub fn new(data_dir: PathBuf) -> Self {
        Self { data_dir }
    }

    pub fn data_dir(&self) -> &Path {
        &self.data_dir
    }

    fn tasks_path(&self) -> PathBuf {
        self.data_dir.join("state.json")
    }

    fn settings_path(&self) -> PathBuf {
        self.data_dir.join("settings.json")
    }

    fn stats_path(&self) -> PathBuf {
        self.data_dir.join("stats.json")
    }

    pub fn load_stats(&self) -> Option<GlobalStats> {
        load_json_with_backup(&self.stats_path())
    }

    pub fn save_stats(&self, stats: &GlobalStats) -> io::Result<()> {
        save_json_atomic(&self.stats_path(), stats)
    }

    pub fn load_tasks(&self) -> Vec<DownloadTask> {
        let mut tasks: Vec<DownloadTask> = load_json_with_backup(&self.tasks_path()).unwrap_or_default();
        for task in &mut tasks {
            if matches!(task.status, TaskStatus::Downloading | TaskStatus::Queued) {
                task.status = TaskStatus::Paused;
            }
            task.speed = 0;
            task.eta = None;
        }
        tasks
    }

    pub fn save_tasks(&self, tasks: &[DownloadTask]) -> io::Result<()> {
        save_json_atomic(&self.tasks_path(), tasks)
    }

    pub fn load_settings(&self) -> AppSettings {
        let mut settings: AppSettings =
            load_json_with_backup(&self.settings_path()).unwrap_or_default();
        settings.segments = settings.segments.clamp(1, 64);
        settings.max_concurrent = settings.max_concurrent.clamp(1, 16);
        if !matches!(settings.proxy_mode.as_str(), "system" | "none" | "custom") {
            settings.proxy_mode = "system".to_string();
        }
        if !matches!(settings.verify_effect.as_str(), "wave" | "confetti" | "none") {
            settings.verify_effect = "wave".to_string();
        }
        settings.user_agent = settings.user_agent.trim().to_string();
        settings.category_priority =
            crate::engine::classify::normalize_category_priority(settings.category_priority);
        settings.header_overrides =
            crate::engine::normalize_header_overrides(settings.header_overrides);
        if !matches!(
            settings.file_conflict.as_str(),
            "rename" | "overwrite" | "skip"
        ) {
            settings.file_conflict = "rename".to_string();
        }
        settings.max_retries = settings.max_retries.min(10);
        settings.timeout_secs = settings.timeout_secs.clamp(5, 120);
        if !matches!(settings.update_channel.as_str(), "stable" | "rolling") {
            settings.update_channel = "stable".to_string();
        }
        if settings.download_dir.trim().is_empty() {
            settings.download_dir = default_download_dir().to_string_lossy().to_string();
        }
        settings
    }

    pub fn save_settings(&self, settings: &AppSettings) -> io::Result<()> {
        save_json_atomic(&self.settings_path(), settings)
    }
}

fn backup_path(path: &Path) -> PathBuf {
    let mut os = path.as_os_str().to_os_string();
    os.push(".bak");
    PathBuf::from(os)
}

fn temp_path(path: &Path) -> PathBuf {
    let mut os = path.as_os_str().to_os_string();
    os.push(".tmp");
    PathBuf::from(os)
}

fn load_json_with_backup<T: DeserializeOwned>(path: &Path) -> Option<T> {
    if let Ok(bytes) = fs::read(path) {
        if let Ok(val) = serde_json::from_slice(&bytes) {
            return Some(val);
        }
    }
    let bak = backup_path(path);
    if let Ok(bytes) = fs::read(&bak) {
        if let Ok(val) = serde_json::from_slice(&bytes) {
            return Some(val);
        }
    }
    None
}

fn save_json_atomic<T: Serialize + ?Sized>(path: &Path, value: &T) -> io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let data = serde_json::to_vec(value)
        .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e))?;

    let tmp = temp_path(path);
    let bak = backup_path(path);

    {
        let mut f = File::create(&tmp)?;
        f.write_all(&data)?;
        f.sync_all()?;
    }

    // Remove stale backup before rotating
    let _ = fs::remove_file(&bak);

    let had_existing = path.exists();
    if had_existing {
        fs::rename(path, &bak)?;
    }

    if let Err(err) = fs::rename(&tmp, path) {
        if had_existing {
            let _ = fs::rename(&bak, path);
        }
        let _ = fs::remove_file(&tmp);
        return Err(err);
    }

    let _ = fs::remove_file(&bak);
    Ok(())
}

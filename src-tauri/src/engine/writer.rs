use std::fs::{self, File, OpenOptions};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;

#[derive(Clone)]
pub struct PositionedWriter {
    file: Arc<File>,
}

impl PositionedWriter {
    pub fn open_or_create(path: &Path, preallocate: Option<u64>) -> io::Result<Self> {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }
        let file = OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .open(path)?;

        if let Some(len) = preallocate {
            let current_len = file.metadata()?.len();
            if current_len < len {
                file.set_len(len)?;
            }
        }

        Ok(Self {
            file: Arc::new(file),
        })
    }

    pub fn open_truncate(path: &Path) -> io::Result<Self> {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }
        let file = OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(true)
            .open(path)?;

        Ok(Self {
            file: Arc::new(file),
        })
    }

    pub fn set_len(&self, len: u64) -> io::Result<()> {
        self.file.set_len(len)
    }

    pub fn write_all_at(&self, mut offset: u64, mut data: &[u8]) -> io::Result<()> {
        while !data.is_empty() {
            let written = write_at_raw(&self.file, offset, data)?;
            if written == 0 {
                return Err(io::Error::new(
                    io::ErrorKind::WriteZero,
                    "failed to write data to disk",
                ));
            }
            offset += written as u64;
            data = &data[written..];
        }
        Ok(())
    }

    pub fn sync_data(&self) -> io::Result<()> {
        self.file.sync_data()
    }
}

#[cfg(windows)]
fn write_at_raw(file: &File, offset: u64, data: &[u8]) -> io::Result<usize> {
    use std::os::windows::fs::FileExt;
    file.seek_write(data, offset)
}

#[cfg(unix)]
fn write_at_raw(file: &File, offset: u64, data: &[u8]) -> io::Result<usize> {
    use std::os::unix::fs::FileExt;
    file.write_at(data, offset)
}

pub fn unique_file_path(dir: &Path, filename: &str) -> PathBuf {
    let candidate = dir.join(filename);
    if !candidate.exists() {
        return candidate;
    }

    let path = Path::new(filename);
    let stem = path
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "download".to_string());
    let ext = path
        .extension()
        .map(|e| e.to_string_lossy().to_string())
        .unwrap_or_default();

    for i in 1..10_000 {
        let name = if ext.is_empty() {
            format!("{stem} ({i})")
        } else {
            format!("{stem} ({i}).{ext}")
        };
        let next = dir.join(name);
        if !next.exists() {
            return next;
        }
    }

    dir.join(format!("{stem}-{}", uuid::Uuid::new_v4()))
}

pub fn finalize_file(temp_path: &Path, desired_final_path: &Path) -> io::Result<PathBuf> {
    finalize_file_with_policy(temp_path, desired_final_path, "rename")
}

pub fn finalize_file_with_policy(
    temp_path: &Path,
    desired_final_path: &Path,
    policy: &str,
) -> io::Result<PathBuf> {
    let parent = desired_final_path
        .parent()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "invalid target path"))?;
    fs::create_dir_all(parent)?;

    let target = match policy {
        "skip" => {
            if desired_final_path.exists() {
                let _ = fs::remove_file(temp_path);
                return Ok(desired_final_path.to_path_buf());
            }
            desired_final_path.to_path_buf()
        }
        "overwrite" => {
            if desired_final_path.exists() {
                let _ = fs::remove_file(desired_final_path);
            }
            desired_final_path.to_path_buf()
        }
        _ => {
            if desired_final_path.exists() {
                let name = desired_final_path
                    .file_name()
                    .map(|n| n.to_string_lossy().to_string())
                    .unwrap_or_else(|| "download".to_string());
                unique_file_path(parent, &name)
            } else {
                desired_final_path.to_path_buf()
            }
        }
    };

    if fs::rename(temp_path, &target).is_ok() {
        return Ok(target);
    }

    // Fallback for cross-device or transient rename failures
    fs::copy(temp_path, &target)?;
    let _ = fs::remove_file(temp_path);
    Ok(target)
}

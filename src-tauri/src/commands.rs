use crate::bridge::BridgeState;
use crate::engine::DownloadEngine;
use crate::models::{
    AddTaskRequest, AppSettings, BridgeConfirmPayload, DownloadTask, GlobalStats, ProbeResult,
    UpdateInfo,
};
use crate::spawn_stats_window;
use serde::Serialize;
use std::collections::HashMap;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_autostart::ManagerExt as AutostartExt;
#[cfg(target_os = "linux")]
use tauri_plugin_opener::OpenerExt;

pub struct AppState {
    pub engine: DownloadEngine,
    pub bridge: BridgeState,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeStatus {
    pub platform: &'static str,
    pub browser_connected: bool,
    pub version: &'static str,
    pub build_sha: &'static str,
}

#[tauri::command]
pub async fn list_tasks(state: State<'_, AppState>) -> Result<Vec<DownloadTask>, String> {
    Ok(state.engine.list_tasks().await)
}

#[tauri::command]
pub async fn get_task(
    state: State<'_, AppState>,
    id: String,
) -> Result<Option<DownloadTask>, String> {
    Ok(state.engine.get_task(&id).await)
}

#[tauri::command]
pub async fn get_confirm_payload(
    state: State<'_, AppState>,
    confirm_id: String,
) -> Result<Option<BridgeConfirmPayload>, String> {
    Ok(state.bridge.get_confirm(&confirm_id))
}

#[tauri::command]
pub fn discard_confirm_payload(state: State<'_, AppState>, confirm_id: String) {
    state.bridge.remove_confirm(&confirm_id);
}

#[tauri::command]
pub async fn open_task_window(
    app: AppHandle,
    state: State<'_, AppState>,
    task_id: String,
) -> Result<(), String> {
    let task = state
        .engine
        .get_task(&task_id)
        .await
        .ok_or_else(|| "Task not found".to_string())?;
    let settings = state.engine.get_settings().await;
    spawn_stats_window(&app, task, settings);
    Ok(())
}

#[tauri::command]
pub async fn probe_url(
    state: State<'_, AppState>,
    url: String,
    headers: Option<HashMap<String, String>>,
) -> Result<ProbeResult, String> {
    state.engine.probe(&url, headers).await
}

#[tauri::command]
pub async fn add_download(
    state: State<'_, AppState>,
    req: AddTaskRequest,
) -> Result<DownloadTask, String> {
    state.engine.add_task(req).await
}

#[tauri::command]
pub async fn update_and_start_task(
    state: State<'_, AppState>,
    id: String,
    filename: Option<String>,
    save_dir: Option<String>,
) -> Result<DownloadTask, String> {
    state.engine.update_and_start_task(&id, filename, save_dir).await
}

#[tauri::command]
pub async fn pause_download(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.engine.pause_task(&id).await
}

#[tauri::command]
pub async fn resume_download(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.engine.resume_task(&id).await
}

#[tauri::command]
pub async fn retry_download(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.engine.retry_task(&id).await
}

#[tauri::command]
pub async fn retry_all_failed(state: State<'_, AppState>) -> Result<(), String> {
    state.engine.retry_all_failed().await;
    Ok(())
}

#[tauri::command]
pub async fn compute_task_sha256(
    state: State<'_, AppState>,
    id: String,
) -> Result<String, String> {
    let task = state
        .engine
        .get_task(&id)
        .await
        .ok_or_else(|| "Task not found".to_string())?;
    crate::engine::compute_file_sha256(std::path::PathBuf::from(task.file_path)).await
}

#[tauri::command]
pub async fn compute_task_hash(
    state: State<'_, AppState>,
    id: String,
    algorithm: String,
) -> Result<String, String> {
    let task = state
        .engine
        .get_task(&id)
        .await
        .ok_or_else(|| "Task not found".to_string())?;
    crate::engine::compute_file_hash(std::path::PathBuf::from(task.file_path), &algorithm).await
}

#[tauri::command]
pub async fn reset_category_rules(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<AppSettings, String> {
    let mut settings = state.engine.get_settings().await;
    settings.category_rules = crate::models::default_category_rules();
    let saved = state.engine.update_settings(settings).await?;
    let _ = app.emit("settings:updated", &saved);
    Ok(saved)
}

#[tauri::command]
pub async fn delete_download(
    state: State<'_, AppState>,
    id: String,
    delete_file: bool,
) -> Result<(), String> {
    state.engine.delete_task(&id, delete_file).await
}

#[tauri::command]
pub async fn delete_tasks(
    state: State<'_, AppState>,
    ids: Vec<String>,
    delete_file: bool,
) -> Result<usize, String> {
    state.engine.delete_tasks(&ids, delete_file).await
}

#[tauri::command]
pub async fn pause_tasks(state: State<'_, AppState>, ids: Vec<String>) -> Result<(), String> {
    state.engine.pause_tasks(&ids).await;
    Ok(())
}

#[tauri::command]
pub async fn resume_tasks(state: State<'_, AppState>, ids: Vec<String>) -> Result<(), String> {
    state.engine.resume_tasks(&ids).await;
    Ok(())
}

#[tauri::command]
pub async fn pause_all(state: State<'_, AppState>) -> Result<(), String> {
    state.engine.pause_all().await;
    Ok(())
}

#[tauri::command]
pub async fn resume_all(state: State<'_, AppState>) -> Result<(), String> {
    state.engine.resume_all().await;
    Ok(())
}

#[tauri::command]
pub async fn clear_completed(state: State<'_, AppState>) -> Result<(), String> {
    state.engine.clear_completed().await;
    Ok(())
}

#[tauri::command]
pub async fn get_settings(state: State<'_, AppState>) -> Result<AppSettings, String> {
    Ok(state.engine.get_settings().await)
}

#[tauri::command]
pub async fn get_global_stats(state: State<'_, AppState>) -> Result<GlobalStats, String> {
    Ok(state.engine.get_global_stats().await)
}

#[tauri::command]
pub async fn reset_global_stats(state: State<'_, AppState>) -> Result<GlobalStats, String> {
    state.engine.reset_global_stats().await
}

#[tauri::command]
pub async fn update_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    settings: AppSettings,
) -> Result<AppSettings, String> {
    let prev = state.engine.get_settings().await;
    let saved = state.engine.update_settings(settings).await?;

    if saved.auto_start != prev.auto_start {
        let mgr = app.autolaunch();
        if saved.auto_start {
            let _ = mgr.enable();
        } else {
            let _ = mgr.disable();
        }
    }

    if saved.language != prev.language {
        crate::update_tray_language(&app, &saved.language);
    }

    let _ = app.emit("settings:updated", &saved);
    Ok(saved)
}

#[tauri::command]
pub async fn open_task_file(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<(), String> {
    let task = state
        .engine
        .get_task(&id)
        .await
        .ok_or_else(|| "Task not found".to_string())?;
    let file_path = std::path::Path::new(&task.file_path);
    if !file_path.exists() {
        return Err("File not found".to_string());
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let norm = task.file_path.replace('/', "\\");
        std::process::Command::new("cmd.exe")
            .creation_flags(0x0800_0000)
            .raw_arg(format!("/C start \"\" \"{norm}\""))
            .spawn()
            .map_err(|e| e.to_string())?;
        let _ = app;
        return Ok(());
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&task.file_path)
            .spawn()
            .map_err(|e| e.to_string())?;
        let _ = app;
        return Ok(());
    }

    #[cfg(target_os = "linux")]
    {
        app.opener()
            .open_path(&task.file_path, None::<&str>)
            .map_err(|e| e.to_string())
    }
}

#[tauri::command]
pub async fn reveal_task_file(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<(), String> {
    let task = state
        .engine
        .get_task(&id)
        .await
        .ok_or_else(|| "Task not found".to_string())?;

    let file_path = std::path::Path::new(&task.file_path);
    let save_dir = std::path::Path::new(&task.save_dir);

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let mut cmd = std::process::Command::new("explorer.exe");
        if file_path.exists() {
            let norm = task.file_path.replace('/', "\\");
            cmd.raw_arg(format!("/select,\"{norm}\""));
        } else if save_dir.exists() {
            let norm_dir = task.save_dir.replace('/', "\\");
            cmd.raw_arg(format!("\"{norm_dir}\""));
        } else {
            return Err("Folder not found".to_string());
        }
        cmd.spawn().map_err(|e| e.to_string())?;
        let _ = app;
        return Ok(());
    }

    #[cfg(target_os = "macos")]
    {
        let mut cmd = std::process::Command::new("open");
        if file_path.exists() {
            cmd.arg("-R").arg(&task.file_path);
        } else if save_dir.exists() {
            cmd.arg(&task.save_dir);
        } else {
            return Err("Folder not found".to_string());
        }
        cmd.spawn().map_err(|e| e.to_string())?;
        let _ = app;
        return Ok(());
    }

    #[cfg(target_os = "linux")]
    {
        if file_path.exists() {
            if app.opener().reveal_item_in_dir(&task.file_path).is_ok() {
                return Ok(());
            }
        }
        if save_dir.exists() {
            std::process::Command::new("xdg-open")
                .arg(&task.save_dir)
                .spawn()
                .map_err(|e| e.to_string())?;
            return Ok(());
        }
        Err("Folder not found".to_string())
    }
}

#[tauri::command]
pub async fn get_runtime_status(state: State<'_, AppState>) -> Result<RuntimeStatus, String> {
    let platform = if cfg!(target_os = "macos") {
        "macos"
    } else if cfg!(target_os = "linux") {
        "linux"
    } else {
        "windows"
    };
    Ok(RuntimeStatus {
        platform,
        browser_connected: state.bridge.is_browser_connected(),
        version: env!("CARGO_PKG_VERSION"),
        build_sha: env!("CARBON_BUILD_SHA"),
    })
}

#[tauri::command]
pub fn window_hide_to_tray(app: AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.hide();
    }
}

pub fn is_newer_version(current: &str, latest: &str) -> bool {
    let parse = |s: &str| -> (u64, u64, u64, bool) {
        let trimmed = s.trim().trim_start_matches(['v', 'V']);
        let (core, has_pre) = match trimmed.split_once('-') {
            Some((c, _)) => (c, true),
            None => (trimmed, false),
        };
        let mut parts = core.split('.');
        let maj = parts.next().and_then(|p| p.parse::<u64>().ok()).unwrap_or(0);
        let min = parts.next().and_then(|p| p.parse::<u64>().ok()).unwrap_or(0);
        let pat = parts.next().and_then(|p| p.parse::<u64>().ok()).unwrap_or(0);
        (maj, min, pat, has_pre)
    };
    let c = parse(current);
    let l = parse(latest);
    if (l.0, l.1, l.2) != (c.0, c.1, c.2) {
        return (l.0, l.1, l.2) > (c.0, c.1, c.2);
    }
    // Same major.minor.patch: stable > prerelease
    c.3 && !l.3
}

fn pick_platform_asset_url(assets: Option<&[serde_json::Value]>) -> Option<String> {
    let list = assets?;
    let matches_platform = |name: &str| -> bool {
        let lower = name.to_ascii_lowercase();
        if cfg!(target_os = "windows") {
            lower.ends_with(".exe") || lower.ends_with(".msi")
        } else if cfg!(target_os = "macos") {
            lower.ends_with(".dmg") || lower.ends_with(".app.tar.gz")
        } else {
            lower.ends_with(".appimage") || lower.ends_with(".deb") || lower.ends_with(".rpm")
        }
    };
    for asset in list {
        let name = asset.get("name").and_then(|v| v.as_str()).unwrap_or("");
        if matches_platform(name) {
            if let Some(url) = asset.get("browser_download_url").and_then(|v| v.as_str()) {
                return Some(url.to_string());
            }
        }
    }
    None
}

pub fn extract_rolling_sha(target_commitish: Option<&str>, body: Option<&str>) -> Option<String> {
    let is_hex_sha = |s: &str| {
        (7..=40).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_hexdigit())
    };
    if let Some(tc) = target_commitish.map(str::trim) {
        if is_hex_sha(tc) {
            return Some(tc[..7].to_ascii_lowercase());
        }
    }
    if let Some(text) = body {
        let mut rest = text;
        while let Some(open) = rest.find('(') {
            let after = &rest[open + 1..];
            if let Some(close) = after.find(')') {
                let candidate = after[..close].trim();
                if is_hex_sha(candidate) {
                    return Some(candidate[..7].to_ascii_lowercase());
                }
                rest = &after[close + 1..];
            } else {
                break;
            }
        }
    }
    None
}

#[tauri::command]
pub async fn check_for_updates(
    state: State<'_, AppState>,
    channel: Option<String>,
) -> Result<UpdateInfo, String> {
    const CURRENT: &str = env!("CARGO_PKG_VERSION");
    const BUILD_SHA: &str = env!("CARBON_BUILD_SHA");
    const RELEASES_PAGE: &str = "https://github.com/azwhikaru/carbon/releases";
    let settings = state.engine.get_settings().await;
    let effective_channel = match channel.as_deref().map(str::trim) {
        Some("rolling") => "rolling",
        Some("stable") => "stable",
        _ => {
            if settings.update_channel == "rolling" {
                "rolling"
            } else {
                "stable"
            }
        }
    };
    let client = state.engine.http_client().await;
    let ua = format!("Carbon/{CURRENT}");

    if effective_channel == "rolling" {
        let resp = client
            .get("https://api.github.com/repos/azwhikaru/carbon/releases/tags/rolling")
            .header("Accept", "application/vnd.github+json")
            .header("User-Agent", &ua)
            .send()
            .await
            .map_err(|e| format!("Network error: {e}"))?;

        if resp.status() == reqwest::StatusCode::NOT_FOUND {
            return Ok(UpdateInfo {
                current_version: CURRENT.to_string(),
                latest_version: "rolling".to_string(),
                has_update: false,
                tag_name: "rolling".to_string(),
                release_url: RELEASES_PAGE.to_string(),
                download_url: None,
                published_at: None,
                prerelease: true,
                channel: "rolling".to_string(),
                build_sha: BUILD_SHA.to_string(),
            });
        }
        if !resp.status().is_success() {
            return Err(format!("GitHub API HTTP {}", resp.status().as_u16()));
        }

        let rel: serde_json::Value = resp
            .bytes()
            .await
            .map_err(|e| format!("Network error: {e}"))
            .and_then(|b| serde_json::from_slice(&b).map_err(|e| format!("Parse error: {e}")))?;

        let remote_sha = extract_rolling_sha(
            rel.get("target_commitish").and_then(|v| v.as_str()),
            rel.get("body").and_then(|v| v.as_str()),
        );
        let has_update = match &remote_sha {
            Some(r) if !BUILD_SHA.is_empty() => !r.eq_ignore_ascii_case(BUILD_SHA),
            Some(_) => true,
            None => false,
        };
        let latest_version = remote_sha
            .as_deref()
            .map(|s| format!("rolling-{s}"))
            .unwrap_or_else(|| "rolling".to_string());
        let release_url = rel
            .get("html_url")
            .and_then(|v| v.as_str())
            .unwrap_or(RELEASES_PAGE)
            .to_string();
        let published_at = rel
            .get("published_at")
            .and_then(|v| v.as_str())
            .map(String::from);
        let download_url =
            pick_platform_asset_url(rel.get("assets").and_then(|v| v.as_array()).map(Vec::as_slice));

        return Ok(UpdateInfo {
            current_version: CURRENT.to_string(),
            latest_version,
            has_update,
            tag_name: "rolling".to_string(),
            release_url,
            download_url,
            published_at,
            prerelease: true,
            channel: "rolling".to_string(),
            build_sha: BUILD_SHA.to_string(),
        });
    }

    let latest_resp = client
        .get("https://api.github.com/repos/azwhikaru/carbon/releases/latest")
        .header("Accept", "application/vnd.github+json")
        .header("User-Agent", &ua)
        .send()
        .await
        .map_err(|e| format!("Network error: {e}"))?;

    let release_json: Option<serde_json::Value> = if latest_resp.status().is_success() {
        latest_resp
            .bytes()
            .await
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok())
    } else if latest_resp.status() == reqwest::StatusCode::NOT_FOUND {
        let list_resp = client
            .get("https://api.github.com/repos/azwhikaru/carbon/releases?per_page=10")
            .header("Accept", "application/vnd.github+json")
            .header("User-Agent", &ua)
            .send()
            .await
            .map_err(|e| format!("Network error: {e}"))?;
        if list_resp.status().is_success() {
            let list: Vec<serde_json::Value> = list_resp
                .bytes()
                .await
                .ok()
                .and_then(|b| serde_json::from_slice(&b).ok())
                .unwrap_or_default();
            list.into_iter().find(|r| {
                let tag = r.get("tag_name").and_then(|v| v.as_str()).unwrap_or("");
                let draft = r.get("draft").and_then(|v| v.as_bool()).unwrap_or(false);
                let pre = r.get("prerelease").and_then(|v| v.as_bool()).unwrap_or(false);
                !draft && !pre && !tag.eq_ignore_ascii_case("rolling") && !tag.is_empty()
            })
        } else {
            return Err(format!("GitHub API HTTP {}", list_resp.status().as_u16()));
        }
    } else {
        return Err(format!("GitHub API HTTP {}", latest_resp.status().as_u16()));
    };

    let Some(rel) = release_json else {
        return Ok(UpdateInfo {
            current_version: CURRENT.to_string(),
            latest_version: CURRENT.to_string(),
            has_update: false,
            tag_name: format!("v{CURRENT}"),
            release_url: RELEASES_PAGE.to_string(),
            download_url: None,
            published_at: None,
            prerelease: false,
            channel: "stable".to_string(),
            build_sha: BUILD_SHA.to_string(),
        });
    };

    let tag_name = rel
        .get("tag_name")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let latest_version = tag_name.trim_start_matches(['v', 'V']).to_string();
    let release_url = rel
        .get("html_url")
        .and_then(|v| v.as_str())
        .unwrap_or(RELEASES_PAGE)
        .to_string();
    let published_at = rel
        .get("published_at")
        .and_then(|v| v.as_str())
        .map(String::from);
    let prerelease = rel
        .get("prerelease")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let download_url =
        pick_platform_asset_url(rel.get("assets").and_then(|v| v.as_array()).map(Vec::as_slice));
    let has_update = is_newer_version(CURRENT, &latest_version);

    Ok(UpdateInfo {
        current_version: CURRENT.to_string(),
        latest_version,
        has_update,
        tag_name,
        release_url,
        download_url,
        published_at,
        prerelease,
        channel: "stable".to_string(),
        build_sha: BUILD_SHA.to_string(),
    })
}

#[tauri::command]
pub async fn open_external_url(app: AppHandle, url: String) -> Result<(), String> {
    let trimmed = url.trim();
    if !(trimmed.starts_with("http://") || trimmed.starts_with("https://")) {
        return Err("Unsupported URL scheme".to_string());
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("cmd.exe")
            .creation_flags(0x0800_0000)
            .raw_arg(format!("/C start \"\" \"{trimmed}\""))
            .spawn()
            .map_err(|e| e.to_string())?;
        let _ = app;
        return Ok(());
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(trimmed)
            .spawn()
            .map_err(|e| e.to_string())?;
        let _ = app;
        return Ok(());
    }

    #[cfg(target_os = "linux")]
    {
        app.opener()
            .open_url(trimmed, None::<&str>)
            .map_err(|e| e.to_string())
    }
}

#[tauri::command]
pub async fn start_drag_task_file(
    window: tauri::WebviewWindow,
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<(), String> {
    let task = state
        .engine
        .get_task(&id)
        .await
        .ok_or_else(|| "Task not found".to_string())?;
    let path = std::path::PathBuf::from(&task.file_path);
    if !path.exists() {
        return Err("File not found".to_string());
    }

    let win_clone = window.clone();
    let app_clone = app.clone();
    let task_id = task.id.clone();
    let engine = state.engine.clone();

    window
        .run_on_main_thread(move || {
            let item = drag::DragItem::Files(vec![path]);
            let icon = drag::Image::Raw(include_bytes!("../icons/32x32.png").to_vec());
            let opts = drag::Options {
                mode: drag::DragMode::Move,
                skip_animatation_on_cancel_or_failure: false,
            };
            let on_done = move |res: drag::DragResult, _pos: drag::CursorPosition| {
                if matches!(res, drag::DragResult::Dropped) {
                    let app_bg = app_clone.clone();
                    let eng_bg = engine.clone();
                    let tid = task_id.clone();
                    tauri::async_runtime::spawn(async move {
                        if let Some(updated) = eng_bg.get_task(&tid).await {
                            let _ = app_bg.emit("download:updated", updated);
                        }
                        let _ = app_bg.emit("download:changed", ());
                    });
                }
            };
            #[cfg(target_os = "linux")]
            if let Ok(gtk_win) = win_clone.gtk_window() {
                let _ = drag::start_drag(&gtk_win, item, icon, on_done, opts);
            }
            #[cfg(not(target_os = "linux"))]
            {
                let _ = drag::start_drag(&win_clone, item, icon, on_done, opts);
            }
        })
        .map_err(|e| e.to_string())
}

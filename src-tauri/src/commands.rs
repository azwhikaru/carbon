use crate::bridge::BridgeState;
use crate::engine::DownloadEngine;
use crate::models::{
    AddTaskRequest, AppSettings, BridgeConfirmPayload, DownloadTask, GlobalStats, ProbeResult,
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
    })
}

#[tauri::command]
pub fn window_hide_to_tray(app: AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.hide();
    }
}

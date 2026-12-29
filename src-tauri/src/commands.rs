use crate::bridge::BridgeState;
use crate::engine::DownloadEngine;
use crate::models::{AddTaskRequest, AppSettings, BridgeConfirmPayload, DownloadTask, ProbeResult};
use crate::spawn_capture_window;
use serde::Serialize;
use std::collections::HashMap;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_autostart::ManagerExt as AutostartExt;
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
pub fn open_task_window(app: AppHandle, task_id: String) -> Result<(), String> {
    spawn_capture_window(&app, "task", &task_id);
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
pub async fn delete_download(
    state: State<'_, AppState>,
    id: String,
    delete_file: bool,
) -> Result<(), String> {
    state.engine.delete_task(&id, delete_file).await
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
    app.opener()
        .open_path(&task.file_path, None::<&str>)
        .map_err(|e| e.to_string())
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
    app.opener()
        .reveal_item_in_dir(&task.file_path)
        .map_err(|e| e.to_string())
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

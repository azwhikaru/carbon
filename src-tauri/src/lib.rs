pub mod bridge;
pub mod commands;
pub mod engine;
pub mod models;
pub mod storage;

use crate::bridge::{spawn_bridge, BridgeState, DesktopBridgeHooks};
use crate::commands::AppState;
use crate::engine::{DownloadEngine, EventSink};
use crate::models::{AppSettings, DownloadTask, ProgressTick};
use crate::storage::{default_data_dir, Storage};
use std::path::PathBuf;
use std::sync::Arc;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::window::Color;
use tauri::{AppHandle, Emitter, Manager, Theme, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_autostart::MacosLauncher;

const TRAY_ID: &str = "carbon-tray";
const STATS_WINDOW_LABEL: &str = "capture-stats";

struct TauriEventSink {
    app: AppHandle,
}

impl EventSink for TauriEventSink {
    fn on_progress(&self, ticks: Vec<ProgressTick>) {
        let _ = self.app.emit("download:progress", ticks);
    }

    fn on_task_updated(&self, task: DownloadTask) {
        let _ = self.app.emit("download:updated", task);
    }

    fn on_tasks_changed(&self) {
        let _ = self.app.emit("download:changed", ());
    }

    fn on_summary(&self, active_count: usize, total_speed: u64) {
        if let Some(tray) = self.app.tray_by_id(TRAY_ID) {
            let tip = if active_count > 0 {
                format!("Carbon — {}", format_speed_short(total_speed))
            } else {
                "Carbon".to_string()
            };
            let _ = tray.set_tooltip(Some(tip));
        }
    }
}

struct TauriBridgeHooks {
    app: AppHandle,
    engine: DownloadEngine,
}

impl DesktopBridgeHooks for TauriBridgeHooks {
    fn show_window(&self) {
        show_main_window(&self.app);
    }

    fn open_download_window(&self, task_id: String) {
        let app = self.app.clone();
        let engine = self.engine.clone();
        tauri::async_runtime::spawn(async move {
            let task = engine.get_task(&task_id).await;
            let settings = engine.get_settings().await;
            spawn_capture_window(&app, "task", &task_id, task, settings);
        });
    }

    fn open_confirm_window(&self, confirm_id: String) {
        let app = self.app.clone();
        let engine = self.engine.clone();
        tauri::async_runtime::spawn(async move {
            let task = engine.get_task(&confirm_id).await;
            let settings = engine.get_settings().await;
            spawn_capture_window(&app, "confirm", &confirm_id, task, settings);
        });
    }
}

fn resolve_window_theme(app: &AppHandle, settings: &AppSettings) -> (&'static str, Color) {
    let is_dark = match settings.theme.as_str() {
        "dark" => true,
        "light" => false,
        _ => app
            .get_webview_window("main")
            .and_then(|w| w.theme().ok())
            .map(|t| matches!(t, Theme::Dark))
            .unwrap_or(false),
    };
    if is_dark {
        ("dark", Color(20, 20, 22, 255))
    } else {
        ("light", Color(255, 255, 255, 255))
    }
}

fn build_bootstrap_script(
    task: Option<&DownloadTask>,
    settings: &AppSettings,
    resolved_mode: &str,
) -> String {
    let payload = serde_json::json!({
        "task": task,
        "settings": settings,
        "resolvedMode": resolved_mode,
    });
    let json = serde_json::to_string(&payload).unwrap_or_else(|_| "null".to_string());
    format!("window.__CARBON_BOOTSTRAP__ = {json};")
}

pub fn spawn_stats_window(app: &AppHandle, task: DownloadTask, settings: AppSettings) {
    if let Some(existing) = app.get_webview_window(STATS_WINDOW_LABEL) {
        let _ = existing.emit("capture:switch", &task);
        let _ = existing.unminimize();
        let _ = existing.show();
        let _ = existing.set_focus();
        return;
    }

    let (resolved_mode, bg_color) = resolve_window_theme(app, &settings);
    let init_script = build_bootstrap_script(Some(&task), &settings, resolved_mode);
    let url = format!("index.html?view=capture&stats=1&task={}", task.id);
    let app_clone = app.clone();
    std::thread::spawn(move || {
        let builder = WebviewWindowBuilder::new(
            &app_clone,
            STATS_WINDOW_LABEL,
            WebviewUrl::App(PathBuf::from(url)),
        )
        .title("Carbon")
        .inner_size(500.0, 386.0)
        .resizable(false)
        .decorations(false)
        .shadow(true)
        .center()
        .background_color(bg_color)
        .initialization_script(&init_script)
        .visible(true)
        .focused(true)
        .zoom_hotkeys_enabled(false);

        #[cfg(target_os = "windows")]
        let builder = builder.browser_accelerator_keys(false);

        let _ = builder.build();
    });
}

pub fn spawn_capture_window(
    app: &AppHandle,
    kind: &str,
    id: &str,
    task: Option<DownloadTask>,
    settings: AppSettings,
) {
    let short_id: String = id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .take(12)
        .collect();
    let label = format!("capture-{kind}-{short_id}");

    // When transitioning from confirm to live task, close any lingering confirm window for the same ID
    if kind == "task" {
        let confirm_label = format!("capture-confirm-{short_id}");
        if let Some(old) = app.get_webview_window(&confirm_label) {
            let _ = old.close();
        }
    }

    if let Some(existing) = app.get_webview_window(&label) {
        let _ = existing.unminimize();
        let _ = existing.show();
        let _ = existing.set_focus();
        return;
    }

    let (width, height) = if kind == "confirm" {
        (480.0, 290.0)
    } else {
        (500.0, 386.0)
    };

    let (resolved_mode, bg_color) = resolve_window_theme(app, &settings);
    let init_script = build_bootstrap_script(task.as_ref(), &settings, resolved_mode);
    let url = format!("index.html?view=capture&{kind}={id}");
    let app_clone = app.clone();
    std::thread::spawn(move || {
        let builder = WebviewWindowBuilder::new(
            &app_clone,
            &label,
            WebviewUrl::App(PathBuf::from(url)),
        )
        .title("Carbon")
        .inner_size(width, height)
        .resizable(false)
        .decorations(false)
        .shadow(true)
        .center()
        .background_color(bg_color)
        .initialization_script(&init_script)
        .visible(true)
        .focused(true)
        .zoom_hotkeys_enabled(false);

        #[cfg(target_os = "windows")]
        let builder = builder.browser_accelerator_keys(false);

        let _ = builder.build();
    });
}

fn format_speed_short(bps: u64) -> String {
    if bps < 1024 {
        return format!("{bps} B/s");
    }
    let kb = bps as f64 / 1024.0;
    if kb < 1024.0 {
        return format!("{kb:.0} KB/s");
    }
    let mb = kb / 1024.0;
    if mb < 1024.0 {
        return format!("{mb:.1} MB/s");
    }
    format!("{:.2} GB/s", mb / 1024.0)
}

fn show_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

fn toggle_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let visible = win.is_visible().unwrap_or(false);
        let minimized = win.is_minimized().unwrap_or(false);
        if visible && !minimized {
            let _ = win.hide();
        } else {
            show_main_window(app);
        }
    }
}

fn detect_system_is_zh() -> bool {
    #[cfg(target_os = "windows")]
    {
        #[link(name = "kernel32")]
        extern "system" {
            fn GetUserDefaultLocaleName(lp_locale_name: *mut u16, cch_locale_name: i32) -> i32;
        }
        let mut buf = [0u16; 85];
        let len = unsafe { GetUserDefaultLocaleName(buf.as_mut_ptr(), buf.len() as i32) };
        if len > 1 {
            let locale = String::from_utf16_lossy(&buf[..(len as usize - 1)]);
            return locale.to_ascii_lowercase().starts_with("zh");
        }
        false
    }
    #[cfg(target_os = "macos")]
    {
        for key in ["LC_ALL", "LC_MESSAGES", "LANG"] {
            if let Ok(val) = std::env::var(key) {
                let trimmed = val.trim();
                if !trimmed.is_empty() {
                    return trimmed.to_ascii_lowercase().starts_with("zh");
                }
            }
        }
        if let Ok(out) = std::process::Command::new("defaults")
            .args(["read", "-g", "AppleLanguages"])
            .output()
        {
            if out.status.success() {
                let text = String::from_utf8_lossy(&out.stdout);
                if let Some(first) = text
                    .lines()
                    .map(|l| l.trim().trim_matches(|c| c == '"' || c == ',' || c == '(' || c == ')'))
                    .find(|l| !l.is_empty())
                {
                    return first.to_ascii_lowercase().starts_with("zh");
                }
            }
        }
        false
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        for key in ["LC_ALL", "LC_MESSAGES", "LANG"] {
            if let Ok(val) = std::env::var(key) {
                let trimmed = val.trim();
                if !trimmed.is_empty() {
                    return trimmed.to_ascii_lowercase().starts_with("zh");
                }
            }
        }
        false
    }
}

pub fn resolve_tray_is_zh(lang_pref: &str) -> bool {
    match lang_pref {
        "zh" => true,
        "en" => false,
        _ => detect_system_is_zh(),
    }
}

fn build_tray_menu(app: &AppHandle, lang_pref: &str) -> tauri::Result<Menu<tauri::Wry>> {
    let is_zh = resolve_tray_is_zh(lang_pref);
    let (show_lbl, pause_lbl, resume_lbl, quit_lbl) = if is_zh {
        ("显示 Carbon", "全部暂停", "全部继续", "退出")
    } else {
        ("Show Carbon", "Pause All", "Resume All", "Quit")
    };
    let show_item = MenuItem::with_id(app, "show", show_lbl, true, None::<&str>)?;
    let pause_all_item = MenuItem::with_id(app, "pause_all", pause_lbl, true, None::<&str>)?;
    let resume_all_item = MenuItem::with_id(app, "resume_all", resume_lbl, true, None::<&str>)?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, "quit", quit_lbl, true, None::<&str>)?;

    Menu::with_items(
        app,
        &[
            &show_item,
            &sep1,
            &pause_all_item,
            &resume_all_item,
            &sep2,
            &quit_item,
        ],
    )
}

pub fn update_tray_language(app: &AppHandle, lang_pref: &str) {
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        if let Ok(menu) = build_tray_menu(app, lang_pref) {
            let _ = tray.set_menu(Some(menu));
        }
    }
}

fn setup_tray(app: &AppHandle, engine: DownloadEngine, lang_pref: &str) -> tauri::Result<()> {
    let menu = build_tray_menu(app, lang_pref)?;

    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .menu(&menu)
        .tooltip("Carbon")
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, event| {
            let eng = engine.clone();
            match event.id.as_ref() {
                "show" => show_main_window(app),
                "pause_all" => {
                    tauri::async_runtime::spawn(async move {
                        eng.pause_all().await;
                    });
                }
                "resume_all" => {
                    tauri::async_runtime::spawn(async move {
                        eng.resume_all().await;
                    });
                }
                "quit" => {
                    let app_handle = app.clone();
                    tauri::async_runtime::spawn(async move {
                        eng.shutdown_gracefully().await;
                        app_handle.exit(0);
                    });
                }
                _ => {}
            }
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                toggle_main_window(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }

    let _ = builder.build(app)?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main_window(app);
        }))
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec!["--minimized"]),
        ))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let handle = app.handle().clone();
            let storage = Storage::new(default_data_dir());
            let initial_settings = storage.load_settings();
            let sink = Arc::new(TauriEventSink {
                app: handle.clone(),
            });
            let (engine, bridge) = tauri::async_runtime::block_on(async move {
                let engine = DownloadEngine::new(storage, sink);
                let hooks = Arc::new(TauriBridgeHooks {
                    app: handle.clone(),
                    engine: engine.clone(),
                });
                let bridge = BridgeState::new(engine.clone(), hooks);
                spawn_bridge(bridge.clone());
                (engine, bridge)
            });

            let handle = app.handle().clone();

            app.manage(AppState {
                engine: engine.clone(),
                bridge,
            });

            let _ = setup_tray(&handle, engine.clone(), &initial_settings.language);

            #[cfg(target_os = "macos")]
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.set_decorations(true);
                let _ = win.set_title_bar_style(tauri::TitleBarStyle::Overlay);
            }

            let launched_minimized = std::env::args().any(|a| a == "--minimized");
            if !launched_minimized && !initial_settings.start_minimized {
                show_main_window(&handle);
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            // Keep reusable stats window warm so reopening takes <10ms without white flash
            if window.label() == STATS_WINDOW_LABEL {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
                return;
            }
            // Standalone per-task capture windows close normally without hiding the main window
            if window.label() != "main" {
                return;
            }
            if let WindowEvent::CloseRequested { api, .. } = event {
                let app = window.app_handle().clone();
                let close_to_tray = tauri::async_runtime::block_on(async {
                    if let Some(st) = app.try_state::<AppState>() {
                        st.engine.get_settings().await.close_to_tray
                    } else {
                        true
                    }
                });
                if close_to_tray {
                    api.prevent_close();
                    let _ = window.hide();
                } else if let Some(st) = app.try_state::<AppState>() {
                    let eng = st.engine.clone();
                    let app_exit = app.clone();
                    tauri::async_runtime::block_on(async move {
                        eng.shutdown_gracefully().await;
                    });
                    app_exit.exit(0);
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_tasks,
            commands::get_task,
            commands::get_confirm_payload,
            commands::discard_confirm_payload,
            commands::open_task_window,
            commands::probe_url,
            commands::add_download,
            commands::update_and_start_task,
            commands::pause_download,
            commands::resume_download,
            commands::retry_download,
            commands::retry_all_failed,
            commands::compute_task_sha256,
            commands::compute_task_hash,
            commands::reset_category_rules,
            commands::delete_download,
            commands::delete_tasks,
            commands::pause_tasks,
            commands::resume_tasks,
            commands::pause_all,
            commands::resume_all,
            commands::clear_completed,
            commands::get_settings,
            commands::get_global_stats,
            commands::reset_global_stats,
            commands::update_settings,
            commands::open_task_file,
            commands::reveal_task_file,
            commands::get_runtime_status,
            commands::window_hide_to_tray,
            commands::check_for_updates,
            commands::open_external_url,
            commands::start_drag_task_file,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Carbon");
}

#[cfg(test)]
mod tests {
    use super::resolve_tray_is_zh;

    #[test]
    fn tray_language_preference_resolution() {
        assert!(resolve_tray_is_zh("zh"));
        assert!(!resolve_tray_is_zh("en"));
    }
}

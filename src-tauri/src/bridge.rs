use crate::engine::{now_millis, DownloadEngine};
use crate::models::{AddTaskRequest, BridgeConfirmPayload, DownloadTask};
use axum::extract::{Path, Request, State};
use axum::http::{header, HeaderValue, Method, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::atomic::{AtomicI64, Ordering};
use std::sync::{Arc, Mutex};
use tokio::net::TcpListener;
use uuid::Uuid;

pub const BRIDGE_ADDR: &str = "127.0.0.1:17890";
const ALLOWED_HOSTS: &[&str] = &["127.0.0.1:17890", "localhost:17890"];
const CONFIRM_TTL_MS: i64 = 10 * 60 * 1000;

pub trait DesktopBridgeHooks: Send + Sync + 'static {
    fn show_window(&self);
    fn open_download_window(&self, task_id: String);
    fn open_confirm_window(&self, confirm_id: String);
}

#[derive(Default)]
pub struct NoopBridgeHooks;

impl DesktopBridgeHooks for NoopBridgeHooks {
    fn show_window(&self) {}
    fn open_download_window(&self, _task_id: String) {}
    fn open_confirm_window(&self, _confirm_id: String) {}
}

struct PendingConfirm {
    payload: BridgeConfirmPayload,
    created_at: i64,
}

#[derive(Clone)]
pub struct BridgeState {
    pub engine: DownloadEngine,
    pub hooks: Arc<dyn DesktopBridgeHooks>,
    pub last_seen_ms: Arc<AtomicI64>,
    pending_confirms: Arc<Mutex<HashMap<String, PendingConfirm>>>,
}

impl BridgeState {
    pub fn new(engine: DownloadEngine, hooks: Arc<dyn DesktopBridgeHooks>) -> Self {
        Self {
            engine,
            hooks,
            last_seen_ms: Arc::new(AtomicI64::new(0)),
            pending_confirms: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    pub fn is_browser_connected(&self) -> bool {
        let last = self.last_seen_ms.load(Ordering::Relaxed);
        last > 0 && now_millis().saturating_sub(last) < 60_000
    }

    pub fn insert_confirm(&self, payload: BridgeConfirmPayload) -> String {
        let id = Uuid::new_v4().to_string();
        let now = now_millis();
        let mut map = self.pending_confirms.lock().unwrap();
        map.retain(|_, v| now.saturating_sub(v.created_at) < CONFIRM_TTL_MS);
        map.insert(
            id.clone(),
            PendingConfirm {
                payload,
                created_at: now,
            },
        );
        id
    }

    pub fn get_confirm(&self, id: &str) -> Option<BridgeConfirmPayload> {
        let map = self.pending_confirms.lock().unwrap();
        map.get(id).map(|v| v.payload.clone())
    }

    pub fn remove_confirm(&self, id: &str) {
        let mut map = self.pending_confirms.lock().unwrap();
        map.remove(id);
    }
}

fn is_allowed_origin(origin: &str) -> bool {
    let lower = origin.trim().to_ascii_lowercase();
    lower.starts_with("chrome-extension://")
        || lower.starts_with("edge-extension://")
        || lower.starts_with("extension://")
}

async fn security_middleware(
    State(state): State<BridgeState>,
    req: Request,
    next: Next,
) -> Response {
    let headers = req.headers();

    if let Some(host) = headers.get(header::HOST).and_then(|v| v.to_str().ok()) {
        let lower = host.trim().to_ascii_lowercase();
        let allowed = ALLOWED_HOSTS.iter().any(|h| *h == lower)
            || lower.starts_with("127.0.0.1:")
            || lower.starts_with("localhost:");
        if !allowed {
            return StatusCode::FORBIDDEN.into_response();
        }
    }

    let origin_header = headers
        .get(header::ORIGIN)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());

    if let Some(ref origin) = origin_header {
        if !is_allowed_origin(origin) {
            return StatusCode::FORBIDDEN.into_response();
        }
    }

    if req.method() == Method::OPTIONS {
        let mut resp = StatusCode::NO_CONTENT.into_response();
        attach_cors(&mut resp, origin_header.as_deref());
        return resp;
    }

    if req.method() == Method::POST {
        let client_tag = headers
            .get("x-carbon-client")
            .and_then(|v| v.to_str().ok())
            .map(|s| s.trim());
        if client_tag != Some("extension") {
            return StatusCode::FORBIDDEN.into_response();
        }
        state.last_seen_ms.store(now_millis(), Ordering::Relaxed);
    } else if headers
        .get("x-carbon-client")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.trim())
        == Some("extension")
    {
        state.last_seen_ms.store(now_millis(), Ordering::Relaxed);
    }

    let mut resp = next.run(req).await;
    attach_cors(&mut resp, origin_header.as_deref());
    resp
}

fn attach_cors(resp: &mut Response, origin: Option<&str>) {
    if let Some(orig) = origin {
        if is_allowed_origin(orig) {
            if let Ok(val) = HeaderValue::from_str(orig) {
                resp.headers_mut()
                    .insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, val);
                resp.headers_mut().insert(
                    header::ACCESS_CONTROL_ALLOW_METHODS,
                    HeaderValue::from_static("GET, POST, OPTIONS"),
                );
                resp.headers_mut().insert(
                    header::ACCESS_CONTROL_ALLOW_HEADERS,
                    HeaderValue::from_static("Content-Type, X-Carbon-Client"),
                );
            }
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PingResponse {
    ok: bool,
    active_count: usize,
    total_speed: u64,
}

async fn handle_ping(State(state): State<BridgeState>) -> Json<PingResponse> {
    let (active_count, total_speed) = state.engine.summary().await;
    Json(PingResponse {
        ok: true,
        active_count,
        total_speed,
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct TaskSummary {
    id: String,
    filename: String,
    total_size: Option<u64>,
    downloaded: u64,
    speed: u64,
    status: crate::models::TaskStatus,
}

impl From<DownloadTask> for TaskSummary {
    fn from(t: DownloadTask) -> Self {
        Self {
            id: t.id,
            filename: t.filename,
            total_size: t.total_size,
            downloaded: t.downloaded,
            speed: t.speed,
            status: t.status,
        }
    }
}

async fn handle_tasks(State(state): State<BridgeState>) -> Json<Vec<TaskSummary>> {
    let tasks = state.engine.list_tasks().await;
    Json(tasks.into_iter().take(12).map(TaskSummary::from).collect())
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BrowserDownloadPayload {
    url: String,
    filename: Option<String>,
    referrer: Option<String>,
    cookies: Option<String>,
    user_agent: Option<String>,
    origin: Option<String>,
    accept_language: Option<String>,
    headers: Option<HashMap<String, String>>,
    #[allow(dead_code)]
    mime: Option<String>,
    #[allow(dead_code)]
    file_size: Option<u64>,
}

async fn handle_add_download(
    State(state): State<BridgeState>,
    Json(payload): Json<BrowserDownloadPayload>,
) -> Response {
    let trimmed = payload.url.trim();
    if !trimmed.starts_with("http://") && !trimmed.starts_with("https://") {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "ok": false, "error": "Invalid URL" })),
        )
            .into_response();
    }

    let settings = state.engine.get_settings().await;
    let mut headers = HashMap::new();
    if settings.use_browser_headers {
        if let Some(ref extra) = payload.headers {
            for (k, v) in extra {
                if !k.trim().is_empty() && !v.trim().is_empty() {
                    headers.insert(k.trim().to_string(), v.trim().to_string());
                }
            }
        }
        if let Some(ref r) = payload.referrer {
            if !r.trim().is_empty() {
                headers.insert("Referer".to_string(), r.trim().to_string());
            }
        }
        if let Some(ref c) = payload.cookies {
            if !c.trim().is_empty() {
                headers.insert("Cookie".to_string(), c.trim().to_string());
            }
        }
        if let Some(ref ua) = payload.user_agent {
            if !ua.trim().is_empty() {
                headers.insert("User-Agent".to_string(), ua.trim().to_string());
            }
        }
        if let Some(ref orig) = payload.origin {
            if !orig.trim().is_empty() {
                headers.insert("Origin".to_string(), orig.trim().to_string());
            }
        }
        if let Some(ref lang) = payload.accept_language {
            if !lang.trim().is_empty() {
                headers.insert("Accept-Language".to_string(), lang.trim().to_string());
            }
        }
    }

    let auto_start = !settings.confirm_browser_downloads;

    // ALWAYS insert task into the queue immediately so cancelling never loses it
    match state
        .engine
        .add_task(AddTaskRequest {
            url: trimmed.to_string(),
            filename: payload.filename,
            save_dir: None,
            headers: Some(headers),
            auto_start: Some(auto_start),
        })
        .await
    {
        Ok(task) => {
            if auto_start {
                state.hooks.open_download_window(task.id.clone());
            } else {
                state.hooks.open_confirm_window(task.id.clone());
            }
            (
                StatusCode::OK,
                Json(serde_json::json!({ "ok": true, "id": task.id })),
            )
                .into_response()
        }
        Err(err) => (
            StatusCode::BAD_GATEWAY,
            Json(serde_json::json!({ "ok": false, "error": err })),
        )
            .into_response(),
    }
}

async fn handle_pause_task(State(state): State<BridgeState>, Path(id): Path<String>) -> Response {
    match state.engine.pause_task(&id).await {
        Ok(()) => Json(serde_json::json!({ "ok": true })).into_response(),
        Err(_) => StatusCode::NOT_FOUND.into_response(),
    }
}

async fn handle_resume_task(State(state): State<BridgeState>, Path(id): Path<String>) -> Response {
    match state.engine.resume_task(&id).await {
        Ok(()) => Json(serde_json::json!({ "ok": true })).into_response(),
        Err(_) => StatusCode::NOT_FOUND.into_response(),
    }
}

async fn handle_show_window(State(state): State<BridgeState>) -> Response {
    state.hooks.show_window();
    Json(serde_json::json!({ "ok": true })).into_response()
}

pub fn build_router(state: BridgeState) -> Router {
    Router::new()
        .route("/v1/ping", get(handle_ping))
        .route("/v1/tasks", get(handle_tasks))
        .route("/v1/downloads", post(handle_add_download))
        .route("/v1/tasks/{id}/pause", post(handle_pause_task))
        .route("/v1/tasks/{id}/resume", post(handle_resume_task))
        .route("/v1/window/show", post(handle_show_window))
        .layer(middleware::from_fn_with_state(
            state.clone(),
            security_middleware,
        ))
        .with_state(state)
}

pub fn spawn_bridge(state: BridgeState) {
    tokio::spawn(async move {
        let addr: SocketAddr = BRIDGE_ADDR.parse().expect("valid bridge addr");
        let listener = match TcpListener::bind(addr).await {
            Ok(l) => l,
            Err(_) => return,
        };
        let app = build_router(state);
        let _ = axum::serve(listener, app).await;
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine::NoopEventSink;
    use crate::storage::Storage;
    use tempfile::TempDir;

    async fn spawn_test_bridge() -> (String, BridgeState, tokio::task::JoinHandle<()>) {
        let tmp = TempDir::new().unwrap();
        let storage = Storage::new(tmp.path().join("data"));
        let engine = DownloadEngine::new(storage, Arc::new(NoopEventSink));
        let state = BridgeState::new(engine, Arc::new(NoopBridgeHooks));
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let app = build_router(state.clone());
        let handle = tokio::spawn(async move {
            let _keep = tmp;
            let _ = axum::serve(listener, app).await;
        });
        (format!("http://{addr}"), state, handle)
    }

    #[tokio::test]
    async fn blocks_web_origin_and_missing_client_header() {
        let (base, state, handle) = spawn_test_bridge().await;
        let client = reqwest::Client::new();

        let r1 = client
            .get(format!("{base}/v1/ping"))
            .header("Origin", "https://evil.example.com")
            .send()
            .await
            .unwrap();
        assert_eq!(r1.status(), StatusCode::FORBIDDEN);

        let r2 = client
            .post(format!("{base}/v1/window/show"))
            .send()
            .await
            .unwrap();
        assert_eq!(r2.status(), StatusCode::FORBIDDEN);

        let r3 = client
            .post(format!("{base}/v1/window/show"))
            .header("Origin", "chrome-extension://abcdefghijklmnop")
            .header("X-Carbon-Client", "extension")
            .send()
            .await
            .unwrap();
        assert_eq!(r3.status(), StatusCode::OK);
        assert!(state.is_browser_connected());

        handle.abort();
    }
}

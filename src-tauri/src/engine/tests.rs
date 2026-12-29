use super::*;
use crate::engine::probe::{parse_content_disposition, sanitize_filename};
use axum::body::Body;
use axum::extract::Query;
use axum::http::{header, HeaderMap, Method, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::any;
use axum::Router;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::sync::Arc;
use tempfile::TempDir;
use tokio::net::TcpListener;

fn make_payload(len: usize) -> Vec<u8> {
    let mut out = vec![0u8; len];
    let mut x: u32 = 0x1234_5678;
    for b in &mut out {
        x = x.wrapping_mul(1664525).wrapping_add(1013904223);
        *b = (x >> 24) as u8;
    }
    out
}

fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    format!("{:x}", hasher.finalize())
}

fn parse_range(range_hdr: &str, total: usize) -> Option<(usize, usize)> {
    let s = range_hdr.strip_prefix("bytes=")?;
    let (a, b) = s.split_once('-')?;
    let start: usize = a.parse().ok()?;
    let end: usize = if b.is_empty() {
        total.saturating_sub(1)
    } else {
        b.parse().ok()?
    };
    if start >= total || end < start {
        return None;
    }
    Some((start, end.min(total - 1)))
}

async fn spawn_test_server(payload: Arc<Vec<u8>>) -> (String, tokio::task::JoinHandle<()>) {
    let p1 = payload.clone();
    let p2 = payload.clone();
    let p3 = payload.clone();
    let p4 = payload.clone();

    let app = Router::new()
        .route(
            "/file.bin",
            any(move |method: Method, headers: HeaderMap| {
                let data = p1.clone();
                async move {
                    let total = data.len();
                    if method == Method::HEAD {
                        return Response::builder()
                            .status(StatusCode::OK)
                            .header(header::CONTENT_LENGTH, total.to_string())
                            .header(header::ACCEPT_RANGES, "bytes")
                            .header(header::ETAG, "\"test-v1\"")
                            .header(
                                header::CONTENT_DISPOSITION,
                                "attachment; filename=\"bundle.bin\"",
                            )
                            .body(Body::empty())
                            .unwrap();
                    }
                    serve_ranged(&data, &headers, None)
                }
            }),
        )
        .route(
            "/no-head.bin",
            any(move |method: Method, headers: HeaderMap| {
                let data = p2.clone();
                async move {
                    if method == Method::HEAD {
                        return StatusCode::METHOD_NOT_ALLOWED.into_response();
                    }
                    serve_ranged(&data, &headers, None)
                }
            }),
        )
        .route(
            "/stream.bin",
            any(move |method: Method| {
                let data = p3.clone();
                async move {
                    if method == Method::HEAD {
                        return StatusCode::OK.into_response();
                    }
                    // No Content-Length, ignores Range
                    let chunks: Vec<Result<Vec<u8>, std::io::Error>> = data
                        .chunks(64 * 1024)
                        .map(|c| Ok(c.to_vec()))
                        .collect();
                    let stream = futures_util::stream::iter(chunks);
                    Response::builder()
                        .status(StatusCode::OK)
                        .header(header::CONTENT_TYPE, "application/octet-stream")
                        .body(Body::from_stream(stream))
                        .unwrap()
                }
            }),
        )
        .route(
            "/slow.bin",
            any(move |method: Method, headers: HeaderMap, Query(q): Query<HashMap<String, String>>| {
                let data = p4.clone();
                async move {
                    let delay_ms: u64 = q
                        .get("delay")
                        .and_then(|s| s.parse().ok())
                        .unwrap_or(20);
                    let total = data.len();
                    if method == Method::HEAD {
                        return Response::builder()
                            .status(StatusCode::OK)
                            .header(header::CONTENT_LENGTH, total.to_string())
                            .header(header::ACCEPT_RANGES, "bytes")
                            .body(Body::empty())
                            .unwrap();
                    }
                    serve_ranged(&data, &headers, Some(delay_ms))
                }
            }),
        );

    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let handle = tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });
    (format!("http://{addr}"), handle)
}

fn serve_ranged(data: &[u8], headers: &HeaderMap, delay_ms: Option<u64>) -> Response {
    let total = data.len();
    let (start, end, status) = if let Some(hv) = headers.get(header::RANGE).and_then(|v| v.to_str().ok()) {
        match parse_range(hv, total) {
            Some((s, e)) => (s, e, StatusCode::PARTIAL_CONTENT),
            None => return StatusCode::RANGE_NOT_SATISFIABLE.into_response(),
        }
    } else {
        (0, total - 1, StatusCode::OK)
    };

    let slice = data[start..=end].to_vec();
    let content_len = slice.len();
    let mut builder = Response::builder()
        .status(status)
        .header(header::CONTENT_LENGTH, content_len.to_string())
        .header(header::ACCEPT_RANGES, "bytes");

    if status == StatusCode::PARTIAL_CONTENT {
        builder = builder.header(
            header::CONTENT_RANGE,
            format!("bytes {start}-{end}/{total}"),
        );
    }

    if let Some(ms) = delay_ms {
        let chunks: Vec<Vec<u8>> = slice.chunks(32 * 1024).map(|c| c.to_vec()).collect();
        let stream = futures_util::stream::unfold(chunks.into_iter(), move |mut iter| async move {
            let chunk = iter.next()?;
            tokio::time::sleep(Duration::from_millis(ms)).await;
            Some((Ok::<Vec<u8>, std::io::Error>(chunk), iter))
        });
        builder.body(Body::from_stream(stream)).unwrap()
    } else {
        builder.body(Body::from(slice)).unwrap()
    }
}

async fn wait_for_status(engine: &DownloadEngine, id: &str, expected: TaskStatus) -> DownloadTask {
    for _ in 0..200 {
        if let Some(t) = engine.get_task(id).await {
            if t.status == expected {
                return t;
            }
            if t.status == TaskStatus::Error && expected != TaskStatus::Error {
                panic!("task failed unexpectedly: {:?}", t.error);
            }
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    panic!("timed out waiting for status {expected:?}");
}

#[test]
fn filename_sanitization_and_content_disposition() {
    assert_eq!(
        parse_content_disposition("attachment; filename*=UTF-8''%E6%B5%8B%E8%AF%95%20file.zip"),
        Some("测试 file.zip".to_string())
    );
    assert_eq!(
        parse_content_disposition("attachment; filename=\"hello.tar.gz\""),
        Some("hello.tar.gz".to_string())
    );
    assert_eq!(sanitize_filename("../../evil/..\\name:1?.bin"), "name_1_.bin");
    assert_eq!(sanitize_filename("CON.txt"), "_CON.txt");
    assert_eq!(sanitize_filename("..."), "download");
}

#[tokio::test]
async fn multi_segment_download_matches_sha256() {
    let payload = Arc::new(make_payload(3 * 1024 * 1024));
    let expected_hash = sha256_hex(&payload);
    let (base_url, server) = spawn_test_server(payload).await;

    let tmp = TempDir::new().unwrap();
    let storage = Storage::new(tmp.path().join("data"));
    let engine = DownloadEngine::new(storage, Arc::new(NoopEventSink));
    let mut settings = engine.get_settings().await;
    settings.download_dir = tmp.path().join("dl").to_string_lossy().to_string();
    settings.segments = 8;
    engine.update_settings(settings).await.unwrap();

    let task = engine
        .add_task(AddTaskRequest {
            url: format!("{base_url}/file.bin"),
            filename: None,
            save_dir: None,
            headers: None,
            auto_start: Some(true),
        })
        .await
        .unwrap();

    let done = wait_for_status(&engine, &task.id, TaskStatus::Completed).await;
    assert_eq!(done.filename, "bundle.bin");
    let bytes = std::fs::read(&done.file_path).unwrap();
    assert_eq!(bytes.len(), 3 * 1024 * 1024);
    assert_eq!(sha256_hex(&bytes), expected_hash);

    engine.shutdown_gracefully().await;
    server.abort();
}

#[tokio::test]
async fn no_head_range_fallback_matches_sha256() {
    let payload = Arc::new(make_payload(2 * 1024 * 1024));
    let expected_hash = sha256_hex(&payload);
    let (base_url, server) = spawn_test_server(payload).await;

    let tmp = TempDir::new().unwrap();
    let storage = Storage::new(tmp.path().join("data"));
    let engine = DownloadEngine::new(storage, Arc::new(NoopEventSink));
    let mut settings = engine.get_settings().await;
    settings.download_dir = tmp.path().join("dl").to_string_lossy().to_string();
    engine.update_settings(settings).await.unwrap();

    let task = engine
        .add_task(AddTaskRequest {
            url: format!("{base_url}/no-head.bin"),
            filename: None,
            save_dir: None,
            headers: None,
            auto_start: Some(true),
        })
        .await
        .unwrap();

    let done = wait_for_status(&engine, &task.id, TaskStatus::Completed).await;
    assert!(done.supports_range);
    let bytes = std::fs::read(&done.file_path).unwrap();
    assert_eq!(sha256_hex(&bytes), expected_hash);

    engine.shutdown_gracefully().await;
    server.abort();
}

#[tokio::test]
async fn streaming_fallback_without_range_or_length() {
    let payload = Arc::new(make_payload(512 * 1024 + 12345));
    let expected_hash = sha256_hex(&payload);
    let (base_url, server) = spawn_test_server(payload).await;

    let tmp = TempDir::new().unwrap();
    let storage = Storage::new(tmp.path().join("data"));
    let engine = DownloadEngine::new(storage, Arc::new(NoopEventSink));
    let mut settings = engine.get_settings().await;
    settings.download_dir = tmp.path().join("dl").to_string_lossy().to_string();
    engine.update_settings(settings).await.unwrap();

    let task = engine
        .add_task(AddTaskRequest {
            url: format!("{base_url}/stream.bin"),
            filename: Some("stream-out.bin".to_string()),
            save_dir: None,
            headers: None,
            auto_start: Some(true),
        })
        .await
        .unwrap();

    let done = wait_for_status(&engine, &task.id, TaskStatus::Completed).await;
    assert!(!done.supports_range);
    let bytes = std::fs::read(&done.file_path).unwrap();
    assert_eq!(sha256_hex(&bytes), expected_hash);

    engine.shutdown_gracefully().await;
    server.abort();
}

#[tokio::test]
async fn pause_and_resume_preserves_integrity() {
    let payload = Arc::new(make_payload(2 * 1024 * 1024));
    let expected_hash = sha256_hex(&payload);
    let (base_url, server) = spawn_test_server(payload).await;

    let tmp = TempDir::new().unwrap();
    let storage = Storage::new(tmp.path().join("data"));
    let engine = DownloadEngine::new(storage, Arc::new(NoopEventSink));
    let mut settings = engine.get_settings().await;
    settings.download_dir = tmp.path().join("dl").to_string_lossy().to_string();
    settings.segments = 4;
    engine.update_settings(settings).await.unwrap();

    let task = engine
        .add_task(AddTaskRequest {
            url: format!("{base_url}/slow.bin?delay=25"),
            filename: None,
            save_dir: None,
            headers: None,
            auto_start: Some(true),
        })
        .await
        .unwrap();

    tokio::time::sleep(Duration::from_millis(220)).await;
    engine.pause_task(&task.id).await.unwrap();
    let paused = wait_for_status(&engine, &task.id, TaskStatus::Paused).await;
    assert!(!paused.segments.is_empty());

    // Wait briefly to confirm workers exited cleanly before resuming
    tokio::time::sleep(Duration::from_millis(120)).await;
    engine.resume_task(&task.id).await.unwrap();

    let done = wait_for_status(&engine, &task.id, TaskStatus::Completed).await;
    let bytes = std::fs::read(&done.file_path).unwrap();
    assert_eq!(sha256_hex(&bytes), expected_hash);

    engine.shutdown_gracefully().await;
    server.abort();
}

#[tokio::test]
async fn speed_limiter_throttles_throughput() {
    let limiter = SpeedLimiter::new(200 * 1024); // 200 KB/s
    let cancel = CancellationToken::new();
    let start = Instant::now();
    // Consume 150 KB after filling initial burst (50 KB burst = 0.25s * 200KB/s)
    limiter.consume(50 * 1024, &cancel).await;
    limiter.consume(100 * 1024, &cancel).await;
    let elapsed = start.elapsed();
    assert!(elapsed >= Duration::from_millis(350), "elapsed was {elapsed:?}");
}

#[test]
fn category_subfolder_routing() {
    let base = Path::new("C:\\Downloads");
    let mut settings = AppSettings {
        organize_by_category: true,
        category_rules: vec![
            CategoryRule {
                id: "archives".to_string(),
                folder: "压缩包".to_string(),
                extensions: vec!["zip".to_string(), ".7z".to_string()],
            },
            CategoryRule {
                id: "unsafe".to_string(),
                folder: "../Movies:HD".to_string(),
                extensions: vec!["mp4".to_string()],
            },
        ],
        ..Default::default()
    };
    assert_eq!(
        resolve_category_dir(base, "release.ZIP", &settings),
        base.join("压缩包")
    );
    assert_eq!(
        resolve_category_dir(base, "archive.7z", &settings),
        base.join("压缩包")
    );
    // Traversal and illegal characters are stripped from custom folder names
    let safe_video = resolve_category_dir(base, "clip.mp4", &settings);
    assert_eq!(safe_video, base.join("_Movies_HD"));
    // Unmatched extension stays in base dir
    assert_eq!(resolve_category_dir(base, "data.bin", &settings), base);
    // Disabled toggle keeps everything in base dir
    settings.organize_by_category = false;
    assert_eq!(resolve_category_dir(base, "release.zip", &settings), base);
}

#[test]
fn proxy_client_builder_validation() {
    let sys = AppSettings {
        proxy_mode: "system".to_string(),
        ..Default::default()
    };
    assert!(build_http_client(&sys).is_ok());

    let none = AppSettings {
        proxy_mode: "none".to_string(),
        ..Default::default()
    };
    assert!(build_http_client(&none).is_ok());

    let http_proxy = AppSettings {
        proxy_mode: "custom".to_string(),
        proxy_url: "127.0.0.1:7890".to_string(),
        ..Default::default()
    };
    assert!(build_http_client(&http_proxy).is_ok());

    let socks_proxy = AppSettings {
        proxy_mode: "custom".to_string(),
        proxy_url: "socks5://127.0.0.1:1080".to_string(),
        proxy_username: "user".to_string(),
        proxy_password: "secret".to_string(),
        ..Default::default()
    };
    assert!(build_http_client(&socks_proxy).is_ok());

    let empty_custom = AppSettings {
        proxy_mode: "custom".to_string(),
        proxy_url: "   ".to_string(),
        ..Default::default()
    };
    assert!(build_http_client(&empty_custom).is_err());
}

#[tokio::test]
async fn custom_segment_count_clamping() {
    let tmp = TempDir::new().unwrap();
    let storage = Storage::new(tmp.path().join("data"));
    let engine = DownloadEngine::new(storage, Arc::new(NoopEventSink));
    let mut s = engine.get_settings().await;
    s.segments = 24;
    let saved = engine.update_settings(s).await.unwrap();
    assert_eq!(saved.segments, 24);

    let mut over = saved;
    over.segments = 200;
    let clamped = engine.update_settings(over).await.unwrap();
    assert_eq!(clamped.segments, 64);
    engine.shutdown_gracefully().await;
}

#[tokio::test]
async fn immediate_queue_and_cancel_preserves_task() {
    let tmp = TempDir::new().unwrap();
    let storage = Storage::new(tmp.path().join("data"));
    let engine = DownloadEngine::new(storage, Arc::new(NoopEventSink));
    let mut settings = engine.get_settings().await;
    settings.download_dir = tmp.path().join("dl").to_string_lossy().to_string();
    engine.update_settings(settings).await.unwrap();

    let task = engine
        .add_task(AddTaskRequest {
            url: "https://example.invalid/large-file.iso".to_string(),
            filename: Some("large-file.iso".to_string()),
            save_dir: None,
            headers: None,
            auto_start: Some(false),
        })
        .await
        .unwrap();

    assert_eq!(task.status, TaskStatus::Paused);
    let all = engine.list_tasks().await;
    assert_eq!(all.len(), 1);
    assert_eq!(all[0].id, task.id);

    engine.shutdown_gracefully().await;
}

#[tokio::test]
async fn hls_master_and_media_download_matches_sha256() {
    let seg_count = 6usize;
    let segments: Arc<Vec<Vec<u8>>> = Arc::new(
        (0..seg_count)
            .map(|i| {
                let mut d = make_payload(16 * 1024);
                d[0] = i as u8;
                d
            })
            .collect(),
    );
    let mut expected = Vec::new();
    for s in segments.iter() {
        expected.extend_from_slice(s);
    }
    let expected_hash = sha256_hex(&expected);

    let segs_route = segments.clone();
    let app = Router::new()
        .route(
            "/master.m3u8",
            any(|| async {
                Response::builder()
                    .status(StatusCode::OK)
                    .header(header::CONTENT_TYPE, "application/vnd.apple.mpegurl")
                    .body(Body::from(
                        "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=800000\nlow.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=2400000\nplaylist.m3u8\n",
                    ))
                    .unwrap()
            }),
        )
        .route(
            "/playlist.m3u8",
            any(move || async move {
                let mut body = String::from("#EXTM3U\n#EXT-X-TARGETDURATION:4\n");
                for i in 0..seg_count {
                    body.push_str(&format!("#EXTINF:4.0,\nseg/{i}.ts\n"));
                }
                body.push_str("#EXT-X-ENDLIST\n");
                Response::builder()
                    .status(StatusCode::OK)
                    .header(header::CONTENT_TYPE, "application/vnd.apple.mpegurl")
                    .body(Body::from(body))
                    .unwrap()
            }),
        )
        .route(
            "/seg/{name}",
            any(move |axum::extract::Path(name): axum::extract::Path<String>| {
                let data = segs_route.clone();
                async move {
                    let idx: usize = name.trim_end_matches(".ts").parse().unwrap();
                    Response::builder()
                        .status(StatusCode::OK)
                        .header(header::CONTENT_TYPE, "video/mp2t")
                        .body(Body::from(data[idx].clone()))
                        .unwrap()
                }
            }),
        );

    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let server = tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });

    let tmp = TempDir::new().unwrap();
    let storage = Storage::new(tmp.path().join("data"));
    let engine = DownloadEngine::new(storage, Arc::new(NoopEventSink));
    let mut settings = engine.get_settings().await;
    settings.download_dir = tmp.path().join("dl").to_string_lossy().to_string();
    engine.update_settings(settings).await.unwrap();

    let task = engine
        .add_task(AddTaskRequest {
            url: format!("http://{addr}/master.m3u8"),
            filename: Some("clip.ts".to_string()),
            save_dir: None,
            headers: None,
            auto_start: Some(true),
        })
        .await
        .unwrap();

    let done = wait_for_status(&engine, &task.id, TaskStatus::Completed).await;
    let bytes = std::fs::read(&done.file_path).unwrap();
    assert_eq!(bytes.len(), expected.len());
    assert_eq!(sha256_hex(&bytes), expected_hash);

    engine.shutdown_gracefully().await;
    server.abort();
}

#[tokio::test]
async fn hls_aes128_encrypted_download_matches_sha256() {
    use aes::cipher::{block_padding::Pkcs7, BlockEncryptMut, KeyIvInit};
    type Aes128CbcEnc = cbc::Encryptor<aes::Aes128>;

    let key: [u8; 16] = [
        0x10, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77, 0x88, 0x99, 0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff,
        0x01,
    ];
    let media_seq = 5u64;
    let seg_count = 4usize;

    let mut plain_all = Vec::new();
    let mut encrypted_segs = Vec::with_capacity(seg_count);
    for i in 0..seg_count {
        let mut plain = make_payload(12 * 1024 + 37);
        plain[0] = (i + 1) as u8;
        plain_all.extend_from_slice(&plain);

        let iv: [u8; 16] = ((media_seq + i as u64) as u128).to_be_bytes();
        let enc = Aes128CbcEnc::new(&key.into(), &iv.into()).encrypt_padded_vec_mut::<Pkcs7>(&plain);
        encrypted_segs.push(enc);
    }
    let expected_hash = sha256_hex(&plain_all);
    let enc_arc = Arc::new(encrypted_segs);

    let app = Router::new()
        .route(
            "/enc.m3u8",
            any(move || async move {
                let mut body = format!(
                    "#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXT-X-MEDIA-SEQUENCE:{media_seq}\n#EXT-X-KEY:METHOD=AES-128,URI=\"key.bin\"\n"
                );
                for i in 0..seg_count {
                    body.push_str(&format!("#EXTINF:4.0,\ns/{i}.ts\n"));
                }
                body.push_str("#EXT-X-ENDLIST\n");
                Response::builder()
                    .status(StatusCode::OK)
                    .header(header::CONTENT_TYPE, "application/vnd.apple.mpegurl")
                    .body(Body::from(body))
                    .unwrap()
            }),
        )
        .route(
            "/key.bin",
            any(move || async move {
                Response::builder()
                    .status(StatusCode::OK)
                    .header(header::CONTENT_TYPE, "application/octet-stream")
                    .body(Body::from(key.to_vec()))
                    .unwrap()
            }),
        )
        .route(
            "/s/{name}",
            any(move |axum::extract::Path(name): axum::extract::Path<String>| {
                let data = enc_arc.clone();
                async move {
                    let idx: usize = name.trim_end_matches(".ts").parse().unwrap();
                    Response::builder()
                        .status(StatusCode::OK)
                        .header(header::CONTENT_TYPE, "video/mp2t")
                        .body(Body::from(data[idx].clone()))
                        .unwrap()
                }
            }),
        );

    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let server = tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });

    let tmp = TempDir::new().unwrap();
    let storage = Storage::new(tmp.path().join("data"));
    let engine = DownloadEngine::new(storage, Arc::new(NoopEventSink));
    let mut settings = engine.get_settings().await;
    settings.download_dir = tmp.path().join("dl").to_string_lossy().to_string();
    engine.update_settings(settings).await.unwrap();

    let task = engine
        .add_task(AddTaskRequest {
            url: format!("http://{addr}/enc.m3u8"),
            filename: Some("secret.ts".to_string()),
            save_dir: None,
            headers: None,
            auto_start: Some(true),
        })
        .await
        .unwrap();

    let done = wait_for_status(&engine, &task.id, TaskStatus::Completed).await;
    let bytes = std::fs::read(&done.file_path).unwrap();
    assert_eq!(bytes.len(), plain_all.len());
    assert_eq!(sha256_hex(&bytes), expected_hash);

    engine.shutdown_gracefully().await;
    server.abort();
}

#[tokio::test]
async fn streaming_sha256_matches_expected() {
    let tmp = TempDir::new().unwrap();
    let path = tmp.path().join("payload.bin");
    let data = make_payload(1024 * 1024 + 99);
    let expected = sha256_hex(&data);
    std::fs::write(&path, &data).unwrap();
    let got = compute_file_sha256(path).await.unwrap();
    assert_eq!(got, expected);
}

#[tokio::test]
async fn capture_pause_resume_records_stats_and_batch_delete() {
    let payload = Arc::new(make_payload(2 * 1024 * 1024));
    let expected_hash = sha256_hex(&payload);
    let (base_url, server) = spawn_test_server(payload).await;

    let tmp = TempDir::new().unwrap();
    let storage = Storage::new(tmp.path().join("data"));
    let engine = DownloadEngine::new(storage, Arc::new(NoopEventSink));
    let mut settings = engine.get_settings().await;
    settings.download_dir = tmp.path().join("dl").to_string_lossy().to_string();
    settings.segments = 4;
    engine.update_settings(settings).await.unwrap();

    // Simulate browser-captured download -> immediate pause -> immediate resume -> complete
    let task = engine
        .add_task(AddTaskRequest {
            url: format!("{base_url}/slow.bin?delay=15"),
            filename: Some("video.mp4".to_string()),
            save_dir: None,
            headers: None,
            auto_start: Some(true),
        })
        .await
        .unwrap();

    tokio::time::sleep(Duration::from_millis(80)).await;
    engine.pause_task(&task.id).await.unwrap();
    let paused = engine.get_task(&task.id).await.unwrap();
    assert_eq!(paused.status, TaskStatus::Paused);

    engine.resume_task(&task.id).await.unwrap();
    let done = wait_for_status(&engine, &task.id, TaskStatus::Completed).await;
    assert_eq!(sha256_hex(&std::fs::read(&done.file_path).unwrap()), expected_hash);
    assert!(done.stats.duration_ms > 0);
    assert!(done.stats.avg_net_bps > 0);
    assert!(!done.stats.samples.is_empty());

    // Add a second active slow task + third paused task, then batch delete all 3
    let active_task = engine
        .add_task(AddTaskRequest {
            url: format!("{base_url}/slow.bin?delay=80"),
            filename: Some("active.bin".to_string()),
            save_dir: None,
            headers: None,
            auto_start: Some(true),
        })
        .await
        .unwrap();
    let paused_task = engine
        .add_task(AddTaskRequest {
            url: "https://example.invalid/never.zip".to_string(),
            filename: Some("never.zip".to_string()),
            save_dir: None,
            headers: None,
            auto_start: Some(false),
        })
        .await
        .unwrap();

    tokio::time::sleep(Duration::from_millis(50)).await;
    let removed = engine
        .delete_tasks(
            &[done.id.clone(), active_task.id.clone(), paused_task.id.clone()],
            false,
        )
        .await
        .unwrap();
    assert_eq!(removed, 3);
    assert!(engine.list_tasks().await.is_empty());
    // File on disk is preserved when delete_file=false
    assert!(std::path::Path::new(&done.file_path).exists());

    engine.shutdown_gracefully().await;
    server.abort();
}

#[test]
fn multi_algorithm_hashing_matches_rfc_vectors() {
    use crate::engine::hash::hash_bytes;

    assert_eq!(hash_bytes(b"", "crc32").unwrap(), "00000000");
    assert_eq!(hash_bytes(b"", "md5").unwrap(), "d41d8cd98f00b204e9800998ecf8427e");
    assert_eq!(
        hash_bytes(b"", "sha1").unwrap(),
        "da39a3ee5e6b4b0d3255bfef95601890afd80709"
    );
    assert_eq!(
        hash_bytes(b"", "sha256").unwrap(),
        "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
    );
    assert_eq!(
        hash_bytes(b"", "sha384").unwrap(),
        "38b060a751ac96384cd9327eb1b1e36a21fdb71114be07434c0cc7bf63f6e1da274edebfe76f65fbd51ad2f14898b95b"
    );
    assert_eq!(
        hash_bytes(b"", "sha512").unwrap(),
        "cf83e1357eefb8bdf1542850d66d8007d620e4050b5715dc83f4a921d36ce9ce47d0d13c5d85f2b0ff8318d2877eec2f63b931bd47417a81a538327af927da3e"
    );

    assert_eq!(hash_bytes(b"abc", "crc32").unwrap(), "352441c2");
    assert_eq!(hash_bytes(b"abc", "md5").unwrap(), "900150983cd24fb0d6963f7d28e17f72");
    assert_eq!(
        hash_bytes(b"abc", "sha1").unwrap(),
        "a9993e364706816aba3e25717850c26c9cd0d89d"
    );
    assert_eq!(
        hash_bytes(b"abc", "sha256").unwrap(),
        "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    );
}

#[test]
fn category_classification_priority_mime_and_signature() {
    use crate::engine::classify::resolve_category_dir_with_context;

    let base = Path::new("C:\\Downloads");
    let png_magic = [0x89u8, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00];
    let mp4_magic = [0x00u8, 0x00, 0x00, 0x18, b'f', b't', b'y', b'p', b'i', b's', b'o', b'm'];
    let pdf_magic = b"%PDF-1.7\n";
    let zip_magic = b"PK\x03\x04\x14\x00\x00\x00";

    let mut settings = AppSettings {
        organize_by_category: true,
        classify_by_extension: true,
        classify_by_mime: true,
        classify_by_signature: true,
        category_priority: vec![
            "extension".to_string(),
            "mime".to_string(),
            "signature".to_string(),
        ],
        ..Default::default()
    };

    assert_eq!(
        resolve_category_dir_with_context(base, "stream.bin", Some("video/mp4; codecs=avc1"), None, &settings),
        base.join("Video")
    );
    assert_eq!(
        resolve_category_dir_with_context(base, "blob.bin", Some("application/octet-stream"), Some(&png_magic), &settings),
        base.join("Images")
    );
    assert_eq!(
        resolve_category_dir_with_context(base, "blob.bin", None, Some(&mp4_magic), &settings),
        base.join("Video")
    );
    assert_eq!(
        resolve_category_dir_with_context(base, "blob.bin", None, Some(pdf_magic), &settings),
        base.join("Documents")
    );
    assert_eq!(
        resolve_category_dir_with_context(base, "blob.bin", None, Some(zip_magic), &settings),
        base.join("Compressed")
    );
    assert_eq!(
        resolve_category_dir_with_context(base, "fake.pdf", None, Some(&png_magic), &settings),
        base.join("Documents")
    );

    settings.category_priority = vec![
        "signature".to_string(),
        "mime".to_string(),
        "extension".to_string(),
    ];
    assert_eq!(
        resolve_category_dir_with_context(base, "fake.pdf", None, Some(&png_magic), &settings),
        base.join("Images")
    );

    settings.classify_by_signature = false;
    settings.classify_by_mime = false;
    assert_eq!(
        resolve_category_dir_with_context(base, "fake.pdf", Some("video/mp4"), Some(&png_magic), &settings),
        base.join("Documents")
    );
}

#[test]
fn user_agent_policy_respects_custom_and_existing_headers() {
    use crate::engine::probe::apply_default_user_agent;

    let mut h1 = HashMap::new();
    apply_default_user_agent(&mut h1, "CarbonBot/1.0");
    assert_eq!(h1.get("User-Agent").map(String::as_str), Some("CarbonBot/1.0"));

    let mut h2 = HashMap::new();
    h2.insert("user-agent".to_string(), "BrowserUA/99".to_string());
    apply_default_user_agent(&mut h2, "CarbonBot/1.0");
    assert_eq!(h2.get("user-agent").map(String::as_str), Some("BrowserUA/99"));
    assert!(!h2.contains_key("User-Agent"));
}

#[test]
fn header_overrides_replace_strip_and_filter_blocked() {
    use crate::engine::probe::apply_header_overrides;
    use crate::models::HeaderOverride;

    let mut headers = HashMap::new();
    headers.insert("user-agent".to_string(), "OldUA/1.0".to_string());
    headers.insert("X-Remove".to_string(), "bye".to_string());
    headers.insert("X-Keep".to_string(), "stay".to_string());

    let rules = vec![
        HeaderOverride {
            id: "1".to_string(),
            name: "User-Agent".to_string(),
            value: "NewUA/2.0".to_string(),
            enabled: true,
        },
        HeaderOverride {
            id: "2".to_string(),
            name: "Referer".to_string(),
            value: "https://example.com/".to_string(),
            enabled: true,
        },
        HeaderOverride {
            id: "3".to_string(),
            name: "X-Custom".to_string(),
            value: "abc".to_string(),
            enabled: true,
        },
        HeaderOverride {
            id: "4".to_string(),
            name: "X-Disabled".to_string(),
            value: "nope".to_string(),
            enabled: false,
        },
        HeaderOverride {
            id: "5".to_string(),
            name: "x-remove".to_string(),
            value: "".to_string(),
            enabled: true,
        },
        HeaderOverride {
            id: "6".to_string(),
            name: "Host".to_string(),
            value: "evil.example".to_string(),
            enabled: true,
        },
        HeaderOverride {
            id: "7".to_string(),
            name: "Accept-Encoding".to_string(),
            value: "gzip".to_string(),
            enabled: true,
        },
        HeaderOverride {
            id: "8".to_string(),
            name: "Range".to_string(),
            value: "bytes=0-1".to_string(),
            enabled: true,
        },
    ];

    apply_header_overrides(&mut headers, &rules);

    assert!(!headers.contains_key("user-agent"));
    assert_eq!(headers.get("User-Agent").map(String::as_str), Some("NewUA/2.0"));
    assert_eq!(
        headers.get("Referer").map(String::as_str),
        Some("https://example.com/")
    );
    assert_eq!(headers.get("X-Custom").map(String::as_str), Some("abc"));
    assert!(!headers.contains_key("X-Disabled"));
    assert!(!headers.contains_key("X-Remove"));
    assert_eq!(headers.get("X-Keep").map(String::as_str), Some("stay"));
    assert!(!headers.contains_key("Host"));
    assert!(!headers.contains_key("Accept-Encoding"));
    assert!(!headers.contains_key("Range"));
}

#[test]
fn global_stats_records_and_survives_task_deletion() {
    use crate::models::{GlobalStats, TaskStats};

    let make_done = |id: &str, name: &str, size: u64, peak_net: u64, peak_disk: u64, dur: u64, done_at: i64| {
        DownloadTask {
            id: id.to_string(),
            url: format!("https://example.com/{name}"),
            final_url: format!("https://example.com/{name}"),
            filename: name.to_string(),
            save_dir: "C:\\Downloads".to_string(),
            file_path: format!("C:\\Downloads\\{name}"),
            temp_path: format!("C:\\Downloads\\.{id}.carbonpart"),
            total_size: Some(size),
            downloaded: size,
            speed: 0,
            disk_speed: 0,
            eta: None,
            status: TaskStatus::Completed,
            supports_range: true,
            etag: None,
            last_modified: None,
            mime: None,
            headers: HashMap::new(),
            segments: Vec::new(),
            error: None,
            created_at: 1000,
            started_at: Some(1000),
            completed_at: Some(done_at),
            filename_locked: false,
            file_missing: false,
            stats: TaskStats {
                peak_net_bps: peak_net,
                avg_net_bps: peak_net / 2,
                peak_disk_bps: peak_disk,
                avg_disk_bps: peak_disk / 2,
                duration_ms: dur,
                samples: Vec::new(),
            },
        }
    };

    let t1 = make_done("1", "fast-small.bin", 10_000, 5_000, 4_000, 2_000, 3_000);
    let t2 = make_done("2", "huge-slow.iso", 500_000, 2_000, 9_000, 12_000, 15_000);

    let mut stats = GlobalStats::default();
    record_completed_task(&mut stats, &t1);
    record_completed_task(&mut stats, &t2);

    assert_eq!(stats.total_files, 2);
    assert_eq!(stats.total_bytes, 510_000);
    assert_eq!(stats.total_duration_ms, 14_000);
    assert_eq!(stats.largest_file_bytes, 500_000);
    assert_eq!(stats.largest_file_name, "huge-slow.iso");
    assert_eq!(stats.peak_speed_bps, 5_000);
    assert_eq!(stats.peak_speed_file, "fast-small.bin");
    assert_eq!(stats.longest_duration_ms, 12_000);
    assert_eq!(stats.longest_duration_file, "huge-slow.iso");
    assert_eq!(stats.peak_disk_bps, 9_000);
    assert_eq!(stats.last_completed_at, Some(15_000));

    let tmp = TempDir::new().unwrap();
    let storage = Storage::new(tmp.path().join("data"));
    storage.save_stats(&stats).unwrap();
    let reloaded = storage.load_stats().expect("stats.json should reload");
    assert_eq!(reloaded.total_files, 2);
    assert_eq!(reloaded.total_bytes, 510_000);
    assert_eq!(reloaded.largest_file_name, "huge-slow.iso");
    assert_eq!(reloaded.peak_speed_file, "fast-small.bin");
    assert_eq!(reloaded.longest_duration_file, "huge-slow.iso");
    assert_eq!(reloaded.peak_disk_bps, 9_000);
    assert_eq!(reloaded.last_completed_at, Some(15_000));
}

#[test]
fn update_version_comparison_handles_semver_and_prerelease() {
    use crate::commands::is_newer_version;

    assert!(is_newer_version("0.1.0", "0.1.1"));
    assert!(is_newer_version("0.1.0", "v0.2.0"));
    assert!(is_newer_version("0.9.9", "1.0.0"));
    assert!(is_newer_version("1.0.0-beta.1", "1.0.0"));
    assert!(!is_newer_version("0.1.0", "0.1.0"));
    assert!(!is_newer_version("0.2.0", "0.1.9"));
    assert!(!is_newer_version("1.0.0", "1.0.0-rc.1"));
}

#[test]
fn rolling_sha_extraction_from_commitish_and_body() {
    use crate::commands::extract_rolling_sha;

    assert_eq!(
        extract_rolling_sha(Some("04B976C1234567890abcdef1234567890abcdef"), None).as_deref(),
        Some("04b976c")
    );
    assert_eq!(
        extract_rolling_sha(Some("04b976c"), None).as_deref(),
        Some("04b976c")
    );
    assert_eq!(
        extract_rolling_sha(Some("main"), Some("Rolling build from `main` (04b976c).")).as_deref(),
        Some("04b976c")
    );
    assert_eq!(extract_rolling_sha(Some("main"), Some("no sha here")), None);
    assert_eq!(extract_rolling_sha(None, None), None);
}

#[test]
fn http_date_and_mime_filename_resolution() {
    use crate::engine::probe::{
        extension_from_mime, parse_http_date, resolve_filename_with_options,
    };

    let ts = parse_http_date("Mon, 29 Dec 2026 09:05:48 GMT").expect("valid HTTP date");
    let secs = ts
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_secs();
    assert_eq!(secs, 1798535148);
    assert!(parse_http_date("not-a-date").is_none());

    assert_eq!(extension_from_mime("video/mp4; codecs=avc1"), Some("mp4"));
    assert_eq!(extension_from_mime("application/x-xz"), Some("xz"));
    assert_eq!(extension_from_mime("application/octet-stream"), None);

    assert_eq!(
        resolve_filename_with_options(
            None,
            Some("attachment; filename=\"server-name.pdf\""),
            "https://cdn.example/blob",
            "https://example.com/get",
            true,
            Some("application/pdf")
        ),
        "server-name.pdf"
    );
    assert_eq!(
        resolve_filename_with_options(
            None,
            Some("attachment; filename=\"server-name.pdf\""),
            "https://cdn.example/blob",
            "https://example.com/get",
            false,
            Some("application/pdf")
        ),
        "get.pdf"
    );
    assert_eq!(
        resolve_filename_with_options(
            None,
            None,
            "https://cdn.example/video",
            "https://cdn.example/video",
            true,
            None
        ),
        "video"
    );
}

#[test]
fn finalize_file_respects_conflict_policies() {
    use crate::engine::writer::finalize_file_with_policy;

    let tmp = TempDir::new().unwrap();
    let dir = tmp.path();
    let existing = dir.join("item.bin");
    std::fs::write(&existing, b"old").unwrap();

    // rename -> item (1).bin
    let t1 = dir.join(".t1.part");
    std::fs::write(&t1, b"new1").unwrap();
    let r1 = finalize_file_with_policy(&t1, &existing, "rename").unwrap();
    assert_ne!(r1, existing);
    assert_eq!(std::fs::read(&existing).unwrap(), b"old");
    assert_eq!(std::fs::read(&r1).unwrap(), b"new1");

    // skip -> keeps existing and drops temp
    let t2 = dir.join(".t2.part");
    std::fs::write(&t2, b"new2").unwrap();
    let r2 = finalize_file_with_policy(&t2, &existing, "skip").unwrap();
    assert_eq!(r2, existing);
    assert_eq!(std::fs::read(&existing).unwrap(), b"old");
    assert!(!t2.exists());

    // overwrite -> replaces existing
    let t3 = dir.join(".t3.part");
    std::fs::write(&t3, b"new3").unwrap();
    let r3 = finalize_file_with_policy(&t3, &existing, "overwrite").unwrap();
    assert_eq!(r3, existing);
    assert_eq!(std::fs::read(&existing).unwrap(), b"new3");
}

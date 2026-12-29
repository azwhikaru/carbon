use crate::models::{HeaderOverride, ProbeResult};
use percent_encoding::percent_decode_str;
use reqwest::header::{
    HeaderMap, HeaderName, HeaderValue, ACCEPT_ENCODING, ACCEPT_RANGES, CONTENT_DISPOSITION,
    CONTENT_LENGTH, CONTENT_RANGE, CONTENT_TYPE, ETAG, LAST_MODIFIED, RANGE, USER_AGENT,
};
use reqwest::{Client, StatusCode};
use std::collections::HashMap;
use url::Url;

pub const DEFAULT_USER_AGENT: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const BLOCKED_HEADERS: &[&str] = &[
    "host",
    "connection",
    "content-length",
    "accept-encoding",
    "range",
    "transfer-encoding",
    "if-range",
    "te",
    "trailer",
    "upgrade",
];

pub fn sanitize_headers(raw: &HashMap<String, String>) -> HashMap<String, String> {
    let mut out = HashMap::new();
    for (k, v) in raw {
        let lower = k.trim().to_ascii_lowercase();
        if lower.is_empty() || BLOCKED_HEADERS.contains(&lower.as_str()) {
            continue;
        }
        let trimmed_v = v.trim();
        if trimmed_v.is_empty() || trimmed_v.contains('\r') || trimmed_v.contains('\n') {
            continue;
        }
        if HeaderName::from_bytes(lower.as_bytes()).is_ok()
            && HeaderValue::from_str(trimmed_v).is_ok()
        {
            out.insert(k.trim().to_string(), trimmed_v.to_string());
        }
    }
    out
}

pub fn apply_default_user_agent(headers: &mut HashMap<String, String>, configured_ua: &str) {
    let trimmed = configured_ua.trim();
    if trimmed.is_empty() {
        return;
    }
    let has_ua = headers
        .keys()
        .any(|k| k.trim().eq_ignore_ascii_case("user-agent"));
    if !has_ua && HeaderValue::from_str(trimmed).is_ok() {
        headers.insert("User-Agent".to_string(), trimmed.to_string());
    }
}

pub fn apply_header_overrides(
    headers: &mut HashMap<String, String>,
    overrides: &[HeaderOverride],
) {
    for rule in overrides {
        if !rule.enabled {
            continue;
        }
        let name = rule.name.trim();
        let value = rule.value.trim();
        if name.is_empty() {
            continue;
        }
        let lower = name.to_ascii_lowercase();
        if BLOCKED_HEADERS.contains(&lower.as_str()) {
            continue;
        }
        if value.contains('\r') || value.contains('\n') {
            continue;
        }
        if HeaderName::from_bytes(lower.as_bytes()).is_err() {
            continue;
        }
        headers.retain(|k, _| !k.trim().eq_ignore_ascii_case(name));
        if !value.is_empty() && HeaderValue::from_str(value).is_ok() {
            headers.insert(name.to_string(), value.to_string());
        }
    }
}

pub fn build_request_headers(custom: &HashMap<String, String>) -> HeaderMap {
    let mut map = HeaderMap::new();
    let mut has_ua = false;

    for (k, v) in custom {
        let lower = k.trim().to_ascii_lowercase();
        if BLOCKED_HEADERS.contains(&lower.as_str()) {
            continue;
        }
        if lower == "user-agent" {
            has_ua = true;
        }
        if let (Ok(name), Ok(val)) = (
            HeaderName::from_bytes(lower.as_bytes()),
            HeaderValue::from_str(v.trim()),
        ) {
            map.insert(name, val);
        }
    }

    if !has_ua {
        map.insert(USER_AGENT, HeaderValue::from_static(DEFAULT_USER_AGENT));
    }

    // Force identity encoding so Content-Length and Range byte offsets match disk bytes exactly.
    map.insert(ACCEPT_ENCODING, HeaderValue::from_static("identity"));
    map
}

pub fn parse_content_range_total(header_val: &str) -> Option<u64> {
    // e.g. "bytes 0-0/123456" or "bytes */123456"
    let slash = header_val.rfind('/')?;
    let total_part = header_val[slash + 1..].trim();
    if total_part == "*" {
        return None;
    }
    total_part.parse::<u64>().ok()
}

pub fn parse_content_disposition(header_val: &str) -> Option<String> {
    // RFC 5987 filename*=UTF-8''... takes precedence
    for part in header_val.split(';') {
        let p = part.trim();
        let lower = p.to_ascii_lowercase();
        if lower.starts_with("filename*=") {
            let raw = p[10..].trim().trim_matches('"');
            let encoded = if let Some(idx) = raw.find("''") {
                &raw[idx + 2..]
            } else {
                raw
            };
            if let Ok(decoded) = percent_decode_str(encoded).decode_utf8() {
                let name = decoded.trim();
                if !name.is_empty() {
                    return Some(name.to_string());
                }
            }
        }
    }

    for part in header_val.split(';') {
        let p = part.trim();
        let lower = p.to_ascii_lowercase();
        if lower.starts_with("filename=") {
            let raw = p[9..].trim().trim_matches('"').trim();
            if !raw.is_empty() {
                if let Ok(decoded) = percent_decode_str(raw).decode_utf8() {
                    return Some(decoded.to_string());
                }
                return Some(raw.to_string());
            }
        }
    }

    None
}

pub fn filename_from_url(url_str: &str) -> Option<String> {
    let parsed = Url::parse(url_str).ok()?;
    let segment = parsed.path_segments()?.rev().find(|s| !s.is_empty())?;
    let decoded = percent_decode_str(segment).decode_utf8().ok()?;
    let name = decoded.trim();
    if name.is_empty() {
        None
    } else {
        Some(name.to_string())
    }
}

pub fn sanitize_filename(raw: &str) -> String {
    // Keep only the basename across both Windows and POSIX separators
    let base = raw.rsplit(['/', '\\']).next().unwrap_or(raw);

    let mut cleaned: String = base
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '|' | '?' | '*' => '_',
            c if c.is_control() => '_',
            other => other,
        })
        .collect();

    cleaned = cleaned.trim().trim_matches('.').to_string();
    if cleaned.is_empty() || cleaned == "." || cleaned == ".." {
        return "download".to_string();
    }

    // Guard Windows reserved device names
    let (stem, ext) = split_stem_ext(&cleaned);
    let upper_stem = stem.to_ascii_uppercase();
    let is_reserved = matches!(
        upper_stem.as_str(),
        "CON"
            | "PRN"
            | "AUX"
            | "NUL"
            | "COM1"
            | "COM2"
            | "COM3"
            | "COM4"
            | "COM5"
            | "COM6"
            | "COM7"
            | "COM8"
            | "COM9"
            | "LPT1"
            | "LPT2"
            | "LPT3"
            | "LPT4"
            | "LPT5"
            | "LPT6"
            | "LPT7"
            | "LPT8"
            | "LPT9"
    );
    if is_reserved {
        cleaned = if ext.is_empty() {
            format!("_{stem}")
        } else {
            format!("_{stem}.{ext}")
        };
    }

    // Limit length while preserving extension
    const MAX_LEN: usize = 180;
    if cleaned.chars().count() > MAX_LEN {
        let (s, e) = split_stem_ext(&cleaned);
        if !e.is_empty() && e.chars().count() < 24 {
            let keep = MAX_LEN.saturating_sub(e.chars().count() + 1);
            let truncated: String = s.chars().take(keep).collect();
            cleaned = format!("{truncated}.{e}");
        } else {
            cleaned = cleaned.chars().take(MAX_LEN).collect();
        }
    }

    cleaned
}

fn split_stem_ext(name: &str) -> (&str, &str) {
    match name.rfind('.') {
        Some(idx) if idx > 0 && idx + 1 < name.len() => (&name[..idx], &name[idx + 1..]),
        _ => (name, ""),
    }
}

pub fn extension_from_mime(mime: &str) -> Option<&'static str> {
    let base = mime.split(';').next().unwrap_or("").trim().to_ascii_lowercase();
    match base.as_str() {
        "video/mp4" => Some("mp4"),
        "video/webm" => Some("webm"),
        "video/x-matroska" => Some("mkv"),
        "video/quicktime" => Some("mov"),
        "video/x-flv" => Some("flv"),
        "video/x-msvideo" => Some("avi"),
        "video/mp2t" => Some("ts"),
        "audio/mpeg" => Some("mp3"),
        "audio/flac" => Some("flac"),
        "audio/mp4" | "audio/x-m4a" => Some("m4a"),
        "audio/ogg" => Some("ogg"),
        "audio/wav" | "audio/x-wav" => Some("wav"),
        "audio/aac" => Some("aac"),
        "audio/opus" => Some("opus"),
        "image/png" => Some("png"),
        "image/jpeg" => Some("jpg"),
        "image/webp" => Some("webp"),
        "image/gif" => Some("gif"),
        "image/svg+xml" => Some("svg"),
        "image/bmp" => Some("bmp"),
        "image/avif" => Some("avif"),
        "image/x-icon" | "image/vnd.microsoft.icon" => Some("ico"),
        "application/pdf" => Some("pdf"),
        "application/zip" | "application/x-zip-compressed" => Some("zip"),
        "application/x-xz" => Some("xz"),
        "application/gzip" | "application/x-gzip" => Some("gz"),
        "application/x-bzip2" => Some("bz2"),
        "application/x-7z-compressed" => Some("7z"),
        "application/x-rar-compressed" | "application/vnd.rar" => Some("rar"),
        "application/x-tar" => Some("tar"),
        "application/vnd.android.package-archive" => Some("apk"),
        "application/epub+zip" => Some("epub"),
        "application/json" => Some("json"),
        "text/plain" => Some("txt"),
        _ => None,
    }
}

fn days_from_civil(y: i64, m: u32, d: u32) -> i64 {
    let m = m as i64;
    let d = d as i64;
    let y = y - if m <= 2 { 1 } else { 0 };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146097 + doe - 719468
}

pub fn parse_http_date(raw: &str) -> Option<std::time::SystemTime> {
    // Parse IMF-fixdate / RFC 2822: e.g. "Mon, 29 Dec 2026 09:05:48 GMT"
    let s = raw.trim();
    let after_comma = s.split(',').nth(1).unwrap_or(s).trim();
    let parts: Vec<&str> = after_comma.split_whitespace().collect();
    if parts.len() < 4 {
        return None;
    }
    let day: u32 = parts[0].parse().ok()?;
    let month: u32 = match parts[1].to_ascii_lowercase().as_str() {
        "jan" => 1,
        "feb" => 2,
        "mar" => 3,
        "apr" => 4,
        "may" => 5,
        "jun" => 6,
        "jul" => 7,
        "aug" => 8,
        "sep" => 9,
        "oct" => 10,
        "nov" => 11,
        "dec" => 12,
        _ => return None,
    };
    let year: i64 = parts[2].parse().ok()?;
    let mut hms = parts[3].split(':');
    let hour: u64 = hms.next()?.parse().ok()?;
    let min: u64 = hms.next()?.parse().ok()?;
    let sec: u64 = hms.next()?.parse().ok()?;
    if !(1..=31).contains(&day) || hour > 23 || min > 59 || sec > 60 {
        return None;
    }
    let days = days_from_civil(year, month, day);
    if days < 0 {
        return None;
    }
    let total_secs = (days as u64)
        .checked_mul(86_400)?
        .checked_add(hour * 3_600 + min * 60 + sec)?;
    Some(std::time::UNIX_EPOCH + std::time::Duration::from_secs(total_secs))
}

pub fn resolve_filename_with_options(
    override_name: Option<&str>,
    content_disposition: Option<&str>,
    final_url: &str,
    original_url: &str,
    use_server_filename: bool,
    server_mime: Option<&str>,
) -> String {
    let mut name = if let Some(ov) = override_name.map(str::trim).filter(|s| !s.is_empty()) {
        sanitize_filename(ov)
    } else if use_server_filename {
        content_disposition
            .and_then(parse_content_disposition)
            .map(|n| sanitize_filename(&n))
            .or_else(|| {
                filename_from_url(final_url)
                    .or_else(|| filename_from_url(original_url))
                    .map(|n| sanitize_filename(&n))
            })
            .unwrap_or_else(|| "download".to_string())
    } else {
        filename_from_url(original_url)
            .or_else(|| filename_from_url(final_url))
            .map(|n| sanitize_filename(&n))
            .unwrap_or_else(|| "download".to_string())
    };

    if !name.contains('.') {
        if let Some(ext) = server_mime.and_then(extension_from_mime) {
            name = format!("{name}.{ext}");
        }
    }
    name
}

pub fn resolve_filename(
    override_name: Option<&str>,
    content_disposition: Option<&str>,
    final_url: &str,
    original_url: &str,
) -> String {
    resolve_filename_with_options(
        override_name,
        content_disposition,
        final_url,
        original_url,
        true,
        None,
    )
}

fn header_str(headers: &HeaderMap, name: &reqwest::header::HeaderName) -> Option<String> {
    headers
        .get(name)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

pub async fn probe_url(
    client: &Client,
    url: &str,
    custom_headers: &HashMap<String, String>,
) -> Result<ProbeResult, String> {
    probe_url_with_options(client, url, custom_headers, true, true).await
}

pub async fn probe_url_with_options(
    client: &Client,
    url: &str,
    custom_headers: &HashMap<String, String>,
    use_server_filename: bool,
    use_server_mime: bool,
) -> Result<ProbeResult, String> {
    let parsed = Url::parse(url.trim()).map_err(|e| format!("Invalid URL: {e}"))?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("Unsupported URL scheme".to_string());
    }

    let base_headers = build_request_headers(custom_headers);

    let mut final_url = parsed.to_string();
    let mut total_size: Option<u64> = None;
    let mut supports_range = false;
    let mut etag: Option<String> = None;
    let mut last_modified: Option<String> = None;
    let mut mime: Option<String> = None;
    let mut content_disposition: Option<String> = None;
    let mut need_range_probe = true;

    // Step A: HEAD request
    if let Ok(resp) = client.head(parsed.as_str()).headers(base_headers.clone()).send().await {
        if resp.status().is_success() {
            final_url = resp.url().to_string();
            let h = resp.headers();
            total_size = header_str(h, &CONTENT_LENGTH).and_then(|s| s.parse::<u64>().ok());
            etag = header_str(h, &ETAG);
            last_modified = header_str(h, &LAST_MODIFIED);
            mime = header_str(h, &CONTENT_TYPE);
            content_disposition = header_str(h, &CONTENT_DISPOSITION);

            if let Some(ar) = header_str(h, &ACCEPT_RANGES) {
                if ar.eq_ignore_ascii_case("bytes") {
                    supports_range = true;
                    if total_size.is_some() {
                        need_range_probe = false;
                    }
                } else if ar.eq_ignore_ascii_case("none") {
                    supports_range = false;
                    if total_size.is_some() {
                        need_range_probe = false;
                    }
                }
            }
        }
    }

    // Step B: GET Range: bytes=0-0 fallback when HEAD failed or omitted range/size headers
    if need_range_probe {
        let mut range_headers = base_headers;
        range_headers.insert(RANGE, HeaderValue::from_static("bytes=0-0"));

        let resp = client
            .get(&final_url)
            .headers(range_headers)
            .send()
            .await
            .map_err(|e| format!("Request failed: {e}"))?;

        let status = resp.status();
        if status == StatusCode::PARTIAL_CONTENT {
            final_url = resp.url().to_string();
            let h = resp.headers();
            supports_range = true;
            if let Some(cr) = header_str(h, &CONTENT_RANGE) {
                if let Some(parsed_total) = parse_content_range_total(&cr) {
                    total_size = Some(parsed_total);
                }
            }
            if etag.is_none() {
                etag = header_str(h, &ETAG);
            }
            if last_modified.is_none() {
                last_modified = header_str(h, &LAST_MODIFIED);
            }
            if mime.is_none() {
                mime = header_str(h, &CONTENT_TYPE);
            }
            if content_disposition.is_none() {
                content_disposition = header_str(h, &CONTENT_DISPOSITION);
            }
        } else if status.is_success() {
            final_url = resp.url().to_string();
            let h = resp.headers();
            supports_range = header_str(h, &ACCEPT_RANGES)
                .map(|ar| ar.eq_ignore_ascii_case("bytes"))
                .unwrap_or(false);
            if total_size.is_none() {
                total_size = header_str(h, &CONTENT_LENGTH).and_then(|s| s.parse::<u64>().ok());
            }
            if etag.is_none() {
                etag = header_str(h, &ETAG);
            }
            if last_modified.is_none() {
                last_modified = header_str(h, &LAST_MODIFIED);
            }
            if mime.is_none() {
                mime = header_str(h, &CONTENT_TYPE);
            }
            if content_disposition.is_none() {
                content_disposition = header_str(h, &CONTENT_DISPOSITION);
            }
        } else if status == StatusCode::RANGE_NOT_SATISFIABLE {
            // Possibly a 0-byte resource; keep HEAD result if any.
            let h = resp.headers();
            if let Some(cr) = header_str(h, &CONTENT_RANGE) {
                if let Some(parsed_total) = parse_content_range_total(&cr) {
                    total_size = Some(parsed_total);
                }
            }
        } else {
            return Err(format!("Server returned HTTP {}", status.as_u16()));
        }
        // Explicitly drop response body immediately
        drop(resp);
    }

    let effective_mime = if use_server_mime { mime } else { None };
    let filename = resolve_filename_with_options(
        None,
        content_disposition.as_deref(),
        &final_url,
        url,
        use_server_filename,
        effective_mime.as_deref(),
    );

    Ok(ProbeResult {
        final_url,
        filename,
        total_size,
        supports_range,
        etag,
        last_modified,
        mime: effective_mime,
    })
}

use crate::engine::probe::{build_request_headers, sanitize_filename};
use crate::models::AppSettings;
use reqwest::Client;
use std::collections::HashMap;
use std::process::Command;

#[derive(Debug, Clone)]
pub struct ResolvedMedia {
    pub direct_url: String,
    pub filename: Option<String>,
    pub headers: HashMap<String, String>,
}

const VIDEO_PAGE_PATTERNS: &[&str] = &[
    "youtube.com/watch",
    "youtube.com/shorts/",
    "youtu.be/",
    "bilibili.com/video/",
    "b23.tv/",
    "vimeo.com/",
    "x.com/",
    "twitter.com/",
    "twitch.tv/videos/",
    "tiktok.com/",
    "dailymotion.com/video/",
];

pub fn is_video_page_url(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    if !(lower.starts_with("http://") || lower.starts_with("https://")) {
        return false;
    }
    VIDEO_PAGE_PATTERNS.iter().any(|p| lower.contains(p))
}

fn has_yt_dlp() -> bool {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        Command::new("yt-dlp")
            .arg("--version")
            .creation_flags(0x0800_0000)
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false)
    }
    #[cfg(not(target_os = "windows"))]
    {
        Command::new("yt-dlp")
            .arg("--version")
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false)
    }
}

fn resolve_via_yt_dlp(
    url: &str,
    headers: &HashMap<String, String>,
    settings: &AppSettings,
) -> Option<ResolvedMedia> {
    let mut cmd = Command::new("yt-dlp");
    cmd.args([
        "--dump-single-json",
        "--no-playlist",
        "--no-warnings",
        "-f",
        "best[ext=mp4]/best",
    ]);

    if settings.proxy_mode == "custom" && !settings.proxy_url.trim().is_empty() {
        cmd.args(["--proxy", settings.proxy_url.trim()]);
    }
    for (k, v) in headers {
        let lk = k.to_ascii_lowercase();
        if matches!(lk.as_str(), "referer" | "cookie" | "user-agent") {
            cmd.args(["--add-header", &format!("{k}: {v}")]);
        }
    }
    cmd.arg(url);

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }

    let output = cmd.output().ok()?;
    if !output.status.success() {
        return None;
    }
    let json: serde_json::Value = serde_json::from_slice(&output.stdout).ok()?;
    let direct_url = json.get("url")?.as_str()?.to_string();
    let title = json.get("title").and_then(|v| v.as_str());
    let ext = json.get("ext").and_then(|v| v.as_str()).unwrap_or("mp4");
    let filename = title.map(|t| sanitize_filename(&format!("{t}.{ext}")));

    let mut out_headers = headers.clone();
    if let Some(hdr_obj) = json.get("http_headers").and_then(|v| v.as_object()) {
        for (k, v) in hdr_obj {
            if let Some(vs) = v.as_str() {
                out_headers.insert(k.clone(), vs.to_string());
            }
        }
    }

    Some(ResolvedMedia {
        direct_url,
        filename,
        headers: out_headers,
    })
}

fn extract_html_title(html: &str) -> Option<String> {
    let lower = html.to_ascii_lowercase();
    let start = lower.find("<title")?;
    let gt = lower[start..].find('>')? + start + 1;
    let end = lower[gt..].find("</title>")? + gt;
    let raw = html[gt..end].trim();
    if raw.is_empty() {
        return None;
    }
    let cleaned = raw
        .replace("_哔哩哔哩_bilibili", "")
        .replace(" - YouTube", "")
        .replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .trim()
        .to_string();
    if cleaned.is_empty() {
        None
    } else {
        Some(cleaned)
    }
}

fn extract_meta_content(html: &str, property: &str) -> Option<String> {
    let needle = property.to_ascii_lowercase();
    let lower = html.to_ascii_lowercase();
    let mut offset = 0;
    while let Some(pos) = lower[offset..].find("<meta") {
        let tag_start = offset + pos;
        let tag_end = match html[tag_start..].find('>') {
            Some(e) => tag_start + e + 1,
            None => break,
        };
        let tag = &html[tag_start..tag_end];
        let tag_lower = &lower[tag_start..tag_end];
        if tag_lower.contains(&needle) {
            if let Some(val) = extract_attr(tag, "content") {
                if val.starts_with("http://") || val.starts_with("https://") {
                    return Some(val.replace("&amp;", "&"));
                }
            }
        }
        offset = tag_end;
    }
    None
}

fn extract_attr(tag: &str, attr: &str) -> Option<String> {
    let lower = tag.to_ascii_lowercase();
    let needle = format!("{attr}=");
    let pos = lower.find(&needle)?;
    let rest = tag[pos + needle.len()..].trim_start();
    let quote = rest.chars().next()?;
    if quote == '"' || quote == '\'' {
        let inner = &rest[1..];
        let end = inner.find(quote)?;
        Some(inner[..end].to_string())
    } else {
        let end = rest
            .find(|c: char| c.is_whitespace() || c == '>')
            .unwrap_or(rest.len());
        Some(rest[..end].to_string())
    }
}

fn extract_bilibili_playinfo(html: &str) -> Option<String> {
    let marker = "window.__playinfo__=";
    let pos = html.find(marker)?;
    let json_start = pos + marker.len();
    let end = html[json_start..].find("</script>")? + json_start;
    let slice = html[json_start..end].trim().trim_end_matches(';');
    let val: serde_json::Value = serde_json::from_str(slice).ok()?;
    if let Some(url) = val
        .pointer("/data/durl/0/url")
        .and_then(|v| v.as_str())
    {
        return Some(url.to_string());
    }
    if let Some(url) = val
        .pointer("/data/dash/video/0/baseUrl")
        .and_then(|v| v.as_str())
    {
        return Some(url.to_string());
    }
    None
}

fn extract_json_field_url(html: &str, field: &str) -> Option<String> {
    let needle = format!("\"{field}\"");
    let mut offset = 0;
    while let Some(pos) = html[offset..].find(&needle) {
        let after = offset + pos + needle.len();
        let rest = html[after..].trim_start();
        if let Some(colon) = rest.strip_prefix(':') {
            let trimmed = colon.trim_start();
            if let Some(quoted) = trimmed.strip_prefix('"') {
                if let Some(end) = quoted.find('"') {
                    let raw = quoted[..end].replace("\\/", "/").replace("\\u0026", "&");
                    if raw.starts_with("http://") || raw.starts_with("https://") {
                        return Some(raw);
                    }
                }
            }
        }
        offset = after;
    }
    None
}

fn extract_embedded_stream_url(html: &str) -> Option<String> {
    for ext in [".m3u8", ".mp4"] {
        let mut offset = 0;
        while let Some(pos) = html[offset..].find(ext) {
            let end_pos = offset + pos + ext.len();
            // Walk backward to nearest quote/whitespace
            let prefix = &html[..end_pos];
            if let Some(start) = prefix.rfind("http") {
                let candidate_end = html[end_pos..]
                    .find(|c: char| matches!(c, '"' | '\'' | '\\' | '<' | '>' | ' ' | '\n' | '\r' | ')'))
                    .map(|e| end_pos + e)
                    .unwrap_or(end_pos);
                let raw = html[start..candidate_end]
                    .replace("\\/", "/")
                    .replace("\\u0026", "&")
                    .replace("&amp;", "&");
                if raw.starts_with("http://") || raw.starts_with("https://") {
                    return Some(raw);
                }
            }
            offset = end_pos;
        }
    }
    None
}

pub async fn resolve_media_url(
    client: &Client,
    url: &str,
    headers: &HashMap<String, String>,
    settings: &AppSettings,
) -> Option<ResolvedMedia> {
    // 1. Optional yt-dlp fast path when installed locally
    if is_video_page_url(url) {
        let url_owned = url.to_string();
        let hdrs_owned = headers.clone();
        let settings_owned = settings.clone();
        let ytdlp_res = tokio::task::spawn_blocking(move || {
            if has_yt_dlp() {
                resolve_via_yt_dlp(&url_owned, &hdrs_owned, &settings_owned)
            } else {
                None
            }
        })
        .await
        .ok()
        .flatten();
        if ytdlp_res.is_some() {
            return ytdlp_res;
        }
    }

    // 2. Built-in pure-Rust HTML extractor fallback
    let hdrs = build_request_headers(headers);
    let resp = client.get(url).headers(hdrs).send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let content_type = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();
    if !content_type.contains("text/html") {
        return None;
    }

    let html = resp.text().await.ok()?;
    let direct_url = extract_bilibili_playinfo(&html)
        .or_else(|| extract_meta_content(&html, "og:video:secure_url"))
        .or_else(|| extract_meta_content(&html, "og:video"))
        .or_else(|| extract_json_field_url(&html, "contentUrl"))
        .or_else(|| extract_embedded_stream_url(&html))?;

    let title = extract_html_title(&html);
    let ext = if direct_url.to_ascii_lowercase().contains(".m3u8") {
        "ts"
    } else {
        "mp4"
    };
    let filename = title.map(|t| sanitize_filename(&format!("{t}.{ext}")));

    let mut out_headers = headers.clone();
    out_headers.entry("Referer".to_string()).or_insert_with(|| url.to_string());

    Some(ResolvedMedia {
        direct_url,
        filename,
        headers: out_headers,
    })
}

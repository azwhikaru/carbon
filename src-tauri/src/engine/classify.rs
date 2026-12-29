use crate::models::{AppSettings, CategoryRule};
use std::fs::File;
use std::io::Read;
use std::path::{Path, PathBuf};

pub const DEFAULT_CATEGORY_PRIORITY: &[&str] = &["extension", "mime", "signature"];

pub fn sanitize_subfolder(raw: &str) -> String {
    let base = raw.trim().replace("..", "");
    let cleaned: String = base
        .chars()
        .map(|c| match c {
            '/' | '\\' | '<' | '>' | ':' | '"' | '|' | '?' | '*' => '_',
            c if c.is_control() => '_',
            other => other,
        })
        .collect();
    cleaned.trim().trim_matches('.').to_string()
}

pub fn normalize_category_priority(raw: Vec<String>) -> Vec<String> {
    let mut out = Vec::with_capacity(DEFAULT_CATEGORY_PRIORITY.len());
    for item in raw {
        let lower = item.trim().to_ascii_lowercase();
        if DEFAULT_CATEGORY_PRIORITY.contains(&lower.as_str()) && !out.contains(&lower) {
            out.push(lower);
        }
    }
    for def in DEFAULT_CATEGORY_PRIORITY {
        if !out.iter().any(|k| k == def) {
            out.push((*def).to_string());
        }
    }
    out
}

pub fn mime_to_extension(mime: &str) -> Option<&'static str> {
    let base = mime.split(';').next()?.trim().to_ascii_lowercase();
    if base.is_empty() || base == "application/octet-stream" || base == "binary/octet-stream" {
        return None;
    }

    let exact = match base.as_str() {
        // Video
        "video/mp4" => Some("mp4"),
        "video/x-matroska" | "video/mkv" => Some("mkv"),
        "video/quicktime" => Some("mov"),
        "video/x-msvideo" | "video/avi" => Some("avi"),
        "video/webm" => Some("webm"),
        "video/x-flv" => Some("flv"),
        "video/x-ms-wmv" => Some("wmv"),
        "video/x-m4v" => Some("m4v"),
        "video/mp2t" => Some("ts"),
        // Audio
        "audio/mpeg" | "audio/mp3" => Some("mp3"),
        "audio/flac" | "audio/x-flac" => Some("flac"),
        "audio/wav" | "audio/x-wav" | "audio/wave" => Some("wav"),
        "audio/aac" | "audio/x-aac" => Some("aac"),
        "audio/ogg" => Some("ogg"),
        "audio/mp4" | "audio/x-m4a" | "audio/m4a" => Some("m4a"),
        "audio/opus" => Some("opus"),
        "audio/x-ms-wma" => Some("wma"),
        // Compressed / Disk Images
        "application/zip" | "application/x-zip-compressed" => Some("zip"),
        "application/x-rar-compressed" | "application/vnd.rar" | "application/rar" => Some("rar"),
        "application/x-7z-compressed" => Some("7z"),
        "application/x-tar" => Some("tar"),
        "application/gzip" | "application/x-gzip" => Some("gz"),
        "application/x-bzip2" => Some("bz2"),
        "application/x-xz" => Some("xz"),
        "application/zstd" => Some("zst"),
        "application/x-iso9660-image" | "application/iso" => Some("iso"),
        "application/x-apple-diskimage" => Some("dmg"),
        // Documents
        "application/pdf" => Some("pdf"),
        "application/msword" => Some("doc"),
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document" => Some("docx"),
        "application/vnd.ms-excel" => Some("xls"),
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" => Some("xlsx"),
        "application/vnd.ms-powerpoint" => Some("ppt"),
        "application/vnd.openxmlformats-officedocument.presentationml.presentation" => Some("pptx"),
        "text/plain" => Some("txt"),
        "text/markdown" => Some("md"),
        "text/csv" => Some("csv"),
        "application/epub+zip" => Some("epub"),
        // Programs / Installers
        "application/x-msdownload"
        | "application/vnd.microsoft.portable-executable"
        | "application/x-dosexec" => Some("exe"),
        "application/x-msi" | "application/x-ole-storage" => Some("msi"),
        "application/vnd.debian.binary-package" | "application/x-deb" => Some("deb"),
        "application/x-rpm" => Some("rpm"),
        "application/vnd.android.package-archive" => Some("apk"),
        // Images
        "image/png" => Some("png"),
        "image/jpeg" | "image/jpg" => Some("jpg"),
        "image/gif" => Some("gif"),
        "image/webp" => Some("webp"),
        "image/svg+xml" => Some("svg"),
        "image/bmp" | "image/x-ms-bmp" => Some("bmp"),
        "image/avif" => Some("avif"),
        "image/heic" | "image/heif" => Some("heic"),
        "image/x-icon" | "image/vnd.microsoft.icon" => Some("ico"),
        _ => None,
    };

    if exact.is_some() {
        return exact;
    }

    if base.starts_with("video/") {
        Some("mp4")
    } else if base.starts_with("audio/") {
        Some("mp3")
    } else if base.starts_with("image/") {
        Some("png")
    } else if base.starts_with("text/") {
        Some("txt")
    } else {
        None
    }
}

pub fn sniff_signature_extension(bytes: &[u8], filename_hint: &str) -> Option<&'static str> {
    if bytes.is_empty() {
        return None;
    }

    let hint_ext = filename_ext(filename_hint).unwrap_or("");

    // Images
    if bytes.starts_with(&[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]) {
        return Some("png");
    }
    if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        return Some("jpg");
    }
    if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        return Some("gif");
    }
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" {
        return match &bytes[8..12] {
            b"WEBP" => Some("webp"),
            b"AVI " => Some("avi"),
            b"WAVE" => Some("wav"),
            _ => None,
        };
    }
    if bytes.starts_with(b"BM") && bytes.len() >= 14 {
        return Some("bmp");
    }
    if bytes.starts_with(&[0x00, 0x00, 0x01, 0x00]) && bytes.len() >= 6 {
        return Some("ico");
    }

    // ISO BMFF (MP4 / M4V / M4A / MOV / AVIF / HEIC)
    if bytes.len() >= 12 && &bytes[4..8] == b"ftyp" {
        let brand = &bytes[8..12];
        return match brand {
            b"avif" | b"avis" => Some("avif"),
            b"heic" | b"heix" | b"hevc" | b"hevx" | b"mif1" => Some("heic"),
            b"qt  " => Some("mov"),
            b"M4A " | b"M4B " => Some("m4a"),
            b"M4V " => Some("m4v"),
            b"isom" | b"iso2" | b"iso4" | b"iso5" | b"iso6" | b"mp41" | b"mp42" | b"avc1"
            | b"dash" => Some("mp4"),
            _ => Some("mp4"),
        };
    }

    // MKV / WebM (EBML)
    if bytes.starts_with(&[0x1A, 0x45, 0xDF, 0xA3]) {
        let head = &bytes[..bytes.len().min(64)];
        if find_subslice(head, b"webm").is_some() {
            return Some("webm");
        }
        return Some("mkv");
    }

    // FLV / WMV / MPEG-TS
    if bytes.starts_with(&[0x46, 0x4C, 0x56, 0x01]) {
        return Some("flv");
    }
    if bytes.starts_with(&[0x30, 0x26, 0xB2, 0x75, 0x8E, 0x66, 0xCF, 0x11]) {
        return Some("wmv");
    }
    if bytes.len() >= 377 && bytes[0] == 0x47 && bytes[188] == 0x47 && bytes[376] == 0x47 {
        return Some("ts");
    }

    // Audio
    if bytes.starts_with(b"fLaC") {
        return Some("flac");
    }
    if bytes.starts_with(b"OggS") {
        return Some("ogg");
    }
    if bytes.starts_with(b"ID3")
        || (bytes.len() >= 2 && bytes[0] == 0xFF && matches!(bytes[1], 0xFB | 0xF3 | 0xF2))
    {
        return Some("mp3");
    }

    // PDF
    if bytes.starts_with(b"%PDF-") {
        return Some("pdf");
    }

    // Archives & ZIP-based Office/Android/EPUB containers
    if bytes.starts_with(b"PK\x03\x04") || bytes.starts_with(b"PK\x05\x06") {
        if matches!(hint_ext, "docx" | "xlsx" | "pptx" | "epub" | "apk") {
            return Some(match hint_ext {
                "docx" => "docx",
                "xlsx" => "xlsx",
                "pptx" => "pptx",
                "epub" => "epub",
                _ => "apk",
            });
        }
        let head = &bytes[..bytes.len().min(1024)];
        if find_subslice(head, b"word/").is_some() {
            return Some("docx");
        }
        if find_subslice(head, b"xl/").is_some() {
            return Some("xlsx");
        }
        if find_subslice(head, b"ppt/").is_some() {
            return Some("pptx");
        }
        if find_subslice(head, b"AndroidManifest.xml").is_some() {
            return Some("apk");
        }
        if find_subslice(head, b"application/epub+zip").is_some() {
            return Some("epub");
        }
        return Some("zip");
    }
    if bytes.starts_with(&[0x52, 0x61, 0x72, 0x21, 0x1A, 0x07]) {
        return Some("rar");
    }
    if bytes.starts_with(&[0x37, 0x7A, 0xBC, 0xAF, 0x27, 0x1C]) {
        return Some("7z");
    }
    if bytes.starts_with(&[0x1F, 0x8B]) {
        return Some("gz");
    }
    if bytes.starts_with(&[0xFD, 0x37, 0x7A, 0x58, 0x5A, 0x00]) {
        return Some("xz");
    }
    if bytes.starts_with(&[0x28, 0xB5, 0x2F, 0xFD]) {
        return Some("zst");
    }
    if bytes.starts_with(b"BZh") {
        return Some("bz2");
    }
    if bytes.len() >= 262 && &bytes[257..262] == b"ustar" {
        return Some("tar");
    }
    if bytes.len() >= 0x8006 && &bytes[0x8001..0x8006] == b"CD001" {
        return Some("iso");
    }

    // OLE2 compound document (doc/xls/ppt/msi)
    if bytes.starts_with(&[0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1]) {
        return match hint_ext {
            "msi" => Some("msi"),
            "xls" => Some("xls"),
            "ppt" => Some("ppt"),
            _ => Some("doc"),
        };
    }

    // Executables
    if bytes.len() >= 64 && &bytes[0..2] == b"MZ" {
        let pe_off = u32::from_le_bytes([bytes[60], bytes[61], bytes[62], bytes[63]]) as usize;
        if pe_off + 4 <= bytes.len() && &bytes[pe_off..pe_off + 4] == b"PE\0\0" {
            return Some("exe");
        }
    }
    if bytes.starts_with(b"\x7FELF") {
        return Some("appimage");
    }
    if bytes.starts_with(&[0xFE, 0xED, 0xFA, 0xCE])
        || bytes.starts_with(&[0xFE, 0xED, 0xFA, 0xCF])
        || bytes.starts_with(&[0xCF, 0xFA, 0xED, 0xFE])
        || bytes.starts_with(&[0xCE, 0xFA, 0xED, 0xFE])
    {
        return Some("pkg");
    }

    // SVG text detection
    let text_head = &bytes[..bytes.len().min(256)];
    if let Ok(s) = std::str::from_utf8(text_head) {
        let trimmed = s.trim_start_matches('\u{feff}').trim_start().to_ascii_lowercase();
        if trimmed.starts_with("<svg")
            || (trimmed.starts_with("<?xml") && trimmed.contains("<svg"))
        {
            return Some("svg");
        }
    }

    None
}

pub fn read_file_header(path: &Path) -> Option<Vec<u8>> {
    let mut f = File::open(path).ok()?;
    let mut buf = vec![0u8; 36 * 1024];
    let n = f.read(&mut buf).ok()?;
    buf.truncate(n);
    if buf.is_empty() {
        None
    } else {
        Some(buf)
    }
}

fn find_subslice(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    if needle.is_empty() || needle.len() > haystack.len() {
        return None;
    }
    haystack.windows(needle.len()).position(|w| w == needle)
}

fn filename_ext(filename: &str) -> Option<&str> {
    let idx = filename.rfind('.')?;
    if idx + 1 < filename.len() {
        Some(&filename[idx + 1..])
    } else {
        None
    }
}

fn match_rule_folder(ext: &str, rules: &[CategoryRule]) -> Option<String> {
    for rule in rules {
        let folder = sanitize_subfolder(&rule.folder);
        if folder.is_empty() {
            continue;
        }
        if rule
            .extensions
            .iter()
            .any(|e| e.trim().trim_start_matches('.').eq_ignore_ascii_case(ext))
        {
            return Some(folder);
        }
    }
    None
}

pub fn resolve_category_dir_with_context(
    base_dir: &Path,
    filename: &str,
    mime: Option<&str>,
    header_bytes: Option<&[u8]>,
    settings: &AppSettings,
) -> PathBuf {
    if !settings.organize_by_category {
        return base_dir.to_path_buf();
    }

    let order = normalize_category_priority(settings.category_priority.clone());
    for method in order {
        let candidate_ext = match method.as_str() {
            "extension" if settings.classify_by_extension => {
                filename_ext(filename).map(|e| e.to_ascii_lowercase())
            }
            "mime" if settings.classify_by_mime => {
                mime.and_then(mime_to_extension).map(|e| e.to_string())
            }
            "signature" if settings.classify_by_signature => header_bytes
                .and_then(|b| sniff_signature_extension(b, filename))
                .map(|e| e.to_string()),
            _ => None,
        };

        if let Some(ext) = candidate_ext {
            if let Some(folder) = match_rule_folder(&ext, &settings.category_rules) {
                return base_dir.join(folder);
            }
        }
    }

    base_dir.to_path_buf()
}

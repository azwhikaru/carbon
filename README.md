# Carbon

Lightweight cross-platform multi-segment downloader and Chromium browser extension.

## Features

- Custom Rust multi-segment download engine with dynamic work stealing and single-stream fallback
- Pure-Rust concurrent HLS (`.m3u8`) downloader with AES-128-CBC decryption
- Video page extractor (uses local `yt-dlp` when installed, with built-in HTML fallback)
- Immediate queue insertion with pause/resume recovery and atomic persistence
- Custom segment count (`1–64`), global speed limiter, HTTP/HTTPS/SOCKS5 proxy
- Automatic file-format subfolder sorting with customizable folder names and extensions
- Batch URL import with numeric wildcard expansion (`file_[01-10].zip`)
- Streaming SHA-256 checksum verification
- Dual progress visualization (`Bar` / `Grid`) and standalone animated capture window
- Chromium MV3 extension with download capture, stream sniffing, and CRX3/ZIP packager

## Development

```bash
pnpm install
pnpm tauri:dev
```

## Build

```bash
cargo test --manifest-path src-tauri/Cargo.toml --lib
pnpm build
pnpm tauri build
pnpm build:crx
pnpm verify:crx
```

## Browser Extension

Load `dist/carbon-extension` (or extract `dist/carbon-extension.zip`) in `chrome://extensions` or `edge://extensions` (Developer mode), or install `dist/carbon-extension.crx`.

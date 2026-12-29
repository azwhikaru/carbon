(() => {
  if (typeof globalThis.__carbonContentTeardown === "function") {
    try {
      globalThis.__carbonContentTeardown();
    } catch {
      // ignore teardown errors from prior invalidated instance
    }
  }
  try {
    document
      .querySelectorAll('[data-carbon-overlay="1"]')
      .forEach((el) => el.remove());
  } catch {
    // ignore DOM cleanup errors
  }

const VIDEO_PAGE_PATTERNS = [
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

const isZh = (navigator.language || "").toLowerCase().startsWith("zh");
const TEXT = isZh
  ? { dl: "Carbon 下载", added: "已添加", close: "隐藏" }
  : { dl: "Carbon", added: "Added", close: "Hide" };

function isHttpUrl(url) {
  return typeof url === "string" && /^https?:\/\//i.test(url);
}

function cleanTitle(raw) {
  if (!raw) return "video";
  return raw
    .replace(/_哔哩哔哩_bilibili/gi, "")
    .replace(/\s*-\s*YouTube$/i, "")
    .trim()
    .slice(0, 120);
}

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let val = bytes / 1024;
  let i = 0;
  while (val >= 1024 && i < units.length - 1) {
    val /= 1024;
    i++;
  }
  return `${val.toFixed(val >= 100 ? 0 : val >= 10 ? 1 : 2)} ${units[i]}`;
}

function guessFormat(url, mime) {
  const path = (url || "").split(/[?#]/)[0].toLowerCase();
  const m = (mime || "").toLowerCase();
  if (path.endsWith(".m3u8") || m.includes("mpegurl")) return "HLS";
  if (path.endsWith(".mpd") || m.includes("dash+xml")) return "DASH";
  if (path.endsWith(".webm") || m.includes("webm")) return "WEBM";
  if (path.endsWith(".m4v")) return "M4V";
  if (path.endsWith(".mov")) return "MOV";
  if (path.endsWith(".flv")) return "FLV";
  if (path.endsWith(".mp3") || m.includes("audio/mpeg")) return "MP3";
  if (path.endsWith(".m4a") || m.includes("audio/mp4")) return "M4A";
  return "MP4";
}

function scanPageMedia() {
  const results = [];
  const seen = new Set();
  const pageTitle = cleanTitle(document.title);
  const pageUrl = location.href;

  const push = (item) => {
    if (!item || !isHttpUrl(item.url) || seen.has(item.url)) return;
    seen.add(item.url);
    results.push({
      url: item.url,
      title: item.title || pageTitle,
      filename: item.filename || "",
      format: item.format || guessFormat(item.url, item.mime),
      quality: item.quality || "",
      size: item.size || 0,
      mime: item.mime || "",
      referrer: pageUrl,
      kind: item.kind || "media",
    });
  };

  // 1. Platform page entry (yt-dlp-style extractor supported in desktop engine)
  const lowerUrl = pageUrl.toLowerCase();
  if (VIDEO_PAGE_PATTERNS.some((p) => lowerUrl.includes(p))) {
    push({
      url: pageUrl,
      title: pageTitle,
      filename: `${pageTitle}.mp4`,
      format: "VIDEO",
      kind: "page",
    });
  }

  // 2. HTML5 <video> / <audio> / <source> elements
  const mediaEls = document.querySelectorAll("video, audio");
  for (const el of mediaEls) {
    const isVideo = el.tagName === "VIDEO";
    const quality = isVideo && el.videoHeight > 0 ? `${el.videoHeight}p` : "";
    if (isHttpUrl(el.currentSrc)) {
      push({
        url: el.currentSrc,
        title: pageTitle,
        quality,
        format: guessFormat(el.currentSrc, ""),
        kind: isVideo ? "video" : "audio",
      });
    } else if (isHttpUrl(el.src)) {
      push({
        url: el.src,
        title: pageTitle,
        quality,
        format: guessFormat(el.src, ""),
        kind: isVideo ? "video" : "audio",
      });
    }
    for (const src of el.querySelectorAll("source")) {
      if (isHttpUrl(src.src)) {
        push({
          url: src.src,
          title: pageTitle,
          quality,
          mime: src.type || "",
          format: guessFormat(src.src, src.type || ""),
          kind: isVideo ? "video" : "audio",
        });
      }
    }
  }

  // 3. OpenGraph video meta tags
  const ogSelectors = [
    'meta[property="og:video:secure_url"]',
    'meta[property="og:video"]',
    'meta[name="twitter:player:stream"]',
  ];
  for (const sel of ogSelectors) {
    for (const meta of document.querySelectorAll(sel)) {
      const content = meta.getAttribute("content");
      if (isHttpUrl(content)) {
        push({
          url: content,
          title: pageTitle,
          format: guessFormat(content, ""),
          kind: "video",
        });
      }
    }
  }

  // 4. JSON-LD VideoObject contentUrl
  for (const script of document.querySelectorAll(
    'script[type="application/ld+json"]'
  )) {
    try {
      const data = JSON.parse(script.textContent || "");
      const list = Array.isArray(data) ? data : [data];
      for (const obj of list) {
        if (obj && isHttpUrl(obj.contentUrl)) {
          push({
            url: obj.contentUrl,
            title: cleanTitle(obj.name || pageTitle),
            format: guessFormat(obj.contentUrl, obj.encodingFormat || ""),
            kind: "video",
          });
        }
      }
    } catch {
      // ignore invalid JSON-LD
    }
  }

  // 5. Embedded player manifests in inline scripts
  for (const script of document.querySelectorAll("script:not([src])")) {
    const text = script.textContent || "";
    if (!text || text.length > 500_000) continue;

    const biliIdx = text.indexOf("window.__playinfo__=");
    if (biliIdx >= 0) {
      try {
        const jsonText = text
          .slice(biliIdx + "window.__playinfo__=".length)
          .trim()
          .replace(/;$/, "");
        const info = JSON.parse(jsonText);
        const durl = info?.data?.durl;
        if (Array.isArray(durl) && isHttpUrl(durl[0]?.url)) {
          push({
            url: durl[0].url,
            title: pageTitle,
            filename: `${pageTitle}.mp4`,
            format: "MP4",
            size: Number(durl[0].size || 0),
            kind: "video",
          });
        }
        const dashVideos = info?.data?.dash?.video;
        const durationSec = Number(info?.data?.timelength || 0) / 1000;
        if (Array.isArray(dashVideos) && dashVideos.length > 0) {
          const top = dashVideos[0];
          const url = top.baseUrl || top.base_url;
          if (isHttpUrl(url)) {
            const estSize =
              top.bandwidth && durationSec > 0
                ? Math.round((Number(top.bandwidth) * durationSec) / 8)
                : 0;
            push({
              url,
              title: pageTitle,
              filename: `${pageTitle}.mp4`,
              format: "MP4",
              quality: top.height ? `${top.height}p` : "",
              size: estSize,
              kind: "video",
            });
          }
        }
      } catch {
        // ignore parse errors
      }
    }

    const m3u8Matches = text.match(/https?:\/\/[^\s"'<>\\]+\.m3u8[^\s"'<>\\]*/gi);
    if (m3u8Matches) {
      for (const raw of m3u8Matches.slice(0, 6)) {
        const url = raw.replace(/\\\//g, "/").replace(/\\u0026/g, "&");
        push({ url, title: pageTitle, format: "HLS", kind: "hls" });
      }
    }
  }

  return results;
}

// --- Floating frosted Carbon video overlay (Shadow DOM closed) ---
const CARBON_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
  <polygon points="12,6.36 16.884,9.18 16.884,14.82 12,17.64 7.116,14.82 7.116,9.18" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"/>
  <line x1="12" y1="6.36" x2="12" y2="2.04" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
  <line x1="16.884" y1="9.18" x2="20.626" y2="7.02" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
  <line x1="16.884" y1="14.82" x2="20.626" y2="16.98" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
  <line x1="12" y1="17.64" x2="12" y2="21.96" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
  <line x1="7.116" y1="14.82" x2="3.374" y2="16.98" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
  <line x1="7.116" y1="9.18" x2="3.374" y2="7.02" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
  <circle cx="12" cy="6.36" r="1.45" fill="currentColor"/>
  <circle cx="16.884" cy="9.18" r="1.45" fill="currentColor"/>
  <circle cx="16.884" cy="14.82" r="1.45" fill="currentColor"/>
  <circle cx="12" cy="17.64" r="1.45" fill="currentColor"/>
  <circle cx="7.116" cy="14.82" r="1.45" fill="currentColor"/>
  <circle cx="7.116" cy="9.18" r="1.45" fill="currentColor"/>
  <circle cx="12" cy="2.04" r="1.05" fill="currentColor"/>
  <circle cx="20.626" cy="7.02" r="1.05" fill="currentColor"/>
  <circle cx="20.626" cy="16.98" r="1.05" fill="currentColor"/>
  <circle cx="12" cy="21.96" r="1.05" fill="currentColor"/>
  <circle cx="3.374" cy="16.98" r="1.05" fill="currentColor"/>
  <circle cx="3.374" cy="7.02" r="1.05" fill="currentColor"/>
</svg>`;

let overlayHost = null;
let overlayRoot = null;
let pillEl = null;
let mainBtn = null;
let labelEl = null;
let dropBtn = null;
let menuEl = null;

let activeVideo = null;
let hoverOverlay = false;
let menuOpen = false;
let dismissed = false;
let invalidated = false;
let captureEnabled = true;
let hideTimer = null;
let rafId = null;
let feedbackTimer = null;
let cachedStreams = [];

function isContextValid() {
  try {
    return (
      !invalidated &&
      typeof chrome !== "undefined" &&
      Boolean(chrome.runtime && chrome.runtime.id)
    );
  } catch {
    return false;
  }
}

function teardown() {
  if (invalidated) return;
  invalidated = true;
  dismissed = true;
  clearHideTimer();
  if (feedbackTimer) {
    clearTimeout(feedbackTimer);
    feedbackTimer = null;
  }
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
  try {
    overlayHost?.remove();
  } catch {
    // ignore
  }
  overlayHost = null;
  overlayRoot = null;
  pillEl = null;
  mainBtn = null;
  labelEl = null;
  dropBtn = null;
  menuEl = null;
  activeVideo = null;
  cachedStreams = [];
  hoverOverlay = false;
  menuOpen = false;

  document.removeEventListener("pointermove", onPointerMove);
  document.removeEventListener("fullscreenchange", onFullscreenChange);
  document.removeEventListener("click", onDocumentClick);
  window.removeEventListener("scroll", queueReposition, { capture: true });
  window.removeEventListener("resize", queueReposition);

  try {
    chrome.storage?.onChanged?.removeListener(onStorageChanged);
  } catch {
    // ignore invalidated context
  }
  try {
    chrome.runtime?.onMessage?.removeListener(onRuntimeMessage);
  } catch {
    // ignore invalidated context
  }

  if (globalThis.__carbonContentTeardown === teardown) {
    delete globalThis.__carbonContentTeardown;
  }
}

globalThis.__carbonContentTeardown = teardown;

function safeSendMessage(payload) {
  return new Promise((resolve) => {
    if (!isContextValid()) {
      teardown();
      resolve(null);
      return;
    }
    try {
      chrome.runtime.sendMessage(payload, (resp) => {
        try {
          if (chrome.runtime.lastError) {
            if (!isContextValid()) teardown();
            resolve(null);
            return;
          }
          resolve(resp ?? null);
        } catch {
          teardown();
          resolve(null);
        }
      });
    } catch {
      teardown();
      resolve(null);
    }
  });
}

function onStorageChanged(changes, area) {
  if (!isContextValid()) {
    teardown();
    return;
  }
  if (area === "local" && changes.enabled) {
    captureEnabled = changes.enabled.newValue !== false;
    if (!captureEnabled) hideOverlay(true);
  }
}

if (isContextValid()) {
  try {
    chrome.storage.local.get({ enabled: true }, (d) => {
      try {
        if (chrome.runtime.lastError) {
          if (!isContextValid()) teardown();
          return;
        }
        captureEnabled = d?.enabled !== false;
      } catch {
        teardown();
      }
    });
  } catch {
    teardown();
  }
  try {
    chrome.storage.onChanged.addListener(onStorageChanged);
  } catch {
    teardown();
  }
}

function ensureOverlay() {
  if (!isContextValid()) {
    teardown();
    return false;
  }
  if (overlayHost) return true;

  overlayHost = document.createElement("div");
  overlayHost.dataset.carbonOverlay = "1";
  overlayHost.style.cssText =
    "position:fixed;top:0;left:0;z-index:2147483647;pointer-events:none;";

  overlayRoot = overlayHost.attachShadow({ mode: "closed" });

  const style = document.createElement("style");
  style.textContent = `
    :host { all: initial; }
    .wrap {
      position: fixed;
      top: 0;
      right: 0;
      left: auto;
      display: none;
      pointer-events: auto;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", "PingFang SC", "Microsoft YaHei UI", sans-serif;
      user-select: none;
      opacity: 0;
      transform: translateY(-3px);
      transition: opacity 150ms ease, transform 150ms ease;
    }
    .wrap.show {
      display: block;
      opacity: 1;
      transform: translateY(0);
    }
    .pill {
      display: flex;
      align-items: center;
      height: 30px;
      border-radius: 8px;
      background: rgba(255, 255, 255, 0.88);
      color: #18181b;
      border: 1px solid rgba(0, 0, 0, 0.08);
      backdrop-filter: blur(16px);
      -webkit-backdrop-filter: blur(16px);
      box-shadow: 0 4px 16px rgba(0, 0, 0, 0.14), 0 1px 2px rgba(0, 0, 0, 0.06);
      overflow: hidden;
    }
    .btn {
      display: flex;
      align-items: center;
      gap: 6px;
      height: 100%;
      padding: 0 10px;
      border: none;
      background: transparent;
      color: inherit;
      font: inherit;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      white-space: nowrap;
      transition: background-color 110ms ease;
    }
    .btn:hover { background: rgba(0, 0, 0, 0.05); }
    .btn.ok { color: #16a34a; }
    .btn:focus, .icon-act:focus, .item:focus, button:focus-visible { outline: none; }
    .icon-act {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 24px;
      height: 100%;
      padding: 0;
      border: none;
      border-left: 1px solid rgba(0, 0, 0, 0.07);
      background: transparent;
      color: #71717a;
      cursor: pointer;
      transition: background-color 110ms ease, color 110ms ease;
    }
    .icon-act:hover { background: rgba(0, 0, 0, 0.05); color: #18181b; }
    .close-act {
      width: 0;
      border-left: none;
      overflow: hidden;
      opacity: 0;
      transition: width 120ms ease, opacity 120ms ease;
    }
    .pill:hover .close-act {
      width: 24px;
      opacity: 1;
      border-left: 1px solid rgba(0, 0, 0, 0.07);
    }
    .menu {
      position: absolute;
      top: 36px;
      right: 0;
      left: auto;
      z-index: 2;
      display: none;
      flex-direction: column;
      min-width: 196px;
      max-width: 260px;
      max-height: 220px;
      overflow-y: auto;
      padding: 4px;
      border-radius: 10px;
      background: rgba(255, 255, 255, 0.94);
      color: #18181b;
      border: 1px solid rgba(0, 0, 0, 0.08);
      backdrop-filter: blur(18px);
      box-shadow: 0 10px 28px rgba(0, 0, 0, 0.16);
    }
    .menu.open { display: flex; }
    .menu.flip-up { top: auto; bottom: 36px; }
    .menu.flip-left { right: auto; left: 0; }
    .item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 6px 8px;
      border: none;
      border-radius: 6px;
      background: transparent;
      color: inherit;
      font: inherit;
      font-size: 11.5px;
      cursor: pointer;
      text-align: left;
    }
    .item:hover { background: rgba(0, 122, 255, 0.1); }
    .tag {
      display: inline-flex;
      align-items: center;
      padding: 1px 5px;
      border-radius: 4px;
      background: rgba(0, 0, 0, 0.06);
      font-size: 10px;
      font-weight: 600;
      flex-shrink: 0;
    }
    .sz {
      color: #71717a;
      font-size: 10.5px;
      font-variant-numeric: tabular-nums;
      flex-shrink: 0;
    }
    .title {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    @media (prefers-color-scheme: dark) {
      .pill {
        background: rgba(28, 28, 30, 0.86);
        color: #f2f2f4;
        border-color: rgba(255, 255, 255, 0.12);
        box-shadow: 0 4px 16px rgba(0, 0, 0, 0.42);
      }
      .btn:hover { background: rgba(255, 255, 255, 0.08); }
      .btn.ok { color: #30d158; }
      .icon-act { border-left-color: rgba(255, 255, 255, 0.1); color: #98989d; }
      .icon-act:hover { background: rgba(255, 255, 255, 0.08); color: #f2f2f4; }
      .pill:hover .close-act { border-left-color: rgba(255, 255, 255, 0.1); }
      .menu {
        background: rgba(28, 28, 30, 0.94);
        color: #f2f2f4;
        border-color: rgba(255, 255, 255, 0.12);
        box-shadow: 0 12px 32px rgba(0, 0, 0, 0.55);
      }
      .item:hover { background: rgba(10, 132, 255, 0.18); }
      .tag { background: rgba(255, 255, 255, 0.12); }
      .sz { color: #98989d; }
    }
  `;

  pillEl = document.createElement("div");
  pillEl.className = "wrap";

  const bar = document.createElement("div");
  bar.className = "pill";

  mainBtn = document.createElement("button");
  mainBtn.type = "button";
  mainBtn.className = "btn";
  mainBtn.innerHTML = `${CARBON_SVG}<span class="lbl">${TEXT.dl}</span>`;
  labelEl = mainBtn.querySelector(".lbl");

  dropBtn = document.createElement("button");
  dropBtn.type = "button";
  dropBtn.className = "icon-act";
  dropBtn.style.display = "none";
  dropBtn.innerHTML = `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>`;

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "icon-act close-act";
  closeBtn.title = TEXT.close;
  closeBtn.innerHTML = `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>`;

  menuEl = document.createElement("div");
  menuEl.className = "menu";

  bar.appendChild(mainBtn);
  bar.appendChild(dropBtn);
  bar.appendChild(closeBtn);
  pillEl.appendChild(bar);
  pillEl.appendChild(menuEl);

  overlayRoot.appendChild(style);
  overlayRoot.appendChild(pillEl);
  document.documentElement.appendChild(overlayHost);

  pillEl.addEventListener("pointerenter", () => {
    hoverOverlay = true;
    clearHideTimer();
  });
  pillEl.addEventListener("pointerleave", () => {
    hoverOverlay = false;
    if (!menuOpen) scheduleHide();
  });

  mainBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    e.preventDefault();
    if (!isContextValid()) {
      teardown();
      return;
    }
    if (cachedStreams.length > 0) {
      grabItem(cachedStreams[0]);
    } else {
      void collectStreams().then((list) => {
        if (!invalidated && list.length > 0) grabItem(list[0]);
      });
    }
  });

  dropBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    e.preventDefault();
    if (!isContextValid()) {
      teardown();
      return;
    }
    menuOpen = !menuOpen;
    menuEl?.classList.toggle("open", menuOpen);
    if (menuOpen) {
      void collectStreams().then((list) => {
        if (!invalidated) renderMenu(list);
      });
    }
  });

  closeBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    e.preventDefault();
    dismissed = true;
    hideOverlay(true);
  });

  return true;
}

function grabItem(item) {
  void safeSendMessage({ type: "grabMedia", item }).then((resp) => {
    if (invalidated) return;
    if (resp?.ok && mainBtn && labelEl) {
      menuOpen = false;
      menuEl?.classList.remove("open");
      mainBtn.classList.add("ok");
      labelEl.textContent = TEXT.added;
      if (feedbackTimer) clearTimeout(feedbackTimer);
      feedbackTimer = setTimeout(() => {
        mainBtn?.classList.remove("ok");
        if (labelEl) labelEl.textContent = TEXT.dl;
      }, 1800);
    }
  });
}

function renderMenu(items) {
  if (!menuEl) return;
  menuEl.innerHTML = "";
  for (const item of items) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "item";

    const tag = document.createElement("span");
    tag.className = "tag";
    tag.textContent = item.quality ? `${item.format} ${item.quality}` : item.format;

    const title = document.createElement("span");
    title.className = "title";
    title.textContent = item.title || item.filename || item.format;

    btn.appendChild(tag);
    btn.appendChild(title);

    if (item.size > 0) {
      const sz = document.createElement("span");
      sz.className = "sz";
      sz.textContent = formatBytes(item.size);
      btn.appendChild(sz);
    }

    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      e.preventDefault();
      grabItem(item);
    });
    menuEl.appendChild(btn);
  }
}

async function collectStreams() {
  try {
    if (!isContextValid()) {
      teardown();
      return [];
    }
    const merged = new Map();
    const domItems = scanPageMedia();
    for (const it of domItems) merged.set(it.url, it);

    const sniffResp = await safeSendMessage({ type: "getSelfTabMedia" });
    if (invalidated) return [];
    const sniffed = sniffResp?.items || [];
    for (const it of sniffed) {
      if (!merged.has(it.url)) merged.set(it.url, it);
    }

    cachedStreams = Array.from(merged.values());
    if (dropBtn) {
      dropBtn.style.display = cachedStreams.length > 1 ? "flex" : "none";
    }

    // Probe missing sizes asynchronously in background so dropdown shows file sizes
    const missing = cachedStreams.filter((it) => !it.size && it.kind !== "page" && it.kind !== "hls");
    if (missing.length > 0) {
      void safeSendMessage({
        type: "probeMediaSizes",
        items: missing.map((it) => ({ url: it.url, referrer: it.referrer })),
      }).then((resp) => {
        if (invalidated) return;
        const sizes = resp?.sizes;
        if (!sizes) return;
        let changed = false;
        for (const it of cachedStreams) {
          if (!it.size && sizes[it.url] > 0) {
            it.size = sizes[it.url];
            changed = true;
          }
        }
        if (changed && menuOpen) {
          renderMenu(cachedStreams);
        }
      });
    }
    return cachedStreams;
  } catch {
    return [];
  }
}

function clearHideTimer() {
  if (hideTimer) {
    clearTimeout(hideTimer);
    hideTimer = null;
  }
}

function scheduleHide() {
  clearHideTimer();
  hideTimer = setTimeout(() => {
    if (!hoverOverlay && !menuOpen) hideOverlay(false);
  }, 350);
}

function hideOverlay(immediate) {
  clearHideTimer();
  menuOpen = false;
  menuEl?.classList.remove("open");
  if (pillEl) {
    pillEl.classList.remove("show");
  }
  if (immediate) activeVideo = null;
}

function positionOverlay() {
  rafId = null;
  if (!isContextValid()) {
    teardown();
    return;
  }
  if (!pillEl || !activeVideo || dismissed || !captureEnabled || document.fullscreenElement) {
    hideOverlay(false);
    return;
  }
  const rect = activeVideo.getBoundingClientRect();
  if (
    rect.width < 260 ||
    rect.height < 150 ||
    rect.bottom < 40 ||
    rect.top > window.innerHeight - 40
  ) {
    hideOverlay(false);
    return;
  }
  const top = Math.max(8, Math.min(window.innerHeight - 42, rect.top + 10));
  const right = Math.max(8, Math.min(window.innerWidth - 130, window.innerWidth - rect.right + 10));
  pillEl.style.top = `${Math.round(top)}px`;
  pillEl.style.right = `${Math.round(right)}px`;
  pillEl.style.left = "auto";
  if (menuEl) {
    menuEl.classList.toggle("flip-up", top + 260 > window.innerHeight);
    menuEl.classList.toggle("flip-left", window.innerWidth - right < 270);
  }
}

function showForVideo(video) {
  if (!isContextValid()) {
    teardown();
    return;
  }
  if (dismissed || !captureEnabled || document.fullscreenElement) return;
  const rect = video.getBoundingClientRect();
  if (rect.width < 260 || rect.height < 150) return;

  if (!ensureOverlay()) return;
  clearHideTimer();
  activeVideo = video;
  pillEl.classList.add("show");
  positionOverlay();
  void collectStreams();
}

function findVideoUnderPoint(x, y) {
  const videos = document.querySelectorAll("video");
  for (const v of videos) {
    const r = v.getBoundingClientRect();
    if (r.width >= 260 && r.height >= 150 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
      return v;
    }
  }
  return null;
}

let lastMoveCheck = 0;
function onPointerMove(e) {
  if (!isContextValid()) {
    teardown();
    return;
  }
  if (dismissed || !captureEnabled || hoverOverlay || menuOpen) return;
  const now = performance.now();
  if (now - lastMoveCheck < 80) return;
  lastMoveCheck = now;

  const hit = findVideoUnderPoint(e.clientX, e.clientY);
  if (hit) {
    if (hit !== activeVideo || !pillEl?.classList.contains("show")) {
      showForVideo(hit);
    }
  } else if (activeVideo) {
    scheduleHide();
  }
}

function queueReposition() {
  if (!isContextValid()) {
    teardown();
    return;
  }
  if (!activeVideo || rafId !== null) return;
  rafId = requestAnimationFrame(positionOverlay);
}

function onFullscreenChange() {
  if (document.fullscreenElement) hideOverlay(false);
}

function onDocumentClick() {
  if (menuOpen && menuEl) {
    menuOpen = false;
    menuEl.classList.remove("open");
  }
}

function onRuntimeMessage(msg, _sender, sendResponse) {
  if (!isContextValid()) {
    teardown();
    return false;
  }
  if (msg?.type === "scanPageMedia") {
    try {
      sendResponse({ items: scanPageMedia() });
    } catch {
      sendResponse({ items: [] });
    }
    return true;
  }
  if (msg?.type === "mediaSniffed" && activeVideo) {
    void collectStreams();
  }
  return false;
}

document.addEventListener("pointermove", onPointerMove, { passive: true });
window.addEventListener("scroll", queueReposition, { capture: true, passive: true });
window.addEventListener("resize", queueReposition, { passive: true });
document.addEventListener("fullscreenchange", onFullscreenChange);
document.addEventListener("click", onDocumentClick);

if (isContextValid()) {
  try {
    chrome.runtime.onMessage.addListener(onRuntimeMessage);
  } catch {
    teardown();
  }
}
})();

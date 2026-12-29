const BRIDGE_BASE = "http://127.0.0.1:17890";
const CLIENT_HEADER = { "X-Carbon-Client": "extension" };
const MIN_CAPTURE_SIZE = 256 * 1024;
const SKIP_EXTENSIONS = /\.(crx|html?|mhtml?|xhtml)$/i;
const MEDIA_EXTENSIONS = /\.(mp4|webm|m4v|mov|flv|mkv|mp3|m4a|aac|ogg|opus|m3u8|mpd)(\?|#|$)/i;
const MENU_ID = "carbon-download";
const MAX_MEDIA_PER_TAB = 40;

const tabMedia = new Map();
const reqReferrers = new Map();
const sizeCache = new Map();
const MAX_SIZE_CACHE = 200;

function extractOrigin(ref) {
  if (!ref) return "";
  try {
    return new URL(ref).origin;
  } catch {
    return "";
  }
}

function parseContentRangeTotal(val) {
  if (!val || typeof val !== "string") return 0;
  const slash = val.lastIndexOf("/");
  if (slash < 0) return 0;
  const part = val.slice(slash + 1).trim();
  if (!part || part === "*") return 0;
  const n = parseInt(part, 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

async function probeUrlSize(url, referrer) {
  if (!url || !/^https?:\/\//i.test(url)) return 0;
  if (sizeCache.has(url)) return sizeCache.get(url);

  let found = 0;
  const headers = {};
  if (referrer && /^https?:\/\//i.test(referrer)) {
    // Note: browsers disallow setting Referer manually in fetch; credentials carry cookies
  }

  const tryFetch = async (opts) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1600);
    try {
      const resp = await fetch(url, {
        ...opts,
        signal: controller.signal,
        credentials: "include",
        headers: { ...headers, ...(opts.headers || {}) },
      });
      const cr = parseContentRangeTotal(resp.headers.get("content-range"));
      if (cr > 0) return cr;
      const cl = parseInt(resp.headers.get("content-length") || "0", 10);
      if (Number.isFinite(cl) && cl > 0) return cl;
      return 0;
    } catch {
      return 0;
    } finally {
      clearTimeout(timer);
    }
  };

  found = await tryFetch({ method: "HEAD" });
  if (found <= 0) {
    found = await tryFetch({
      method: "GET",
      headers: { Range: "bytes=0-0" },
    });
  }

  if (found > 0) {
    if (sizeCache.size >= MAX_SIZE_CACHE) {
      const firstKey = sizeCache.keys().next().value;
      sizeCache.delete(firstKey);
    }
    sizeCache.set(url, found);
  }
  return found;
}

function getTabMap(tabId) {
  let m = tabMedia.get(tabId);
  if (!m) {
    m = new Map();
    tabMedia.set(tabId, m);
  }
  return m;
}

function formatFromUrlOrMime(url, mime) {
  const path = (url || "").split(/[?#]/)[0].toLowerCase();
  const lm = (mime || "").toLowerCase();
  if (path.endsWith(".m3u8") || lm.includes("mpegurl")) return "HLS";
  if (path.endsWith(".mpd") || lm.includes("dash+xml")) return "DASH";
  if (path.endsWith(".webm") || lm.includes("webm")) return "WEBM";
  if (path.endsWith(".mkv") || lm.includes("matroska")) return "MKV";
  if (path.endsWith(".mov") || lm.includes("quicktime")) return "MOV";
  if (path.endsWith(".flv")) return "FLV";
  if (path.endsWith(".mp3") || lm.includes("audio/mpeg")) return "MP3";
  if (path.endsWith(".m4a") || lm.includes("audio/mp4")) return "M4A";
  if (path.endsWith(".m4v")) return "M4V";
  return "MP4";
}

function filenameFromUrl(url, fallbackExt) {
  try {
    const parsed = new URL(url);
    const seg = parsed.pathname.split("/").filter(Boolean).pop();
    if (seg) {
      return decodeURIComponent(seg);
    }
  } catch {
    // ignore
  }
  return `media.${fallbackExt || "mp4"}`;
}

async function fetchWithTimeout(path, options = {}, timeoutMs = 1000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(`${BRIDGE_BASE}${path}`, {
      ...options,
      signal: controller.signal,
      headers: {
        ...CLIENT_HEADER,
        ...(options.headers || {}),
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

async function isCaptureEnabled() {
  const data = await chrome.storage.local.get({ enabled: true });
  return data.enabled !== false;
}

async function getCookieHeader(url) {
  try {
    const cookies = await chrome.cookies.getAll({ url });
    if (!cookies || cookies.length === 0) return "";
    return cookies.map((c) => `${c.name}=${c.value}`).join("; ");
  } catch {
    return "";
  }
}

async function sendToCarbon({ url, filename, referrer, mime, fileSize }) {
  const cookies = await getCookieHeader(url);
  const origin = extractOrigin(referrer);
  const resp = await fetchWithTimeout(
    "/v1/downloads",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url,
        filename: filename || undefined,
        referrer: referrer || undefined,
        cookies: cookies || undefined,
        userAgent: navigator.userAgent,
        origin: origin || undefined,
        acceptLanguage: navigator.language || undefined,
        mime: mime || undefined,
        fileSize: typeof fileSize === "number" && fileSize > 0 ? fileSize : undefined,
      }),
    },
    2000
  );
  return resp.ok;
}

function safeRespond(sendResponse, payload) {
  try {
    sendResponse(payload);
  } catch {
    // ignore closed message port
  }
}

async function reinjectContentScripts() {
  if (!chrome.scripting?.executeScript) return;
  let tabs = [];
  try {
    tabs = await chrome.tabs.query({ url: ["http://*/*", "https://*/*"] });
  } catch {
    return;
  }
  for (const tab of tabs) {
    if (!tab.id || tab.discarded || !tab.url) continue;
    const u = tab.url.toLowerCase();
    if (
      u.includes("chromewebstore.google.com") ||
      u.includes("chrome.google.com/webstore") ||
      u.includes("microsoftedge.microsoft.com/addons")
    ) {
      continue;
    }
    chrome.scripting
      .executeScript({ target: { tabId: tab.id }, files: ["content.js"] })
      .catch(() => {});
  }
}

async function refreshBadge() {
  try {
    const resp = await fetchWithTimeout("/v1/ping", { method: "GET" }, 800);
    if (!resp.ok) {
      await chrome.action.setBadgeText({ text: "" });
      return;
    }
    const data = await resp.json();
    const count = Number(data.activeCount || 0);
    await chrome.action.setBadgeBackgroundColor({ color: "#007AFF" });
    await chrome.action.setBadgeText({ text: count > 0 ? String(count) : "" });
  } catch {
    try {
      await chrome.action.setBadgeText({ text: "" });
    } catch {
      // ignore
    }
  }
}

function setupContextMenu() {
  chrome.contextMenus.removeAll(() => {
    void chrome.runtime.lastError;
    const isZh = (chrome.i18n.getUILanguage?.() || "").toLowerCase().startsWith("zh");
    chrome.contextMenus.create(
      {
        id: MENU_ID,
        title: isZh ? "使用 Carbon 下载" : "Download with Carbon",
        contexts: ["link", "video", "audio", "image"],
      },
      () => {
        void chrome.runtime.lastError;
      }
    );
  });
}

// Media sniffing via webRequest
chrome.webRequest.onBeforeSendHeaders.addListener(
  (details) => {
    if (details.tabId < 0 || !details.requestHeaders) return;
    const ref = details.requestHeaders.find(
      (h) => h.name.toLowerCase() === "referer"
    );
    if (ref?.value) {
      reqReferrers.set(details.requestId, ref.value);
      if (reqReferrers.size > 400) {
        const firstKey = reqReferrers.keys().next().value;
        reqReferrers.delete(firstKey);
      }
    }
  },
  { urls: ["<all_urls>"] },
  ["requestHeaders", "extraHeaders"]
);

chrome.webRequest.onResponseStarted.addListener(
  (details) => {
    if (details.tabId < 0 || !/^https?:\/\//i.test(details.url)) return;
    if (details.url.startsWith(BRIDGE_BASE)) return;

    const headers = details.responseHeaders || [];
    let mime = "";
    let size = 0;
    let rangeTotal = 0;
    for (const h of headers) {
      const name = h.name.toLowerCase();
      if (name === "content-type") mime = (h.value || "").toLowerCase();
      else if (name === "content-length") size = parseInt(h.value || "0", 10) || 0;
      else if (name === "content-range") rangeTotal = parseContentRangeTotal(h.value);
    }
    const effectiveSize = rangeTotal > 0 ? rangeTotal : size;

    const isManifest =
      mime.includes("mpegurl") ||
      mime.includes("dash+xml") ||
      /\.(m3u8|mpd)(\?|#|$)/i.test(details.url);
    const isMediaMime =
      mime.startsWith("video/") ||
      mime.startsWith("audio/") ||
      (MEDIA_EXTENSIONS.test(details.url) && !mime.includes("text/html"));

    if (!isManifest && !isMediaMime) return;
    // Skip tiny audio effects or tracking clips
    if (!isManifest && effectiveSize > 0 && effectiveSize < MIN_CAPTURE_SIZE) return;
    // Skip individual TS/M4S segment fragments unless they look like a full stream (>2 MB)
    if (/\.(ts|m4s)(\?|#|$)/i.test(details.url) && !isManifest && effectiveSize < 2 * 1024 * 1024) return;

    const map = getTabMap(details.tabId);
    if (!map.has(details.url) && map.size >= MAX_MEDIA_PER_TAB) {
      const oldest = map.keys().next().value;
      map.delete(oldest);
    }

    const format = formatFromUrlOrMime(details.url, mime);
    const ext = format === "HLS" ? "ts" : format.toLowerCase();
    const referrer = reqReferrers.get(details.requestId) || details.initiator || "";
    reqReferrers.delete(details.requestId);

    map.set(details.url, {
      url: details.url,
      title: filenameFromUrl(details.url, ext),
      filename: filenameFromUrl(details.url, ext),
      format,
      quality: "",
      size: effectiveSize,
      mime,
      referrer,
      kind: isManifest ? "hls" : "media",
    });

    try {
      chrome.tabs.sendMessage(
        details.tabId,
        { type: "mediaSniffed", count: map.size },
        () => {
          void chrome.runtime.lastError;
        }
      );
    } catch {
      // ignore tabs without active content script
    }
  },
  { urls: ["<all_urls>"] },
  ["responseHeaders"]
);

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === "loading" && changeInfo.url) {
    tabMedia.delete(tabId);
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  tabMedia.delete(tabId);
});

chrome.runtime.onInstalled.addListener(() => {
  setupContextMenu();
  chrome.alarms.create("carbon-heartbeat", { periodInMinutes: 0.5 });
  void refreshBadge();
  void reinjectContentScripts();
});

chrome.runtime.onStartup.addListener(() => {
  setupContextMenu();
  chrome.alarms.create("carbon-heartbeat", { periodInMinutes: 0.5 });
  void refreshBadge();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "carbon-heartbeat") {
    void refreshBadge();
  }
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== MENU_ID) return;
  const targetUrl = info.linkUrl || info.srcUrl;
  if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) return;
  void sendToCarbon({
    url: targetUrl,
    referrer: tab?.url || info.pageUrl,
  })
    .then(() => refreshBadge())
    .catch(() => {});
});

chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
  const url = item.finalUrl || item.url;
  if (!url || !/^https?:\/\//i.test(url)) {
    suggest();
    return;
  }

  const filename = item.filename || "";
  if (SKIP_EXTENSIONS.test(filename) || SKIP_EXTENSIONS.test(url.split("?")[0])) {
    suggest();
    return;
  }

  if (typeof item.fileSize === "number" && item.fileSize > 0 && item.fileSize < MIN_CAPTURE_SIZE) {
    suggest();
    return;
  }

  (async () => {
    try {
      const enabled = await isCaptureEnabled();
      if (!enabled) {
        suggest();
        return;
      }

      const accepted = await sendToCarbon({
        url,
        filename: filename || undefined,
        referrer: item.referrer || undefined,
        mime: item.mime || undefined,
        fileSize: item.fileSize,
      });

      if (accepted) {
        chrome.downloads.cancel(item.id, () => {
          void chrome.runtime.lastError;
          chrome.downloads.erase({ id: item.id }, () => {
            void chrome.runtime.lastError;
          });
        });
        void refreshBadge();
      } else {
        suggest();
      }
    } catch {
      suggest();
    }
  })();

  return true;
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === "refresh") {
    void refreshBadge()
      .then(() => safeRespond(sendResponse, { ok: true }))
      .catch(() => safeRespond(sendResponse, { ok: false }));
    return true;
  }
  if (msg?.type === "getSelfTabMedia") {
    const tabId = sender.tab?.id;
    const items =
      typeof tabId === "number" && tabMedia.has(tabId)
        ? Array.from(tabMedia.get(tabId).values())
        : [];
    safeRespond(sendResponse, { items });
    return true;
  }
  if (msg?.type === "getTabMedia") {
    const tabId = Number(msg.tabId);
    const items = tabMedia.has(tabId) ? Array.from(tabMedia.get(tabId).values()) : [];
    safeRespond(sendResponse, { items });
    return true;
  }
  if (msg?.type === "probeMediaSizes" && Array.isArray(msg.items)) {
    const targets = msg.items.slice(0, 12);
    Promise.all(
      targets.map(async (it) => {
        const size = await probeUrlSize(it.url, it.referrer);
        return [it.url, size];
      })
    )
      .then((pairs) => {
        const sizes = {};
        for (const [u, sz] of pairs) {
          if (sz > 0) sizes[u] = sz;
        }
        safeRespond(sendResponse, { sizes });
      })
      .catch(() => safeRespond(sendResponse, { sizes: {} }));
    return true;
  }
  if (msg?.type === "grabMedia" && msg.item?.url) {
    const it = msg.item;
    void sendToCarbon({
      url: it.url,
      filename: it.filename || undefined,
      referrer: it.referrer || undefined,
      mime: it.mime || undefined,
      fileSize: it.size || undefined,
    })
      .then((ok) => {
        void refreshBadge();
        safeRespond(sendResponse, { ok });
      })
      .catch(() => safeRespond(sendResponse, { ok: false }));
    return true;
  }
  return false;
});

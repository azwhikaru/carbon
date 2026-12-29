const BRIDGE_BASE = "http://127.0.0.1:17890";
const CLIENT_HEADER = { "X-Carbon-Client": "extension" };
const MIN_CAPTURE_SIZE = 256 * 1024;
const SKIP_EXTENSIONS = /\.(crx|html?|mhtml?|xhtml)$/i;
const MENU_ID = "carbon-download";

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
        mime: mime || undefined,
        fileSize: typeof fileSize === "number" && fileSize > 0 ? fileSize : undefined,
      }),
    },
    2000
  );
  return resp.ok;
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
    await chrome.action.setBadgeBackgroundColor({ color: "#18181b" });
    await chrome.action.setBadgeText({ text: count > 0 ? String(count) : "" });
  } catch {
    await chrome.action.setBadgeText({ text: "" });
  }
}

function setupContextMenu() {
  chrome.contextMenus.removeAll(() => {
    const isZh = (chrome.i18n.getUILanguage?.() || "").toLowerCase().startsWith("zh");
    chrome.contextMenus.create({
      id: MENU_ID,
      title: isZh ? "使用 Carbon 下载" : "Download with Carbon",
      contexts: ["link", "video", "audio", "image"],
    });
  });
}

chrome.runtime.onInstalled.addListener(() => {
  setupContextMenu();
  chrome.alarms.create("carbon-heartbeat", { periodInMinutes: 0.5 });
  void refreshBadge();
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
  }).then(() => refreshBadge());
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

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === "refresh") {
    void refreshBadge().then(() => sendResponse({ ok: true }));
    return true;
  }
  return false;
});

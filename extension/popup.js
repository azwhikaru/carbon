const BRIDGE_BASE = "http://127.0.0.1:17890";
const CLIENT_HEADER = { "X-Carbon-Client": "extension" };

const isZh = (chrome.i18n.getUILanguage?.() || navigator.language || "")
  .toLowerCase()
  .startsWith("zh");

const t = isZh
  ? {
      tasks: "下载",
      media: "视频",
      empty: "空闲",
      noMedia: "未检测到视频",
      offline: "未启动",
      download: "下载",
      sent: "已添加",
      paused: "已暂停",
      failed: "失败",
      open: "打开",
    }
  : {
      tasks: "Tasks",
      media: "Media",
      empty: "Idle",
      noMedia: "No media",
      offline: "Offline",
      download: "Get",
      sent: "Added",
      paused: "Paused",
      failed: "Failed",
      open: "Open",
    };

const listEl = document.getElementById("list");
const toggleBtn = document.getElementById("toggle-btn");
const openBtn = document.getElementById("open-btn");
const tabTasksBtn = document.getElementById("tab-tasks");
const tabMediaBtn = document.getElementById("tab-media");
const tabMediaLabel = document.getElementById("tab-media-label");
const mediaCountEl = document.getElementById("media-count");

tabTasksBtn.textContent = t.tasks;
tabMediaLabel.textContent = t.media;
openBtn.title = t.open;

let activeTab = "tasks";
let mediaItems = [];

function isContextValid() {
  try {
    return typeof chrome !== "undefined" && Boolean(chrome.runtime && chrome.runtime.id);
  } catch {
    return false;
  }
}

function safeSendMessage(payload) {
  return new Promise((resolve) => {
    if (!isContextValid()) {
      resolve(null);
      return;
    }
    try {
      chrome.runtime.sendMessage(payload, (resp) => {
        try {
          if (chrome.runtime.lastError) {
            resolve(null);
            return;
          }
          resolve(resp ?? null);
        } catch {
          resolve(null);
        }
      });
    } catch {
      resolve(null);
    }
  });
}

function safeSendTabMessage(tabId, payload) {
  return new Promise((resolve) => {
    if (!isContextValid()) {
      resolve(null);
      return;
    }
    try {
      chrome.tabs.sendMessage(tabId, payload, (resp) => {
        try {
          if (chrome.runtime.lastError) {
            resolve(null);
            return;
          }
          resolve(resp ?? null);
        } catch {
          resolve(null);
        }
      });
    } catch {
      resolve(null);
    }
  });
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

function formatSpeed(bps) {
  if (!bps || bps <= 0) return "0 B/s";
  return `${formatBytes(bps)}/s`;
}

async function fetchJson(path, options = {}, timeoutMs = 800) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(`${BRIDGE_BASE}${path}`, {
      ...options,
      signal: controller.signal,
      headers: { ...CLIENT_HEADER, ...(options.headers || {}) },
    });
    if (!resp.ok) throw new Error("failed");
    return await resp.json();
  } finally {
    clearTimeout(timer);
  }
}

function makeEmpty(label) {
  listEl.innerHTML = "";
  const div = document.createElement("div");
  div.className = "empty";
  div.textContent = label;
  listEl.appendChild(div);
}

function makeControlIcon(isPaused) {
  return isPaused
    ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.14v13.72a1 1 0 0 0 1.5.86l11-6.86a1 1 0 0 0 0-1.72l-11-6.86a1 1 0 0 0-1.5.86z"/></svg>'
    : '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4.2" height="16" rx="1.4"/><rect x="13.8" y="4" width="4.2" height="16" rx="1.4"/></svg>';
}

function renderTasks(tasks) {
  if (!tasks || tasks.length === 0) {
    makeEmpty(t.empty);
    return;
  }

  listEl.innerHTML = "";
  for (const task of tasks.slice(0, 6)) {
    const row = document.createElement("div");
    row.className = "row";

    const main = document.createElement("div");
    main.className = "row-main";

    const top = document.createElement("div");
    top.className = "row-top";

    const name = document.createElement("span");
    name.className = "name";
    name.textContent = task.filename;
    name.title = task.filename;
    top.appendChild(name);

    const metric = document.createElement("span");
    metric.className = "metric";
    if (task.status === "downloading") {
      metric.className = "metric active";
      metric.textContent = formatSpeed(task.speed);
    } else if (task.status === "completed") {
      metric.textContent = formatBytes(task.totalSize ?? task.downloaded);
    } else if (task.status === "paused") {
      metric.textContent = t.paused;
    } else if (task.status === "error") {
      metric.className = "metric error";
      metric.textContent = t.failed;
    }
    top.appendChild(metric);
    main.appendChild(top);

    if (task.status !== "completed") {
      const track = document.createElement("div");
      track.className = "track";
      const fill = document.createElement("div");
      const cls =
        task.status === "paused"
          ? " paused"
          : task.status === "error"
            ? " error"
            : "";
      fill.className = `fill${cls}`;
      const pct =
        task.totalSize && task.totalSize > 0
          ? Math.min(100, Math.round((task.downloaded / task.totalSize) * 100))
          : 0;
      fill.style.width = `${pct}%`;
      track.appendChild(fill);
      main.appendChild(track);

      const sub = document.createElement("div");
      sub.className = "row-sub";
      const dlText = formatBytes(task.downloaded || 0) || "0 B";
      const szText =
        task.totalSize && task.totalSize > 0
          ? `${dlText} / ${formatBytes(task.totalSize)}`
          : dlText;
      const left = document.createElement("span");
      left.className = "metric";
      left.textContent = szText;
      sub.appendChild(left);
      if (task.totalSize && task.totalSize > 0) {
        const right = document.createElement("span");
        right.className = "metric";
        right.textContent = `${pct}%`;
        sub.appendChild(right);
      }
      main.appendChild(sub);
    }

    row.appendChild(main);

    if (
      task.status === "downloading" ||
      task.status === "paused" ||
      task.status === "queued"
    ) {
      const btn = document.createElement("button");
      btn.type = "button";
      const paused = task.status === "paused";
      btn.className = `icon-btn${paused ? " primary" : ""}`;
      btn.innerHTML = makeControlIcon(paused);
      btn.addEventListener("click", async () => {
        const action = paused ? "resume" : "pause";
        try {
          await fetchJson(`/v1/tasks/${encodeURIComponent(task.id)}/${action}`, {
            method: "POST",
          });
          await loadTasks();
        } catch {
          // ignore
        }
      });
      row.appendChild(btn);
    }

    listEl.appendChild(row);
  }
}

function renderMedia() {
  if (!mediaItems || mediaItems.length === 0) {
    makeEmpty(t.noMedia);
    return;
  }

  listEl.innerHTML = "";
  for (const item of mediaItems) {
    const row = document.createElement("div");
    row.className = "row";

    const main = document.createElement("div");
    main.className = "row-main";

    const name = document.createElement("span");
    name.className = "name";
    name.textContent = item.title || item.filename || item.format;
    name.title = item.url;
    main.appendChild(name);

    const meta = document.createElement("div");
    meta.className = "row-meta";

    const tag = document.createElement("span");
    tag.className = "tag";
    tag.textContent = item.quality ? `${item.format} ${item.quality}` : item.format;
    meta.appendChild(tag);

    if (item.size > 0) {
      const sz = document.createElement("span");
      sz.className = "metric";
      sz.textContent = formatBytes(item.size);
      meta.appendChild(sz);
    }

    main.appendChild(meta);
    row.appendChild(main);

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "dl-btn";
    btn.textContent = t.download;
    btn.addEventListener("click", () => {
      btn.disabled = true;
      void safeSendMessage({ type: "grabMedia", item }).then((resp) => {
        if (resp?.ok) {
          btn.textContent = t.sent;
          btn.className = "dl-btn done";
        } else {
          btn.disabled = false;
        }
      });
    });
    row.appendChild(btn);

    listEl.appendChild(row);
  }
}

async function loadTasks() {
  if (activeTab !== "tasks") return;
  try {
    const tasks = await fetchJson("/v1/tasks", { method: "GET" }, 800);
    renderTasks(tasks);
  } catch {
    makeEmpty(t.offline);
  }
}

function updateMediaBadge() {
  if (mediaItems.length > 0) {
    mediaCountEl.textContent = String(mediaItems.length);
    mediaCountEl.classList.remove("hidden");
  } else {
    mediaCountEl.classList.add("hidden");
  }
}

async function scanActiveTabMedia() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) return;

    const merged = new Map();

    // 1. Sniffed network streams from background
    const sniffResp = await safeSendMessage({ type: "getTabMedia", tabId: tab.id });
    const sniffed = sniffResp?.items || [];
    for (const it of sniffed) merged.set(it.url, it);

    // 2. On-demand DOM & player extraction from content script
    const domResp = await safeSendTabMessage(tab.id, { type: "scanPageMedia" });
    const domItems = domResp?.items || [];
    for (const it of domItems) {
      if (!merged.has(it.url)) merged.set(it.url, it);
    }

    mediaItems = Array.from(merged.values());
    updateMediaBadge();
    if (activeTab === "media") {
      renderMedia();
    }

    const missing = mediaItems.filter(
      (it) => !it.size && it.kind !== "page" && it.kind !== "hls"
    );
    if (missing.length > 0) {
      void safeSendMessage({
        type: "probeMediaSizes",
        items: missing.map((it) => ({ url: it.url, referrer: it.referrer })),
      }).then((resp) => {
        const sizes = resp?.sizes;
        if (!sizes) return;
        let changed = false;
        for (const it of mediaItems) {
          if (!it.size && sizes[it.url] > 0) {
            it.size = sizes[it.url];
            changed = true;
          }
        }
        if (changed && activeTab === "media") {
          renderMedia();
        }
      });
    }
  } catch {
    // ignore restricted pages
  }
}

function switchTab(next) {
  activeTab = next;
  tabTasksBtn.classList.toggle("active", next === "tasks");
  tabMediaBtn.classList.toggle("active", next === "media");
  if (next === "tasks") {
    void loadTasks();
  } else {
    renderMedia();
    void scanActiveTabMedia();
  }
}

tabTasksBtn.addEventListener("click", () => switchTab("tasks"));
tabMediaBtn.addEventListener("click", () => switchTab("media"));

if (isContextValid()) {
  try {
    chrome.storage.local.get({ enabled: true }, (data) => {
      try {
        if (chrome.runtime.lastError) return;
        toggleBtn.setAttribute("aria-checked", data?.enabled !== false ? "true" : "false");
      } catch {
        // ignore
      }
    });
  } catch {
    // ignore
  }
}

toggleBtn.addEventListener("click", () => {
  const next = toggleBtn.getAttribute("aria-checked") !== "true";
  toggleBtn.setAttribute("aria-checked", next ? "true" : "false");
  if (!isContextValid()) return;
  try {
    chrome.storage.local.set({ enabled: next }, () => {
      void chrome.runtime.lastError;
    });
  } catch {
    // ignore
  }
});

openBtn.addEventListener("click", async () => {
  try {
    await fetchJson("/v1/window/show", { method: "POST" }, 800);
    window.close();
  } catch {
    // ignore
  }
});

void loadTasks();
void scanActiveTabMedia();
void safeSendMessage({ type: "refresh" });
const poll = setInterval(() => {
  if (activeTab === "tasks") void loadTasks();
}, 1000);
window.addEventListener("pagehide", () => clearInterval(poll));

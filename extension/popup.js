const BRIDGE_BASE = "http://127.0.0.1:17890";
const CLIENT_HEADER = { "X-Carbon-Client": "extension" };

const isZh = (chrome.i18n.getUILanguage?.() || navigator.language || "")
  .toLowerCase()
  .startsWith("zh");

const text = isZh
  ? { idle: "空闲", offline: "未启动", paused: "已暂停", failed: "失败", open: "打开" }
  : { idle: "Idle", offline: "Offline", paused: "Paused", failed: "Failed", open: "Open" };

const listEl = document.getElementById("list");
const toggleBtn = document.getElementById("toggle-btn");
const openBtn = document.getElementById("open-btn");
openBtn.title = text.open;

function formatBytes(bytes) {
  if (bytes === null || bytes === undefined || bytes < 0) return "—";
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
  const dot = document.createElement("span");
  dot.className = "dot";
  div.appendChild(dot);
  div.appendChild(document.createTextNode(label));
  listEl.appendChild(div);
}

function makeControlIcon(isPaused) {
  return isPaused
    ? '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>'
    : '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>';
}

function renderTasks(tasks) {
  if (!tasks || tasks.length === 0) {
    makeEmpty(text.idle);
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

    const metric = document.createElement("span");
    metric.className = "metric";
    if (task.status === "downloading") {
      metric.textContent = formatSpeed(task.speed);
    } else if (task.status === "paused") {
      metric.textContent = text.paused;
    } else if (task.status === "error") {
      metric.textContent = text.failed;
    } else if (task.status === "completed") {
      metric.textContent = formatBytes(task.totalSize ?? task.downloaded);
    } else {
      metric.textContent = "—";
    }

    top.appendChild(name);
    top.appendChild(metric);
    main.appendChild(top);

    if (task.status !== "completed") {
      const track = document.createElement("div");
      track.className = "track";
      const fill = document.createElement("div");
      fill.className = `fill${task.status === "paused" ? " paused" : ""}`;
      const pct =
        task.totalSize && task.totalSize > 0
          ? Math.min(100, Math.round((task.downloaded / task.totalSize) * 100))
          : 0;
      fill.style.width = `${pct}%`;
      track.appendChild(fill);
      main.appendChild(track);
    }

    row.appendChild(main);

    if (task.status === "downloading" || task.status === "paused" || task.status === "queued") {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "icon-btn";
      const paused = task.status === "paused";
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

async function loadTasks() {
  try {
    const tasks = await fetchJson("/v1/tasks", { method: "GET" }, 800);
    renderTasks(tasks);
  } catch {
    makeEmpty(text.offline);
  }
}

chrome.storage.local.get({ enabled: true }, (data) => {
  toggleBtn.setAttribute("aria-checked", data.enabled !== false ? "true" : "false");
});

toggleBtn.addEventListener("click", () => {
  const next = toggleBtn.getAttribute("aria-checked") !== "true";
  toggleBtn.setAttribute("aria-checked", next ? "true" : "false");
  chrome.storage.local.set({ enabled: next });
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
chrome.runtime.sendMessage({ type: "refresh" }, () => {
  void chrome.runtime.lastError;
});
const poll = setInterval(() => void loadTasks(), 1000);
window.addEventListener("unload", () => clearInterval(poll));

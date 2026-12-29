const BRIDGE_BASE = "http://127.0.0.1:17890";
const CLIENT_HEADER = { "X-Carbon-Client": "extension" };

const listEl = document.getElementById("list");
const toggleBtn = document.getElementById("toggle-btn");
const openBtn = document.getElementById("open-btn");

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

function makeEmpty(offline) {
  listEl.innerHTML = "";
  const div = document.createElement("div");
  div.className = "empty";
  if (offline) {
    div.innerHTML =
      '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M5 5l14 14"/></svg>';
  } else {
    const dot = document.createElement("span");
    dot.className = "dot";
    div.appendChild(dot);
  }
  listEl.appendChild(div);
}

function makeControlIcon(isPaused) {
  return isPaused
    ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.14v13.72a1 1 0 0 0 1.5.86l11-6.86a1 1 0 0 0 0-1.72l-11-6.86a1 1 0 0 0-1.5.86z"/></svg>'
    : '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4.2" height="16" rx="1.4"/><rect x="13.8" y="4" width="4.2" height="16" rx="1.4"/></svg>';
}

function renderTasks(tasks) {
  if (!tasks || tasks.length === 0) {
    makeEmpty(false);
    return;
  }

  listEl.innerHTML = "";
  for (const task of tasks.slice(0, 6)) {
    const card = document.createElement("div");
    card.className = "card";

    const main = document.createElement("div");
    main.className = "card-main";

    const top = document.createElement("div");
    top.className = "card-top";

    const name = document.createElement("span");
    name.className = "name";
    name.textContent = task.filename;
    name.title = task.filename;
    top.appendChild(name);

    if (task.status === "downloading") {
      const metric = document.createElement("span");
      metric.className = "metric active";
      metric.textContent = formatSpeed(task.speed);
      top.appendChild(metric);
    } else if (task.status === "completed") {
      const metric = document.createElement("span");
      metric.className = "metric";
      metric.textContent = formatBytes(task.totalSize ?? task.downloaded);
      top.appendChild(metric);
    } else if (task.status === "error") {
      const metric = document.createElement("span");
      metric.className = "metric error";
      metric.innerHTML =
        '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v4m0 4h.01"/></svg>';
      top.appendChild(metric);
    }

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
    }

    card.appendChild(main);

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
      card.appendChild(btn);
    }

    listEl.appendChild(card);
  }
}

async function loadTasks() {
  try {
    const tasks = await fetchJson("/v1/tasks", { method: "GET" }, 800);
    renderTasks(tasks);
  } catch {
    makeEmpty(true);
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

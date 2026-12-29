import { Box, CssBaseline, Snackbar, ThemeProvider } from "@mui/material";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CaptureWindow } from "./components/CaptureWindow";
import { DownloadList } from "./components/DownloadList";
import { HeaderBar } from "./components/HeaderBar";
import { NewTaskDialog } from "./components/NewTaskDialog";
import { SettingsView } from "./components/SettingsView";
import { Sidebar } from "./components/Sidebar";
import { getDict, resolveLang } from "./i18n";
import {
  api,
  onProgress,
  onSettingsUpdated,
  onTasksChanged,
  onTaskUpdated,
} from "./lib/api";
import { expandUrls } from "./lib/batch";
import { createCarbonTheme } from "./theme";
import type {
  AddTaskRequest,
  AppSettings,
  DownloadTask,
  NavView,
} from "./types";

const QUICK_LIMITS = [
  0,
  2 * 1024 * 1024,
  5 * 1024 * 1024,
  10 * 1024 * 1024,
];

interface NewDialogState {
  url?: string;
  filename?: string;
  headers?: Record<string, string>;
}

const DEFAULT_SETTINGS: AppSettings = {
  downloadDir: "",
  segments: 8,
  maxConcurrent: 3,
  speedLimitBps: 0,
  closeToTray: true,
  startMinimized: false,
  autoStart: false,
  confirmBrowserDownloads: false,
  theme: "system",
  language: "auto",
  progressStyle: "bar",
  proxyMode: "system",
  proxyUrl: "",
  proxyUsername: "",
  proxyPassword: "",
  organizeByCategory: true,
  categoryRules: [],
};

function parseRoute() {
  const params = new URLSearchParams(window.location.search);
  const view = params.get("view");
  return {
    isCapture: view === "capture",
    taskId: params.get("task") || undefined,
    confirmId: params.get("confirm") || undefined,
  };
}

export default function App() {
  const route = useMemo(() => parseRoute(), []);
  const searchRef = useRef<HTMLInputElement>(null);

  const [tasks, setTasks] = useState<DownloadTask[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [platform, setPlatform] = useState("windows");
  const [browserConnected, setBrowserConnected] = useState(false);
  const [systemDark, setSystemDark] = useState(() =>
    window.matchMedia("(prefers-color-scheme: dark)").matches
  );

  const [view, setView] = useState<NavView>("all");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [newDialog, setNewDialog] = useState<NewDialogState | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const dict = useMemo(
    () => getDict(resolveLang(settings.language)),
    [settings.language]
  );

  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const listener = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener("change", listener);
    return () => mq.removeEventListener("change", listener);
  }, []);

  useEffect(() => {
    api
      .getSettings()
      .then((s) => setSettings(s))
      .catch(() => {});

    let unlisten: (() => void) | undefined;
    let cancelled = false;
    onSettingsUpdated((next) => setSettings(next))
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  const resolvedMode: "light" | "dark" =
    settings.theme === "system"
      ? systemDark
        ? "dark"
        : "light"
      : settings.theme;

  const muiTheme = useMemo(
    () => createCarbonTheme(resolvedMode),
    [resolvedMode]
  );

  const refreshTasks = useCallback(async () => {
    try {
      const list = await api.listTasks();
      setTasks(list);
    } catch {
      // ignore during startup
    }
  }, []);

  const refreshStatus = useCallback(async () => {
    try {
      const status = await api.getRuntimeStatus();
      setPlatform(status.platform);
      setBrowserConnected(status.browserConnected);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (route.isCapture) return;

    void refreshTasks();
    void refreshStatus();

    const statusTimer = window.setInterval(() => {
      void refreshStatus();
    }, 10_000);

    const unlisteners: (() => void)[] = [];
    let cancelled = false;

    const attach = <T extends () => void>(promise: Promise<T>) => {
      promise
        .then((fn) => {
          if (cancelled) fn();
          else unlisteners.push(fn);
        })
        .catch(() => {});
    };

    attach(
      onProgress((ticks) => {
        if (ticks.length === 0) return;
        const map = new Map(ticks.map((t) => [t.id, t]));
        setTasks((prev) =>
          prev.map((task) => {
            const tick = map.get(task.id);
            if (!tick) return task;
            return {
              ...task,
              downloaded: tick.downloaded,
              totalSize: tick.totalSize,
              speed: tick.speed,
              eta: tick.eta,
              segments: tick.segments,
            };
          })
        );
      })
    );

    attach(
      onTaskUpdated((updated) => {
        setTasks((prev) => {
          const idx = prev.findIndex((t) => t.id === updated.id);
          if (idx === -1) return [updated, ...prev];
          const copy = prev.slice();
          copy[idx] = updated;
          return copy;
        });
      })
    );

    attach(
      onTasksChanged(() => {
        void refreshTasks();
      })
    );

    return () => {
      cancelled = true;
      window.clearInterval(statusTimer);
      for (const fn of unlisteners) fn();
    };
  }, [route.isCapture, refreshTasks, refreshStatus]);

  const { counts, downloadingCount, pausedCount, failedCount, totalSpeed } = useMemo(() => {
    let active = 0;
    let dl = 0;
    let paused = 0;
    let failed = 0;
    let completed = 0;
    let speed = 0;
    for (const t of tasks) {
      if (t.status === "completed") {
        completed++;
      } else {
        active++;
        if (t.status === "downloading" || t.status === "queued") {
          dl++;
          speed += t.speed || 0;
        } else if (t.status === "paused") {
          paused++;
        } else if (t.status === "error") {
          failed++;
        }
      }
    }
    return {
      counts: { all: tasks.length, active, completed },
      downloadingCount: dl,
      pausedCount: paused,
      failedCount: failed,
      totalSpeed: speed,
    };
  }, [tasks]);

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tasks.filter((t) => {
      if (view === "active" && t.status === "completed") return false;
      if (view === "completed" && t.status !== "completed") return false;
      if (
        q &&
        !t.filename.toLowerCase().includes(q) &&
        !t.url.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [tasks, view, search]);

  useEffect(() => {
    if (route.isCapture) return;

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      const mod = e.ctrlKey || e.metaKey;

      if (e.key === "Escape") {
        if (newDialog) setNewDialog(null);
        else if (view === "settings") setView("all");
        else if (search) setSearch("");
        return;
      }

      if (mod && e.key.toLowerCase() === "n") {
        e.preventDefault();
        setNewDialog({});
        return;
      }

      if (mod && e.key.toLowerCase() === "f") {
        e.preventDefault();
        if (view === "settings") setView("all");
        window.setTimeout(() => searchRef.current?.focus(), 0);
        return;
      }

      if (mod && e.key === ",") {
        e.preventDefault();
        setView((v) => (v === "settings" ? "all" : "settings"));
        return;
      }

      if (inInput || newDialog || view === "settings") return;

      if (mod && e.key.toLowerCase() === "v") {
        navigator.clipboard
          .readText()
          .then((text) => {
            if (text && expandUrls(text).length > 0) {
              setNewDialog({ url: text.trim() });
            }
          })
          .catch(() => {});
        return;
      }

      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (filteredTasks.length === 0) return;
        const idx = filteredTasks.findIndex((t) => t.id === selectedId);
        const nextIdx =
          e.key === "ArrowDown"
            ? Math.min(filteredTasks.length - 1, idx + 1)
            : Math.max(0, idx <= 0 ? 0 : idx - 1);
        setSelectedId(filteredTasks[nextIdx].id);
        return;
      }

      if (!selectedId) return;
      const current = filteredTasks.find((t) => t.id === selectedId);
      if (!current) return;

      if (e.key === " ") {
        e.preventDefault();
        if (current.status === "downloading" || current.status === "queued") {
          void api.pauseDownload(current.id);
        } else if (current.status === "paused" || current.status === "error") {
          void api.resumeDownload(current.id);
        }
      } else if (e.key === "Enter" && current.status === "completed") {
        void api.openTaskFile(current.id);
      } else if (e.key === "Delete") {
        void api.deleteDownload(current.id, false);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [route.isCapture, filteredTasks, selectedId, newDialog, view, search]);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const raw =
      e.dataTransfer.getData("text/uri-list") ||
      e.dataTransfer.getData("text/plain");
    if (raw) {
      const urls = expandUrls(raw);
      if (urls.length > 0) {
        setNewDialog({ url: urls.join("\n") });
      }
    }
  };

  const handleOpenFile = (id: string) => {
    api.openTaskFile(id).catch(() => setToast(dict.fileMissing));
  };

  const handleRevealFile = (id: string) => {
    api.revealTaskFile(id).catch(() => setToast(dict.fileMissing));
  };

  const handleAddDownload = async (req: AddTaskRequest) => {
    await api.addDownload(req);
    await refreshTasks();
    if (view === "settings") setView("all");
  };

  const handleSettingsChange = async (
    next: AppSettings
  ): Promise<string | null> => {
    try {
      const saved = await api.updateSettings(next);
      setSettings(saved);
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : String(err);
    }
  };

  const handleCycleSpeedLimit = async () => {
    const idx = QUICK_LIMITS.indexOf(settings.speedLimitBps);
    const nextBps = QUICK_LIMITS[(idx + 1) % QUICK_LIMITS.length];
    await handleSettingsChange({ ...settings, speedLimitBps: nextBps });
  };

  return (
    <ThemeProvider theme={muiTheme}>
      <CssBaseline />
      {route.isCapture ? (
        <CaptureWindow
          initialTaskId={route.taskId}
          confirmId={route.confirmId}
          settings={settings}
          dict={dict}
        />
      ) : (
        <Box
          onDragOver={(e) => e.preventDefault()}
          onDrop={handleDrop}
          sx={{
            display: "flex",
            height: "100vh",
            width: "100vw",
            overflow: "hidden",
            bgcolor: "background.default",
          }}
        >
          <Sidebar
            platform={platform}
            view={view}
            onViewChange={setView}
            counts={counts}
            totalSpeed={totalSpeed}
            downloadingCount={downloadingCount}
            speedLimitBps={settings.speedLimitBps}
            browserConnected={browserConnected}
            onCycleSpeedLimit={() => void handleCycleSpeedLimit()}
            dict={dict}
          />

          <Box
            sx={{
              display: "flex",
              flexDirection: "column",
              flex: 1,
              minWidth: 0,
              bgcolor: "background.default",
            }}
          >
            <HeaderBar
              platform={platform}
              view={view}
              search={search}
              searchRef={searchRef}
              onSearchChange={setSearch}
              downloadingCount={downloadingCount}
              pausedCount={pausedCount}
              failedCount={failedCount}
              completedCount={counts.completed}
              onPauseAll={() => void api.pauseAll()}
              onResumeAll={() => void api.resumeAll()}
              onRetryAllFailed={() => void api.retryAllFailed()}
              onClearCompleted={() => void api.clearCompleted()}
              onOpenNew={() => setNewDialog({})}
              onHide={() => void api.hideToTray()}
              dict={dict}
            />

            {view === "settings" ? (
              <SettingsView
                settings={settings}
                dict={dict}
                onChange={handleSettingsChange}
              />
            ) : (
              <DownloadList
                tasks={filteredTasks}
                progressStyle={settings.progressStyle}
                selectedId={selectedId}
                dict={dict}
                onSelect={setSelectedId}
                onOpenNew={() => setNewDialog({})}
                onPause={(id) => void api.pauseDownload(id)}
                onResume={(id) => void api.resumeDownload(id)}
                onRetry={(id) => void api.retryDownload(id)}
                onOpen={handleOpenFile}
                onReveal={handleRevealFile}
                onPopOut={(id) => void api.openTaskWindow(id)}
                onDelete={(id, deleteFile) =>
                  void api.deleteDownload(id, deleteFile)
                }
              />
            )}
          </Box>

          {newDialog && (
            <NewTaskDialog
              initialUrl={newDialog.url}
              initialFilename={newDialog.filename}
              initialHeaders={newDialog.headers}
              defaultDir={settings.downloadDir}
              dict={dict}
              onClose={() => setNewDialog(null)}
              onSubmit={handleAddDownload}
            />
          )}

          <Snackbar
            open={toast !== null}
            autoHideDuration={2000}
            onClose={() => setToast(null)}
            anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
            message={toast}
            slotProps={{
              content: {
                sx: {
                  minWidth: "auto",
                  py: 0.4,
                  px: 1.5,
                  fontSize: 12,
                  borderRadius: "8px",
                  boxShadow: "0 8px 24px rgba(0,0,0,0.2)",
                },
              },
            }}
          />
        </Box>
      )}
    </ThemeProvider>
  );
}

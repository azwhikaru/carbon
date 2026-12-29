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

const MAX_CHART_SAMPLES = 60;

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

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT" ||
    target.isContentEditable
  );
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
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [anchorId, setAnchorId] = useState<string | null>(null);
  const [newDialog, setNewDialog] = useState<NewDialogState | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const dict = useMemo(
    () => getDict(resolveLang(settings.language)),
    [settings.language]
  );

  const showError = useCallback((err: unknown) => {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg) setToast(msg);
  }, []);

  // Native desktop feel: suppress browser context menu, zoom, reload, and middle-click autoscroll
  useEffect(() => {
    const onContextMenu = (e: MouseEvent) => {
      if (!isEditableElement(e.target)) {
        e.preventDefault();
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (e.key === "F5" || e.key === "F3" || e.key === "F7") {
        e.preventDefault();
        return;
      }
      if (mod && ["r", "p", "s", "u", "g", "+", "-", "=", "0"].includes(key)) {
        e.preventDefault();
        return;
      }
      if (e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        e.preventDefault();
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
      }
    };

    const onMouseDown = (e: MouseEvent) => {
      if (e.button === 1) {
        e.preventDefault();
      }
    };

    const onAuxClick = (e: MouseEvent) => {
      if (e.button === 1) {
        e.preventDefault();
      }
    };

    document.addEventListener("contextmenu", onContextMenu);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("auxclick", onAuxClick);

    return () => {
      document.removeEventListener("contextmenu", onContextMenu);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("auxclick", onAuxClick);
    };
  }, []);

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
            const prevStats = task.stats ?? {
              peakNetBps: 0,
              avgNetBps: 0,
              peakDiskBps: 0,
              avgDiskBps: 0,
              durationMs: 0,
              samples: [],
            };
            const samples = tick.sample
              ? [...prevStats.samples, tick.sample].slice(-MAX_CHART_SAMPLES)
              : prevStats.samples;
            return {
              ...task,
              downloaded: tick.downloaded,
              totalSize: tick.totalSize,
              speed: tick.speed,
              diskSpeed: tick.diskSpeed,
              eta: tick.eta,
              segments: tick.segments,
              stats: {
                ...prevStats,
                peakNetBps: Math.max(prevStats.peakNetBps, tick.speed),
                peakDiskBps: Math.max(prevStats.peakDiskBps, tick.diskSpeed),
                samples,
              },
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

  // Prune stale selected IDs when tasks are removed
  useEffect(() => {
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      const existing = new Set(tasks.map((t) => t.id));
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (existing.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [tasks]);

  const handleViewChange = useCallback((nextView: NavView) => {
    setView(nextView);
    setSelectedIds(new Set());
    setAnchorId(null);
  }, []);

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

  const { selectedActiveCount, selectedPausedCount, allSelected } = useMemo(() => {
    let active = 0;
    let paused = 0;
    for (const t of tasks) {
      if (!selectedIds.has(t.id)) continue;
      if (t.status === "downloading" || t.status === "queued") active++;
      else if (t.status === "paused" || t.status === "error") paused++;
    }
    const all =
      filteredTasks.length > 0 &&
      filteredTasks.every((t) => selectedIds.has(t.id));
    return {
      selectedActiveCount: active,
      selectedPausedCount: paused,
      allSelected: all,
    };
  }, [tasks, selectedIds, filteredTasks]);

  const handleRowClick = useCallback(
    (taskId: string, e: React.MouseEvent) => {
      if (e.shiftKey && anchorId) {
        const aIdx = filteredTasks.findIndex((t) => t.id === anchorId);
        const bIdx = filteredTasks.findIndex((t) => t.id === taskId);
        if (aIdx !== -1 && bIdx !== -1) {
          const [start, end] = aIdx < bIdx ? [aIdx, bIdx] : [bIdx, aIdx];
          const range = new Set<string>(e.ctrlKey || e.metaKey ? selectedIds : []);
          for (let i = start; i <= end; i++) {
            range.add(filteredTasks[i].id);
          }
          setSelectedIds(range);
          return;
        }
      }
      if (e.ctrlKey || e.metaKey) {
        setSelectedIds((prev) => {
          const next = new Set(prev);
          if (next.has(taskId)) next.delete(taskId);
          else next.add(taskId);
          return next;
        });
        setAnchorId(taskId);
        return;
      }
      setSelectedIds(new Set([taskId]));
      setAnchorId(taskId);
    },
    [anchorId, filteredTasks, selectedIds]
  );

  const handleToggleCheck = useCallback((taskId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(taskId)) next.delete(taskId);
      else next.add(taskId);
      return next;
    });
    setAnchorId(taskId);
  }, []);

  const handleSelectSingle = useCallback((taskId: string) => {
    setSelectedIds(new Set([taskId]));
    setAnchorId(taskId);
  }, []);

  const handleClearSelection = useCallback(() => {
    setSelectedIds(new Set());
    setAnchorId(null);
  }, []);

  const handleToggleSelectAll = useCallback(() => {
    if (allSelected) {
      setSelectedIds(new Set());
      setAnchorId(null);
    } else {
      setSelectedIds(new Set(filteredTasks.map((t) => t.id)));
      setAnchorId(filteredTasks[0]?.id ?? null);
    }
  }, [allSelected, filteredTasks]);

  const handleBatchDelete = useCallback(
    (ids: string[], deleteFile: boolean) => {
      if (ids.length === 0) return;
      api
        .deleteTasks(ids, deleteFile)
        .then(() => {
          setSelectedIds((prev) => {
            const next = new Set(prev);
            for (const id of ids) next.delete(id);
            return next;
          });
        })
        .catch(showError);
    },
    [showError]
  );

  const handleClearVisible = useCallback(() => {
    const ids = filteredTasks.map((t) => t.id);
    if (ids.length === 0) return;
    handleBatchDelete(ids, false);
  }, [filteredTasks, handleBatchDelete]);

  useEffect(() => {
    if (route.isCapture) return;

    const onKeyDown = (e: KeyboardEvent) => {
      const inInput = isEditableElement(e.target);
      const mod = e.ctrlKey || e.metaKey;

      if (e.key === "Escape") {
        if (newDialog) setNewDialog(null);
        else if (selectedIds.size > 0) handleClearSelection();
        else if (view === "settings") handleViewChange("all");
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
        if (view === "settings") handleViewChange("all");
        window.setTimeout(() => searchRef.current?.focus(), 0);
        return;
      }

      if (mod && e.key === ",") {
        e.preventDefault();
        handleViewChange(view === "settings" ? "all" : "settings");
        return;
      }

      if (inInput || newDialog || view === "settings") return;

      if (mod && e.key.toLowerCase() === "a") {
        e.preventDefault();
        setSelectedIds(new Set(filteredTasks.map((t) => t.id)));
        return;
      }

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
        const currentId = anchorId || Array.from(selectedIds)[0] || null;
        const idx = filteredTasks.findIndex((t) => t.id === currentId);
        const nextIdx =
          e.key === "ArrowDown"
            ? Math.min(filteredTasks.length - 1, idx + 1)
            : Math.max(0, idx <= 0 ? 0 : idx - 1);
        const target = filteredTasks[nextIdx].id;
        setSelectedIds(new Set([target]));
        setAnchorId(target);
        return;
      }

      if (selectedIds.size === 0) return;
      const ids = Array.from(selectedIds);

      if (e.key === " ") {
        e.preventDefault();
        if (ids.length === 1) {
          const current = filteredTasks.find((t) => t.id === ids[0]);
          if (!current) return;
          if (current.status === "downloading" || current.status === "queued") {
            api.pauseDownload(current.id).catch(showError);
          } else if (current.status === "paused" || current.status === "error") {
            api.resumeDownload(current.id).catch(showError);
          }
        } else if (selectedActiveCount > 0) {
          api.pauseTasks(ids).catch(showError);
        } else {
          api.resumeTasks(ids).catch(showError);
        }
      } else if (e.key === "Enter" && ids.length === 1) {
        const current = filteredTasks.find((t) => t.id === ids[0]);
        if (current?.status === "completed") {
          api.openTaskFile(current.id).catch(() => setToast(dict.fileMissing));
        }
      } else if (e.key === "Delete") {
        handleBatchDelete(ids, false);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    route.isCapture,
    filteredTasks,
    selectedIds,
    anchorId,
    selectedActiveCount,
    newDialog,
    view,
    search,
    dict.fileMissing,
    handleBatchDelete,
    handleClearSelection,
    handleViewChange,
    showError,
  ]);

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
    if (view === "settings") handleViewChange("all");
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

  const selectedIdList = useMemo(() => Array.from(selectedIds), [selectedIds]);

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
            onViewChange={handleViewChange}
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
              filteredCount={filteredTasks.length}
              downloadingCount={downloadingCount}
              pausedCount={pausedCount}
              failedCount={failedCount}
              completedCount={counts.completed}
              selectedCount={selectedIds.size}
              allSelected={allSelected}
              selectedActiveCount={selectedActiveCount}
              selectedPausedCount={selectedPausedCount}
              onToggleSelectAll={handleToggleSelectAll}
              onClearSelection={handleClearSelection}
              onPauseSelected={() =>
                void api.pauseTasks(selectedIdList).catch(showError)
              }
              onResumeSelected={() =>
                void api.resumeTasks(selectedIdList).catch(showError)
              }
              onDeleteSelected={() => handleBatchDelete(selectedIdList, false)}
              onPauseAll={() => void api.pauseAll().catch(showError)}
              onResumeAll={() => void api.resumeAll().catch(showError)}
              onRetryAllFailed={() => void api.retryAllFailed().catch(showError)}
              onClearVisible={handleClearVisible}
              onOpenNew={() => setNewDialog({})}
              onHide={() => void api.hideToTray().catch(showError)}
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
                selectedIds={selectedIds}
                dict={dict}
                onRowClick={handleRowClick}
                onToggleCheck={handleToggleCheck}
                onClearSelection={handleClearSelection}
                onSelectSingle={handleSelectSingle}
                onOpenNew={() => setNewDialog({})}
                onPause={(id) => void api.pauseDownload(id).catch(showError)}
                onResume={(id) => void api.resumeDownload(id).catch(showError)}
                onRetry={(id) => void api.retryDownload(id).catch(showError)}
                onOpen={handleOpenFile}
                onReveal={handleRevealFile}
                onPopOut={(id) => void api.openTaskWindow(id).catch(showError)}
                onDelete={(id, deleteFile) =>
                  void api.deleteDownload(id, deleteFile).catch(showError)
                }
                onBatchPause={(ids) =>
                  void api.pauseTasks(ids).catch(showError)
                }
                onBatchResume={(ids) =>
                  void api.resumeTasks(ids).catch(showError)
                }
                onBatchDelete={handleBatchDelete}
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

import CloseRounded from "@mui/icons-material/CloseRounded";
import DragIndicatorRounded from "@mui/icons-material/DragIndicatorRounded";
import FolderOpenRounded from "@mui/icons-material/FolderOpenRounded";
import RemoveRounded from "@mui/icons-material/RemoveRounded";
import VerifiedUserRounded from "@mui/icons-material/VerifiedUserRounded";
import {
  Box,
  Button,
  CircularProgress,
  IconButton,
  InputBase,
  Tooltip,
  Typography,
  useTheme,
} from "@mui/material";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Dict } from "../i18n";
import {
  api,
  onCaptureSwitch,
  onProgress,
  onTasksChanged,
  onTaskUpdated,
} from "../lib/api";
import {
  formatBytes,
  formatDuration,
  formatEta,
  formatSpeed,
  pathBasename,
} from "../lib/format";
import { detectChecksum, HASH_LABELS } from "../lib/hash";
import { AppleSwitch, subtleTrackBg } from "../theme";
import type { AppSettings, DownloadTask, HashAlgorithm } from "../types";
import { CarbonLogo } from "./CarbonLogo";
import { CategoryBadge } from "./CategoryIcon";
import { ConfettiBurst } from "./ConfettiBurst";
import { ProgressVisual } from "./ProgressVisual";
import { SpeedChart } from "./SpeedChart";

interface CaptureWindowProps {
  initialTaskId?: string;
  confirmId?: string;
  settings: AppSettings;
  dict: Dict;
}

const MAX_CHART_SAMPLES = 60;

function extractHost(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function WaveText({
  text,
  playKey,
  fontSize = 12,
  stepMs = 22,
}: {
  text: string;
  playKey: number;
  fontSize?: number;
  stepMs?: number;
}) {
  const theme = useTheme();
  return (
    <Box
      key={playKey}
      component="span"
      sx={{
        display: "inline-flex",
        alignItems: "center",
        fontSize,
        lineHeight: "20px",
        fontFamily: "ui-monospace, Consolas, monospace",
        color: "text.primary",
        whiteSpace: "pre",
        overflow: "hidden",
        "--verify-pass": theme.palette.success.main,
      }}
    >
      {Array.from(text).map((ch, idx) => (
        <span
          key={idx}
          className="anim-verify-char"
          style={{ animationDelay: `${Math.min(idx, 56) * stepMs}ms` }}
        >
          {ch}
        </span>
      ))}
    </Box>
  );
}

export function CaptureWindow({
  initialTaskId,
  confirmId,
  settings,
  dict,
}: CaptureWindowProps) {
  const theme = useTheme();
  const isDark = theme.palette.mode === "dark";
  const bootstrap = window.__CARBON_BOOTSTRAP__;

  const [inConfirmMode, setInConfirmMode] = useState(Boolean(confirmId));
  const [activeTaskId, setActiveTaskId] = useState<string | null>(
    () => initialTaskId ?? confirmId ?? bootstrap?.task?.id ?? null
  );
  const [task, setTask] = useState<DownloadTask | null>(
    () => bootstrap?.task ?? null
  );

  const [filename, setFilename] = useState(
    () => bootstrap?.task?.filename ?? ""
  );
  const [saveDir, setSaveDir] = useState(
    () => bootstrap?.task?.saveDir || settings.downloadDir
  );
  const [submitting, setSubmitting] = useState(false);
  const [closeWhenDone, setCloseWhenDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Multi-algorithm auto-detect checksum verification
  const [hashOpen, setHashOpen] = useState(false);
  const [hashCache, setHashCache] = useState<
    Partial<Record<HashAlgorithm, string>>
  >({});
  const [hashLoading, setHashLoading] = useState(false);
  const [expectedHash, setExpectedHash] = useState("");
  const [celebrateKey, setCelebrateKey] = useState(0);
  const [wavePlaying, setWavePlaying] = useState(false);
  const [showConfetti, setShowConfetti] = useState(false);
  const prevMatchRef = useRef(false);
  const waveTimerRef = useRef<number | null>(null);
  const verifyInputRef = useRef<HTMLInputElement>(null);

  const focusedRef = useRef(false);
  const hydratedRef = useRef(Boolean(bootstrap?.task));

  useEffect(() => {
    return () => {
      if (waveTimerRef.current) window.clearTimeout(waveTimerRef.current);
    };
  }, []);

  const ensureHash = useCallback(
    async (taskId: string, algo: HashAlgorithm) => {
      setHashLoading(true);
      try {
        const digest = await api.computeTaskHash(taskId, algo);
        setHashCache((prev) => ({ ...prev, [algo]: digest.toLowerCase() }));
      } catch {
        // leave uncached
      } finally {
        setHashLoading(false);
      }
    },
    []
  );

  const detected = useMemo(() => detectChecksum(expectedHash), [expectedHash]);
  const computedDigest = detected ? (hashCache[detected.algo] ?? null) : null;
  const hashMatches =
    detected && computedDigest ? detected.normalized === computedDigest : null;

  // Auto-compute detected algorithm hash as soon as user pastes a checksum
  useEffect(() => {
    if (!hashOpen || !task || task.status !== "completed") return;
    if (detected && !hashCache[detected.algo]) {
      void ensureHash(task.id, detected.algo);
    }
  }, [hashOpen, task, detected, hashCache, ensureHash]);

  // Trigger celebratory effect when checksum transitions to matched
  useEffect(() => {
    if (hashMatches === true && !prevMatchRef.current) {
      setCelebrateKey((k) => k + 1);
      if (settings.verifyEffect === "confetti") {
        setShowConfetti(true);
      } else if (settings.verifyEffect === "wave") {
        if (verifyInputRef.current) {
          verifyInputRef.current.scrollLeft = 0;
        }
        const visibleLen = Math.min(expectedHash.length, 56);
        const stepMs = visibleLen > 32 ? 15 : 22;
        setWavePlaying(true);
        if (waveTimerRef.current) window.clearTimeout(waveTimerRef.current);
        waveTimerRef.current = window.setTimeout(() => {
          setWavePlaying(false);
          waveTimerRef.current = null;
        }, visibleLen * stepMs + 480);
      }
    }
    prevMatchRef.current = hashMatches === true;
  }, [hashMatches, settings.verifyEffect, expectedHash]);

  const handleToggleVerify = () => {
    if (!task || task.status !== "completed") return;
    setHashOpen((v) => !v);
  };

  useEffect(() => {
    if (!focusedRef.current) {
      focusedRef.current = true;
      void getCurrentWindow().setFocus().catch(() => {});
    }
  }, []);

  // Support instant reuse of the pre-warmed stats window
  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    onCaptureSwitch((nextTask) => {
      setInConfirmMode(false);
      setActiveTaskId(nextTask.id);
      setTask(nextTask);
      setFilename(nextTask.filename);
      setSaveDir(nextTask.saveDir || settings.downloadDir);
      setHashOpen(false);
      setHashCache({});
      setExpectedHash("");
      setWavePlaying(false);
      if (waveTimerRef.current) {
        window.clearTimeout(waveTimerRef.current);
        waveTimerRef.current = null;
      }
      setShowConfetti(false);
      prevMatchRef.current = false;
      hydratedRef.current = true;
    })
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [settings.downloadDir]);

  useEffect(() => {
    if (!activeTaskId) return;
    let cancelled = false;

    api
      .getTask(activeTaskId)
      .then((t) => {
        if (cancelled || !t) return;
        setTask(t);
        if (!hydratedRef.current) {
          hydratedRef.current = true;
          setFilename(t.filename);
          setSaveDir(t.saveDir || settings.downloadDir);
        }
      })
      .catch(() => {});

    const unlisteners: (() => void)[] = [];
    const attach = <T extends () => void>(p: Promise<T>) => {
      p.then((fn) => {
        if (cancelled) fn();
        else unlisteners.push(fn);
      }).catch(() => {});
    };

    attach(
      onProgress((ticks) => {
        const hit = ticks.find((x) => x.id === activeTaskId);
        if (!hit) return;
        setTask((prev) => {
          if (!prev) return prev;
          const prevStats = prev.stats ?? {
            peakNetBps: 0,
            avgNetBps: 0,
            peakDiskBps: 0,
            avgDiskBps: 0,
            durationMs: 0,
            samples: [],
          };
          const samples = hit.sample
            ? [...prevStats.samples, hit.sample].slice(-MAX_CHART_SAMPLES)
            : prevStats.samples;
          return {
            ...prev,
            downloaded: hit.downloaded,
            totalSize: hit.totalSize,
            speed: hit.speed,
            diskSpeed: hit.diskSpeed,
            eta: hit.eta,
            segments: hit.segments,
            stats: {
              ...prevStats,
              peakNetBps: Math.max(prevStats.peakNetBps, hit.speed),
              peakDiskBps: Math.max(prevStats.peakDiskBps, hit.diskSpeed),
              samples,
            },
          };
        });
      })
    );

    attach(
      onTaskUpdated((updated) => {
        if (updated.id === activeTaskId) {
          setTask(updated);
        }
      })
    );

    attach(
      onTasksChanged(() => {
        api
          .getTask(activeTaskId)
          .then((t) => {
            if (!cancelled && t) setTask(t);
          })
          .catch(() => {});
      })
    );

    return () => {
      cancelled = true;
      for (const fn of unlisteners) fn();
    };
  }, [activeTaskId, settings.downloadDir]);

  useEffect(() => {
    if (closeWhenDone && task?.status === "completed") {
      const timer = window.setTimeout(() => {
        void getCurrentWindow().close();
      }, 900);
      return () => window.clearTimeout(timer);
    }
  }, [closeWhenDone, task?.status]);

  const handleClose = async () => {
    await getCurrentWindow().close();
  };

  const handleCancelActive = async () => {
    if (task && (task.status === "downloading" || task.status === "queued")) {
      await api.pauseDownload(task.id).catch(() => {});
    }
    await getCurrentWindow().close();
  };

  const handleStartConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!task || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const started = await api.updateAndStartTask(
        task.id,
        filename.trim() || undefined,
        saveDir.trim() || undefined
      );
      setTask(started);
      setInConfirmMode(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleBrowse = async () => {
    const picked = await api.pickFolder(saveDir);
    if (picked) setSaveDir(picked);
  };

  const isDownloading = task?.status === "downloading";
  const isPaused = task?.status === "paused";
  const isQueued = task?.status === "queued";
  const isCompleted = task?.status === "completed";
  const isError = task?.status === "error";
  const isMissing = isCompleted && Boolean(task?.fileMissing);

  const handleDragMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0 || !task || isMissing) return;
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    let started = false;
    const cleanup = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", cleanup);
    };
    const onMove = (ev: MouseEvent) => {
      if (started) return;
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (dx * dx + dy * dy >= 16) {
        started = true;
        cleanup();
        void api.startDragTaskFile(task.id);
      }
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", cleanup);
  };
  const hasTotal = task?.totalSize !== null && (task?.totalSize ?? 0) > 0;
  const pct =
    task && hasTotal
      ? Math.min(100, Math.round((task.downloaded / (task.totalSize as number)) * 100))
      : isCompleted
        ? 100
        : 0;
  const etaStr = isDownloading ? formatEta(task?.eta) : "";
  const sourceHost = task ? extractHost(task.url) : "";
  const folderLabel = task ? pathBasename(task.saveDir) : "";

  const stats = task?.stats ?? {
    peakNetBps: 0,
    avgNetBps: 0,
    peakDiskBps: 0,
    avgDiskBps: 0,
    durationMs: 0,
    samples: [],
  };

  const headerTag = inConfirmMode
    ? dict.newDownload
    : isDownloading
      ? dict.active
      : isQueued
        ? dict.queued
        : isPaused
          ? dict.paused
          : isCompleted
            ? dict.details
            : isError
              ? dict.failed
              : "Carbon";

  return (
    <Box
      sx={{
        display: "flex",
        flexDirection: "column",
        height: "100vh",
        width: "100vw",
        overflow: "hidden",
        bgcolor: isDark ? "#141416" : "#FFFFFF",
        border: "1px solid",
        borderColor: "divider",
      }}
    >
      {showConfetti && (
        <ConfettiBurst
          key={celebrateKey}
          onDone={() => setShowConfetti(false)}
        />
      )}

      {/* Minimal frameless drag bar */}
      <Box
        className="chrome"
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          height: 36,
          flexShrink: 0,
          pl: 2,
          pr: 1,
          borderBottom: "1px solid",
          borderColor: "divider",
        }}
      >
        <Box
          data-tauri-drag-region
          sx={{
            display: "flex",
            alignItems: "center",
            flex: 1,
            height: "100%",
            gap: 1,
          }}
        >
          <CarbonLogo size={15} />
          <Typography
            data-tauri-drag-region
            sx={{
              fontSize: 12,
              fontWeight: 500,
              color: "text.secondary",
            }}
          >
            {headerTag}
          </Typography>
        </Box>
        <Box sx={{ display: "flex", alignItems: "center", gap: 0.25 }}>
          <IconButton
            aria-label={dict.minimize}
            onClick={() => void getCurrentWindow().minimize()}
            sx={{ width: 26, height: 26, color: "text.secondary" }}
          >
            <RemoveRounded sx={{ fontSize: 15 }} />
          </IconButton>
          <IconButton
            aria-label={dict.close}
            onClick={() => void handleClose()}
            sx={{
              width: 26,
              height: 26,
              color: "text.secondary",
              "&:hover": {
                color: "error.main",
                bgcolor: isDark
                  ? "rgba(255,69,58,0.14)"
                  : "rgba(239,68,68,0.1)",
              },
            }}
          >
            <CloseRounded sx={{ fontSize: 15 }} />
          </IconButton>
        </Box>
      </Box>

      {/* Confirm Mode */}
      {inConfirmMode && task ? (
        <Box
          component="form"
          onSubmit={handleStartConfirm}
          sx={{
            display: "flex",
            flexDirection: "column",
            flex: 1,
            justifyContent: "space-between",
            px: 2.25,
            py: 2,
          }}
        >
          <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
              <CategoryBadge
                filename={filename || task.url}
                mime={task.mime}
                size={40}
              />
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography
                  sx={{ fontSize: 11, color: "text.secondary", mb: 0.4 }}
                >
                  {dict.filename}
                </Typography>
                <InputBase
                  value={filename}
                  onChange={(e) => setFilename(e.target.value)}
                  sx={{
                    width: "100%",
                    height: 32,
                    px: 1.25,
                    borderRadius: "7px",
                    border: "1px solid",
                    borderColor: "divider",
                    bgcolor: "background.default",
                    fontSize: 12.5,
                  }}
                />
              </Box>
            </Box>

            <Box sx={{ display: "flex", flexDirection: "column", gap: 0.4 }}>
              <Typography sx={{ fontSize: 11, color: "text.secondary" }}>
                {dict.saveTo}
              </Typography>
              <Box sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
                <InputBase
                  value={saveDir}
                  onChange={(e) => setSaveDir(e.target.value)}
                  sx={{
                    flex: 1,
                    minWidth: 0,
                    height: 32,
                    px: 1.25,
                    borderRadius: "7px",
                    border: "1px solid",
                    borderColor: "divider",
                    bgcolor: "background.default",
                    fontSize: 12,
                  }}
                />
                <IconButton
                  aria-label={dict.browse}
                  onClick={() => void handleBrowse()}
                  sx={{
                    width: 32,
                    height: 32,
                    borderRadius: "7px",
                    border: "1px solid",
                    borderColor: "divider",
                    color: "text.secondary",
                  }}
                >
                  <FolderOpenRounded sx={{ fontSize: 16 }} />
                </IconButton>
              </Box>
            </Box>

            {error && (
              <Typography sx={{ fontSize: 11.5, color: "error.main" }}>
                {error}
              </Typography>
            )}
          </Box>

          <Box sx={{ display: "flex", justifyContent: "flex-end", gap: 1 }}>
            <Button
              variant="outlined"
              size="small"
              onClick={() => void handleClose()}
              sx={{ height: 30, px: 1.75, fontSize: 12 }}
            >
              {dict.cancel}
            </Button>
            <Button
              type="submit"
              variant="contained"
              size="small"
              disabled={submitting}
              sx={{ height: 30, px: 2, fontSize: 12 }}
            >
              {submitting ? (
                <CircularProgress size={13} sx={{ color: "#FFFFFF" }} />
              ) : (
                dict.startDownload
              )}
            </Button>
          </Box>
        </Box>
      ) : task ? (
        /* Live Download Telemetry OR Post-Download Statistics Mode */
        <Box
          sx={{
            display: "flex",
            flexDirection: "column",
            flex: 1,
            minHeight: 0,
            px: 2.25,
            py: 1.5,
            gap: 1.25,
          }}
        >
          {/* Compact, balanced hero file row (no dead whitespace) */}
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              gap: 1.35,
              flexShrink: 0,
            }}
          >
            {isCompleted ? (
              <Box
                sx={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  width: 38,
                  height: 38,
                  flexShrink: 0,
                  borderRadius: "10px",
                  bgcolor: isDark
                    ? "rgba(48,209,88,0.16)"
                    : "rgba(34,197,94,0.12)",
                  color: "success.main",
                }}
              >
                <svg width="19" height="19" viewBox="0 0 24 24" fill="none">
                  <path
                    className="anim-check-path"
                    d="M5 12.5L9.8 17.2L19 7.5"
                    stroke="currentColor"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </Box>
            ) : (
              <CategoryBadge
                filename={task.filename}
                mime={task.mime}
                size={38}
                error={isError}
              />
            )}

            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Box
                sx={{
                  display: "flex",
                  alignItems: "baseline",
                  justifyContent: "space-between",
                  gap: 1.5,
                }}
              >
                <Typography
                  noWrap
                  title={task.filename}
                  sx={{
                    fontSize: 13.5,
                    fontWeight: 600,
                    letterSpacing: "-0.01em",
                    color: "text.primary",
                    lineHeight: 1.3,
                  }}
                >
                  {task.filename}
                </Typography>

                <Typography
                  className="tabular"
                  sx={{
                    fontSize: 13.5,
                    fontWeight: 600,
                    letterSpacing: "-0.015em",
                    flexShrink: 0,
                    color: isCompleted
                      ? "success.main"
                      : isDownloading
                        ? "primary.main"
                        : isError
                          ? "error.main"
                          : "text.secondary",
                  }}
                >
                  {isCompleted
                    ? formatBytes(task.totalSize ?? task.downloaded)
                    : hasTotal
                      ? `${pct}%`
                      : ""}
                </Typography>
              </Box>

              <Box
                sx={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 1.5,
                  mt: 0.35,
                }}
              >
                <Box
                  sx={{
                    display: "flex",
                    alignItems: "center",
                    gap: 1.25,
                    minWidth: 0,
                  }}
                >
                  {!isCompleted && (
                    <Typography
                      className="tabular"
                      sx={{
                        fontSize: 11.5,
                        color: "text.secondary",
                        flexShrink: 0,
                      }}
                    >
                      {hasTotal
                        ? `${formatBytes(task.downloaded)} / ${formatBytes(task.totalSize)}`
                        : formatBytes(task.downloaded)}
                    </Typography>
                  )}
                  {folderLabel && (
                    <Typography
                      noWrap
                      sx={{
                        fontSize: 11.5,
                        color: "text.secondary",
                        opacity: 0.85,
                      }}
                    >
                      {folderLabel}
                    </Typography>
                  )}
                </Box>

                <Typography
                  noWrap
                  className="tabular"
                  sx={{
                    fontSize: 11,
                    color: "text.secondary",
                    opacity: 0.72,
                    flexShrink: 0,
                  }}
                >
                  {sourceHost}
                </Typography>
              </Box>
            </Box>
          </Box>

          {/* Middle telemetry + Steam-style chart */}
          {isCompleted ? (
            <Box
              sx={{
                flex: 1,
                minHeight: 0,
                display: "flex",
                flexDirection: "column",
                gap: 1.15,
              }}
            >
              <Box
                sx={{
                  display: "grid",
                  gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
                  gap: 1,
                  flexShrink: 0,
                }}
              >
                <StatTile
                  label={dict.average}
                  value={formatSpeed(stats.avgNetBps)}
                  bg={subtleTrackBg(theme)}
                />
                <StatTile
                  label={dict.peak}
                  value={formatSpeed(stats.peakNetBps)}
                  bg={subtleTrackBg(theme)}
                  accent="primary.main"
                />
                <StatTile
                  label={dict.diskSpeed}
                  value={formatSpeed(stats.peakDiskBps || stats.avgDiskBps)}
                  bg={subtleTrackBg(theme)}
                  accent="success.main"
                />
                <StatTile
                  label={dict.elapsed}
                  value={formatDuration(stats.durationMs)}
                  bg={subtleTrackBg(theme)}
                />
              </Box>

              <Box
                sx={{
                  flex: 1,
                  minHeight: 92,
                  display: "flex",
                  flexDirection: "column",
                  p: 1.25,
                  borderRadius: "9px",
                  bgcolor: subtleTrackBg(theme),
                }}
              >
                <SpeedChart
                  samples={stats.samples}
                  fill
                  netLabel={dict.netSpeed}
                  diskLabel={dict.diskSpeed}
                />
              </Box>

              {hashOpen && (
                <Box
                  sx={{
                    flexShrink: 0,
                    display: "flex",
                    alignItems: "center",
                    height: 34,
                    px: 1.25,
                    borderRadius: "8px",
                    border: "1px solid",
                    borderColor:
                      hashMatches === true
                        ? "success.main"
                        : hashMatches === false
                          ? "error.main"
                          : "divider",
                    bgcolor: isDark ? "rgba(255,255,255,0.04)" : "#FFFFFF",
                    transition: "border-color 140ms ease",
                    "&:focus-within": {
                      borderColor:
                        hashMatches === true
                          ? "success.main"
                          : hashMatches === false
                            ? "error.main"
                            : "primary.main",
                    },
                  }}
                >
                  <Box
                    sx={{
                      flex: 1,
                      minWidth: 0,
                      position: "relative",
                      height: "100%",
                      display: "flex",
                      alignItems: "center",
                    }}
                  >
                    <InputBase
                      inputRef={verifyInputRef}
                      autoFocus
                      value={expectedHash}
                      onChange={(e) => {
                        if (waveTimerRef.current) {
                          window.clearTimeout(waveTimerRef.current);
                          waveTimerRef.current = null;
                        }
                        setWavePlaying(false);
                        setExpectedHash(e.target.value);
                      }}
                      placeholder={dict.pasteChecksum}
                      inputProps={{ spellCheck: false }}
                      sx={{
                        width: "100%",
                        bgcolor: "transparent",
                        borderRadius: 0,
                        fontSize: 12,
                        lineHeight: "20px",
                        fontFamily: "ui-monospace, Consolas, monospace",
                        color: wavePlaying
                          ? "transparent"
                          : hashMatches === true
                            ? "success.main"
                            : hashMatches === false
                              ? "error.main"
                              : "text.primary",
                        caretColor: wavePlaying ? "transparent" : undefined,
                        "& input": { p: 0, lineHeight: "20px" },
                        "& input::placeholder": {
                          fontFamily: theme.typography.fontFamily,
                        },
                      }}
                    />
                    {wavePlaying && (
                      <Box
                        sx={{
                          position: "absolute",
                          inset: 0,
                          display: "flex",
                          alignItems: "center",
                          overflow: "hidden",
                          pointerEvents: "none",
                        }}
                      >
                        <WaveText
                          text={expectedHash}
                          playKey={celebrateKey}
                          stepMs={expectedHash.length > 32 ? 15 : 22}
                        />
                      </Box>
                    )}
                  </Box>

                  <Box
                    sx={{
                      flexShrink: 0,
                      ml: 1,
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 0.5,
                      height: 20,
                      px: 0.75,
                      borderRadius: "5px",
                      fontSize: 10.5,
                      fontWeight: 600,
                      letterSpacing: "0.01em",
                      bgcolor:
                        hashMatches === true
                          ? isDark
                            ? "rgba(48,209,88,0.18)"
                            : "rgba(34,197,94,0.14)"
                          : hashMatches === false
                            ? isDark
                              ? "rgba(255,69,58,0.18)"
                              : "rgba(239,68,68,0.12)"
                            : detected
                              ? isDark
                                ? "rgba(10,132,255,0.18)"
                                : "rgba(0,122,255,0.1)"
                              : isDark
                                ? "rgba(255,255,255,0.08)"
                                : "rgba(0,0,0,0.06)",
                      color:
                        hashMatches === true
                          ? "success.main"
                          : hashMatches === false
                            ? "error.main"
                            : detected
                              ? "primary.main"
                              : "text.secondary",
                    }}
                  >
                    {hashLoading && (
                      <CircularProgress size={10} color="inherit" />
                    )}
                    <span>
                      {detected ? HASH_LABELS[detected.algo] : dict.auto}
                    </span>
                  </Box>
                </Box>
              )}
            </Box>
          ) : (
            <Box
              sx={{
                flex: 1,
                minHeight: 0,
                display: "flex",
                flexDirection: "column",
                gap: 1,
              }}
            >
              {/* Unified live telemetry readout row (identical structure for Net & Disk) */}
              <Box
                sx={{
                  display: "flex",
                  alignItems: "baseline",
                  justifyContent: "space-between",
                  minHeight: 22,
                  gap: 1.5,
                  flexShrink: 0,
                }}
              >
                {isError ? (
                  <Typography
                    noWrap
                    sx={{
                      fontSize: 12.5,
                      fontWeight: 500,
                      color: "error.main",
                    }}
                  >
                    {task.error || dict.failed}
                  </Typography>
                ) : (
                  <Box sx={{ display: "flex", alignItems: "center", gap: 2 }}>
                    <Box
                      sx={{ display: "flex", alignItems: "center", gap: 0.65 }}
                    >
                      <Box
                        sx={{
                          width: 7,
                          height: 7,
                          borderRadius: "2px",
                          bgcolor: "primary.main",
                        }}
                      />
                      <Typography
                        sx={{ fontSize: 11.5, color: "text.secondary" }}
                      >
                        {dict.netSpeed}
                      </Typography>
                      <Typography
                        className="tabular"
                        sx={{
                          fontSize: 13.5,
                          fontWeight: 600,
                          letterSpacing: "-0.015em",
                          color: "text.primary",
                        }}
                      >
                        {formatSpeed(isDownloading ? task.speed : 0)}
                      </Typography>
                    </Box>

                    <Box
                      sx={{ display: "flex", alignItems: "center", gap: 0.65 }}
                    >
                      <Box
                        sx={{
                          width: 7,
                          height: 7,
                          borderRadius: "2px",
                          bgcolor: "success.main",
                        }}
                      />
                      <Typography
                        sx={{ fontSize: 11.5, color: "text.secondary" }}
                      >
                        {dict.diskSpeed}
                      </Typography>
                      <Typography
                        className="tabular"
                        sx={{
                          fontSize: 13.5,
                          fontWeight: 600,
                          letterSpacing: "-0.015em",
                          color: "text.primary",
                        }}
                      >
                        {formatSpeed(isDownloading ? task.diskSpeed || 0 : 0)}
                      </Typography>
                    </Box>
                  </Box>
                )}

                <Box
                  sx={{
                    display: "flex",
                    alignItems: "baseline",
                    gap: 1.25,
                    flexShrink: 0,
                  }}
                >
                  {stats.peakNetBps > 0 && (
                    <Typography
                      className="tabular"
                      sx={{ fontSize: 11.5, color: "text.secondary" }}
                    >
                      {`${dict.peak} ${formatSpeed(stats.peakNetBps)}`}
                    </Typography>
                  )}
                  {etaStr && (
                    <Typography
                      className="tabular"
                      sx={{
                        fontSize: 12,
                        fontWeight: 500,
                        color: "text.secondary",
                      }}
                    >
                      {etaStr}
                    </Typography>
                  )}
                </Box>
              </Box>

              {/* Steam-style live bars + disk curve */}
              <Box
                sx={{
                  flex: 1,
                  minHeight: 82,
                  display: "flex",
                  flexDirection: "column",
                  px: 1.25,
                  py: 1,
                  borderRadius: "9px",
                  bgcolor: subtleTrackBg(theme),
                }}
              >
                <SpeedChart
                  samples={stats.samples}
                  live
                  fill
                  netLabel={dict.netSpeed}
                  diskLabel={dict.diskSpeed}
                />
              </Box>

              {/* Inset progress bar or segment grid */}
              <Box
                sx={{
                  flexShrink: 0,
                  px: 1.25,
                  py: 1,
                  borderRadius: "9px",
                  bgcolor: subtleTrackBg(theme),
                }}
              >
                <ProgressVisual
                  style={settings.progressStyle}
                  variant="window"
                  status={task.status}
                  downloaded={task.downloaded}
                  totalSize={task.totalSize}
                  segments={task.segments}
                />
              </Box>
            </Box>
          )}

          {/* Crisp desktop footer */}
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 1,
              flexShrink: 0,
            }}
          >
            {isCompleted ? (
              <>
                <Box sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
                  <Button
                    variant="outlined"
                    size="small"
                    disabled={isMissing}
                    onClick={() => void api.revealTaskFile(task.id)}
                    sx={{ height: 30, px: 1.5, fontSize: 12 }}
                  >
                    {dict.showInFolder}
                  </Button>
                  <Tooltip title={isMissing ? dict.fileMissing : dict.dragToMoveTip}>
                    <span>
                      <Button
                        variant="outlined"
                        size="small"
                        disabled={isMissing}
                        onMouseDown={handleDragMouseDown}
                        startIcon={
                          <DragIndicatorRounded
                            sx={{ fontSize: "15px !important" }}
                          />
                        }
                        sx={{
                          height: 30,
                          px: 1.15,
                          fontSize: 12,
                          cursor: isMissing ? "default" : "grab",
                          "&:active": { cursor: isMissing ? "default" : "grabbing" },
                          "& .MuiButton-startIcon": { mr: 0.2, ml: -0.35 },
                        }}
                      >
                        {dict.dragToMove}
                      </Button>
                    </span>
                  </Tooltip>
                  <Tooltip title={dict.verify}>
                    <IconButton
                      aria-label={dict.verify}
                      disabled={isMissing}
                      onClick={handleToggleVerify}
                      sx={{
                        width: 30,
                        height: 30,
                        borderRadius: "7px",
                        border: "1px solid",
                        borderColor: hashOpen ? "primary.main" : "divider",
                        color: hashOpen ? "primary.main" : "text.secondary",
                      }}
                    >
                      <VerifiedUserRounded sx={{ fontSize: 15 }} />
                    </IconButton>
                  </Tooltip>
                </Box>
                <Box sx={{ display: "flex", gap: 0.75 }}>
                  <Button
                    variant="contained"
                    size="small"
                    disabled={isMissing}
                    onClick={() => void api.openTaskFile(task.id)}
                    sx={{ height: 30, px: 1.75, fontSize: 12 }}
                  >
                    {dict.openFile}
                  </Button>
                  <Button
                    variant="outlined"
                    size="small"
                    onClick={() => void getCurrentWindow().close()}
                    sx={{ height: 30, px: 1.5, fontSize: 12 }}
                  >
                    {dict.close}
                  </Button>
                </Box>
              </>
            ) : (
              <>
                <Box
                  onClick={() => setCloseWhenDone((v) => !v)}
                  sx={{
                    display: "flex",
                    alignItems: "center",
                    gap: 1,
                    cursor: "pointer",
                  }}
                >
                  <AppleSwitch
                    checked={closeWhenDone}
                    onChange={(_, v) => setCloseWhenDone(v)}
                    inputProps={{ "aria-label": dict.closeWhenDone }}
                  />
                  <Typography
                    sx={{ fontSize: 11.5, color: "text.secondary" }}
                  >
                    {dict.closeWhenDone}
                  </Typography>
                </Box>

                <Box sx={{ display: "flex", gap: 0.75 }}>
                  {isError ? (
                    <Button
                      variant="contained"
                      size="small"
                      onClick={() => void api.retryDownload(task.id)}
                      sx={{ height: 30, px: 1.75, fontSize: 12 }}
                    >
                      {dict.retry}
                    </Button>
                  ) : (
                    <Button
                      variant="outlined"
                      size="small"
                      onClick={() => {
                        if (isDownloading || isQueued) {
                          void api.pauseDownload(task.id);
                        } else {
                          void api.resumeDownload(task.id);
                        }
                      }}
                      sx={{ height: 30, px: 1.75, fontSize: 12 }}
                    >
                      {isDownloading || isQueued ? dict.pause : dict.resume}
                    </Button>
                  )}
                  <Button
                    variant="outlined"
                    size="small"
                    onClick={() => void handleCancelActive()}
                    sx={{ height: 30, px: 1.5, fontSize: 12 }}
                  >
                    {dict.cancel}
                  </Button>
                </Box>
              </>
            )}
          </Box>
        </Box>
      ) : (
        <Box
          sx={{
            flex: 1,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <CircularProgress size={18} sx={{ color: "text.secondary" }} />
        </Box>
      )}
    </Box>
  );
}

function StatTile({
  label,
  value,
  bg,
  accent,
}: {
  label: string;
  value: string;
  bg: string;
  accent?: string;
}) {
  return (
    <Box
      sx={{
        display: "flex",
        flexDirection: "column",
        gap: 0.35,
        px: 1.25,
        py: 0.9,
        borderRadius: "8px",
        bgcolor: bg,
      }}
    >
      <Typography sx={{ fontSize: 10.5, color: "text.secondary", lineHeight: 1 }}>
        {label}
      </Typography>
      <Typography
        className="tabular"
        noWrap
        sx={{
          fontSize: 12.5,
          fontWeight: 600,
          letterSpacing: "-0.01em",
          color: accent || "text.primary",
          lineHeight: 1.2,
        }}
      >
        {value}
      </Typography>
    </Box>
  );
}

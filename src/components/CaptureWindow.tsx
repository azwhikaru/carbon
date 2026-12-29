import CloseRounded from "@mui/icons-material/CloseRounded";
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
import { useEffect, useRef, useState } from "react";
import type { Dict } from "../i18n";
import { api, onProgress, onTaskUpdated } from "../lib/api";
import {
  formatBytes,
  formatDuration,
  formatEta,
  formatSpeed,
} from "../lib/format";
import { AppleSwitch, subtleTrackBg } from "../theme";
import type { AppSettings, DownloadTask } from "../types";
import { CarbonLogo } from "./CarbonLogo";
import { CategoryBadge } from "./CategoryIcon";
import { ProgressVisual } from "./ProgressVisual";
import { SpeedChart } from "./SpeedChart";

interface CaptureWindowProps {
  initialTaskId?: string;
  confirmId?: string;
  settings: AppSettings;
  dict: Dict;
}

const MAX_CHART_SAMPLES = 60;

export function CaptureWindow({
  initialTaskId,
  confirmId,
  settings,
  dict,
}: CaptureWindowProps) {
  const theme = useTheme();
  const isDark = theme.palette.mode === "dark";

  const [inConfirmMode, setInConfirmMode] = useState(Boolean(confirmId));
  const activeTaskId = initialTaskId ?? confirmId ?? null;
  const [task, setTask] = useState<DownloadTask | null>(null);

  const [filename, setFilename] = useState("");
  const [saveDir, setSaveDir] = useState(settings.downloadDir);
  const [submitting, setSubmitting] = useState(false);
  const [closeWhenDone, setCloseWhenDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hashOpen, setHashOpen] = useState(false);
  const [hashLoading, setHashLoading] = useState(false);
  const [hashValue, setHashValue] = useState<string | null>(null);
  const [expectedHash, setExpectedHash] = useState("");
  const [hashCopied, setHashCopied] = useState(false);
  const focusedRef = useRef(false);
  const hydratedRef = useRef(false);

  const handleToggleVerify = async () => {
    if (!task || task.status !== "completed") return;
    if (hashOpen) {
      setHashOpen(false);
      return;
    }
    setHashOpen(true);
    if (hashValue) return;
    setHashLoading(true);
    try {
      const digest = await api.computeTaskSha256(task.id);
      setHashValue(digest);
    } catch {
      setHashValue(null);
    } finally {
      setHashLoading(false);
    }
  };

  const handleCopyHash = () => {
    if (!hashValue) return;
    void navigator.clipboard.writeText(hashValue);
    setHashCopied(true);
    window.setTimeout(() => setHashCopied(false), 1200);
  };

  const normalizedExpected = expectedHash.trim().toLowerCase();
  const hashMatches =
    hashValue && normalizedExpected.length > 0
      ? normalizedExpected === hashValue
      : null;

  useEffect(() => {
    if (!focusedRef.current) {
      focusedRef.current = true;
      void getCurrentWindow().setFocus().catch(() => {});
    }
  }, []);

  useEffect(() => {
    if (!activeTaskId) return;
    let cancelled = false;
    api
      .getTask(activeTaskId)
      .then((t) => {
        if (cancelled) return;
        if (t) {
          setTask(t);
          if (!hydratedRef.current) {
            hydratedRef.current = true;
            setFilename(t.filename);
            setSaveDir(t.saveDir || settings.downloadDir);
          }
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

    return () => {
      cancelled = true;
      for (const fn of unlisteners) fn();
    };
  }, [activeTaskId, settings.downloadDir]);

  // Smooth auto-close on finish if opted in
  useEffect(() => {
    if (closeWhenDone && task?.status === "completed") {
      const timer = window.setTimeout(() => {
        void getCurrentWindow().close();
      }, 900);
      return () => window.clearTimeout(timer);
    }
  }, [closeWhenDone, task?.status]);

  // Closing or cancelling NEVER removes the task from the main list — it stays paused for recovery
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
  const hasTotal = task?.totalSize !== null && (task?.totalSize ?? 0) > 0;
  const pct =
    task && hasTotal
      ? Math.min(100, Math.round((task.downloaded / (task.totalSize as number)) * 100))
      : isCompleted
        ? 100
        : 0;
  const etaStr = isDownloading ? formatEta(task?.eta) : "";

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
      className="anim-enter"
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
              color: isCompleted
                ? "success.main"
                : isError
                  ? "error.main"
                  : "text.secondary",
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
          className="anim-fade-slide"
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
                size={42}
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
          className="anim-fade-slide"
          sx={{
            display: "flex",
            flexDirection: "column",
            flex: 1,
            justifyContent: "space-between",
            px: 2.25,
            py: 1.75,
            gap: 1.5,
          }}
        >
          {/* Hero file row */}
          <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
            {isCompleted ? (
              <Box
                sx={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  width: 40,
                  height: 40,
                  flexShrink: 0,
                  borderRadius: "10px",
                  bgcolor: isDark
                    ? "rgba(48,209,88,0.16)"
                    : "rgba(34,197,94,0.12)",
                  color: "success.main",
                }}
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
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
                size={40}
                error={isError}
              />
            )}

            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography
                noWrap
                title={task.filename}
                sx={{
                  fontSize: 13.5,
                  fontWeight: 600,
                  letterSpacing: "-0.01em",
                  color: "text.primary",
                }}
              >
                {task.filename}
              </Typography>
              <Box
                sx={{
                  display: "flex",
                  alignItems: "center",
                  gap: 1.25,
                  mt: 0.25,
                }}
              >
                <Typography
                  className="tabular"
                  sx={{ fontSize: 11.5, color: "text.secondary" }}
                >
                  {isCompleted
                    ? formatBytes(task.totalSize ?? task.downloaded)
                    : hasTotal
                      ? `${formatBytes(task.downloaded)} / ${formatBytes(task.totalSize)}`
                      : formatBytes(task.downloaded)}
                </Typography>
                {!isCompleted && hasTotal && (
                  <Typography
                    className="tabular"
                    sx={{
                      fontSize: 11.5,
                      fontWeight: 500,
                      color: "text.secondary",
                    }}
                  >
                    {`${pct}%`}
                  </Typography>
                )}
                {isCompleted && stats.durationMs > 0 && (
                  <Typography
                    className="tabular"
                    sx={{ fontSize: 11.5, color: "text.secondary" }}
                  >
                    {formatDuration(stats.durationMs)}
                  </Typography>
                )}
              </Box>
            </Box>
          </Box>

          {/* Middle telemetry + Steam-style chart */}
          {isCompleted ? (
            <Box sx={{ display: "flex", flexDirection: "column", gap: 1.15 }}>
              <Box
                sx={{
                  display: "grid",
                  gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
                  gap: 1,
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

              {hashOpen ? (
                <Box
                  className="anim-fade-slide"
                  sx={{
                    display: "flex",
                    alignItems: "center",
                    gap: 1,
                    px: 1.25,
                    height: 116,
                    borderRadius: "9px",
                    bgcolor: subtleTrackBg(theme),
                  }}
                >
                  {hashLoading ? (
                    <Box
                      sx={{
                        flex: 1,
                        display: "flex",
                        justifyContent: "center",
                      }}
                    >
                      <CircularProgress
                        size={15}
                        sx={{ color: "text.secondary" }}
                      />
                    </Box>
                  ) : (
                    <Box
                      sx={{
                        display: "flex",
                        flexDirection: "column",
                        gap: 1,
                        width: "100%",
                      }}
                    >
                      <Tooltip title={hashCopied ? dict.copied : hashValue || ""}>
                        <Typography
                          onClick={handleCopyHash}
                          className="tabular"
                          sx={{
                            fontSize: 11.5,
                            fontFamily: "ui-monospace, Consolas, monospace",
                            color: hashCopied ? "success.main" : "text.primary",
                            cursor: "pointer",
                            wordBreak: "break-all",
                          }}
                        >
                          {hashCopied ? dict.copied : hashValue || "—"}
                        </Typography>
                      </Tooltip>
                      <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                        <InputBase
                          value={expectedHash}
                          onChange={(e) => setExpectedHash(e.target.value)}
                          placeholder="SHA-256"
                          sx={{
                            flex: 1,
                            minWidth: 0,
                            height: 28,
                            px: 1,
                            borderRadius: "6px",
                            bgcolor: "background.default",
                            fontSize: 11.5,
                            fontFamily: "ui-monospace, Consolas, monospace",
                            border: "1px solid",
                            borderColor:
                              hashMatches === true
                                ? "success.main"
                                : hashMatches === false
                                  ? "error.main"
                                  : "divider",
                          }}
                        />
                        {hashMatches !== null && (
                          <Typography
                            sx={{
                              fontSize: 11.5,
                              fontWeight: 600,
                              flexShrink: 0,
                              color: hashMatches ? "success.main" : "error.main",
                            }}
                          >
                            {hashMatches ? dict.matched : dict.mismatch}
                          </Typography>
                        )}
                      </Box>
                    </Box>
                  )}
                </Box>
              ) : (
                <Box
                  sx={{
                    p: 1.25,
                    borderRadius: "9px",
                    bgcolor: subtleTrackBg(theme),
                  }}
                >
                  <SpeedChart
                    samples={stats.samples}
                    height={96}
                    netLabel={dict.netSpeed}
                    diskLabel={dict.diskSpeed}
                  />
                </Box>
              )}
            </Box>
          ) : (
            <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
              {/* Live telemetry readout row */}
              <Box
                sx={{
                  display: "flex",
                  alignItems: "baseline",
                  justifyContent: "space-between",
                  minHeight: 22,
                  gap: 1.5,
                }}
              >
                <Box sx={{ display: "flex", alignItems: "baseline", gap: 2 }}>
                  <Box sx={{ display: "flex", alignItems: "center", gap: 0.65 }}>
                    <Box
                      sx={{
                        width: 7,
                        height: 7,
                        borderRadius: "2px",
                        bgcolor: isError ? "error.main" : "primary.main",
                      }}
                    />
                    <Typography
                      className="tabular"
                      sx={{
                        fontSize: 14.5,
                        fontWeight: 600,
                        letterSpacing: "-0.02em",
                        color: isDownloading
                          ? "text.primary"
                          : isError
                            ? "error.main"
                            : "text.secondary",
                      }}
                    >
                      {isDownloading
                        ? formatSpeed(task.speed)
                        : isError
                          ? task.error || dict.failed
                          : formatSpeed(0)}
                    </Typography>
                  </Box>

                  {!isError && (
                    <Box sx={{ display: "flex", alignItems: "center", gap: 0.6 }}>
                      <Box
                        sx={{
                          width: 7,
                          height: 7,
                          borderRadius: "50%",
                          bgcolor: "success.main",
                        }}
                      />
                      <Typography
                        className="tabular"
                        sx={{
                          fontSize: 12.5,
                          fontWeight: 500,
                          color: "text.secondary",
                        }}
                      >
                        {`${dict.diskSpeed} ${formatSpeed(task.diskSpeed || 0)}`}
                      </Typography>
                    </Box>
                  )}
                </Box>

                <Box sx={{ display: "flex", alignItems: "baseline", gap: 1.25 }}>
                  {stats.peakNetBps > 0 && (
                    <Typography
                      className="tabular"
                      sx={{ fontSize: 11, color: "text.secondary" }}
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
                  px: 1.25,
                  py: 1,
                  borderRadius: "9px",
                  bgcolor: subtleTrackBg(theme),
                }}
              >
                <SpeedChart
                  samples={stats.samples}
                  live
                  height={86}
                  netLabel={dict.netSpeed}
                  diskLabel={dict.diskSpeed}
                />
              </Box>

              {/* Inset progress bar or segment grid */}
              <Box
                sx={{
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
            }}
          >
            {isCompleted ? (
              <>
                <Box sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
                  <Button
                    variant="outlined"
                    size="small"
                    onClick={() => void api.revealTaskFile(task.id)}
                    sx={{ height: 30, px: 1.5, fontSize: 12 }}
                  >
                    {dict.showInFolder}
                  </Button>
                  <Tooltip title={dict.verify}>
                    <IconButton
                      aria-label={dict.verify}
                      onClick={() => void handleToggleVerify()}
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

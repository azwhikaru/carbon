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
import { formatBytes, formatEta, formatSpeed } from "../lib/format";
import { AppleSwitch, subtleTrackBg } from "../theme";
import type { AppSettings, DownloadTask } from "../types";
import { CarbonLogo } from "./CarbonLogo";
import { CategoryBadge } from "./CategoryIcon";
import { ProgressVisual } from "./ProgressVisual";

interface CaptureWindowProps {
  initialTaskId?: string;
  confirmId?: string;
  settings: AppSettings;
  dict: Dict;
}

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
  const shownRef = useRef(false);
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

  const ensureShown = () => {
    if (shownRef.current) return;
    shownRef.current = true;
    void getCurrentWindow().show();
    void getCurrentWindow().setFocus();
  };

  useEffect(() => {
    if (!activeTaskId) {
      ensureShown();
      return;
    }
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
        ensureShown();
      })
      .catch(() => {
        if (!cancelled) ensureShown();
      });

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
        setTask((prev) =>
          prev
            ? {
                ...prev,
                downloaded: hit.downloaded,
                totalSize: hit.totalSize,
                speed: hit.speed,
                eta: hit.eta,
                segments: hit.segments,
              }
            : prev
        );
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
      await api.pauseDownload(task.id);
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

  const headerTag = inConfirmMode
    ? dict.newDownload
    : isDownloading
      ? dict.active
      : isQueued
        ? dict.queued
        : isPaused
          ? dict.paused
          : isCompleted
            ? dict.completed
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
        /* Live Download Details Mode */
        <Box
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
          {/* Hero file row */}
          <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
            {isCompleted ? (
              <Box
                sx={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  width: 42,
                  height: 42,
                  flexShrink: 0,
                  borderRadius: "10px",
                  bgcolor: isDark
                    ? "rgba(48,209,88,0.16)"
                    : "rgba(34,197,94,0.12)",
                  color: "success.main",
                }}
              >
                <svg width="21" height="21" viewBox="0 0 24 24" fill="none">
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
                size={42}
                error={isError}
              />
            )}

            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography
                noWrap
                title={task.filename}
                sx={{
                  fontSize: 14,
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
                  gap: 1.5,
                  mt: 0.3,
                }}
              >
                <Typography
                  className="tabular"
                  sx={{ fontSize: 11.5, color: "text.secondary" }}
                >
                  {hasTotal
                    ? `${formatBytes(task.downloaded)} / ${formatBytes(task.totalSize)}`
                    : formatBytes(task.downloaded)}
                </Typography>
                {hasTotal && (
                  <Typography
                    className="tabular"
                    sx={{
                      fontSize: 11.5,
                      fontWeight: 500,
                      color: isCompleted ? "success.main" : "text.secondary",
                    }}
                  >
                    {`${pct}%`}
                  </Typography>
                )}
              </Box>
            </Box>
          </Box>

          {/* Clean telemetry + inset progress frame (or optional checksum strip when completed) */}
          <Box sx={{ display: "flex", flexDirection: "column", gap: 0.85 }}>
            <Box
              sx={{
                display: "flex",
                alignItems: "baseline",
                justifyContent: "space-between",
                minHeight: 20,
              }}
            >
              <Typography
                className="tabular"
                sx={{
                  fontSize: 15,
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
                    : ""}
              </Typography>
              {etaStr && (
                <Typography
                  className="tabular"
                  sx={{ fontSize: 12, color: "text.secondary" }}
                >
                  {etaStr}
                </Typography>
              )}
            </Box>

            {isCompleted && hashOpen ? (
              <Box
                className="anim-fade-slide"
                sx={{
                  display: "flex",
                  alignItems: "center",
                  gap: 1,
                  px: 1.25,
                  height: 36,
                  borderRadius: "9px",
                  bgcolor: subtleTrackBg(theme),
                }}
              >
                {hashLoading ? (
                  <CircularProgress size={13} sx={{ color: "text.secondary" }} />
                ) : (
                  <>
                    <Tooltip title={hashCopied ? dict.copied : hashValue || ""}>
                      <Typography
                        onClick={handleCopyHash}
                        className="tabular"
                        sx={{
                          fontSize: 11,
                          fontFamily: "ui-monospace, Consolas, monospace",
                          color: hashCopied ? "success.main" : "text.primary",
                          cursor: "pointer",
                          flexShrink: 0,
                        }}
                      >
                        {hashCopied
                          ? dict.copied
                          : hashValue
                            ? `${hashValue.slice(0, 12)}...${hashValue.slice(-8)}`
                            : "—"}
                      </Typography>
                    </Tooltip>
                    <InputBase
                      value={expectedHash}
                      onChange={(e) => setExpectedHash(e.target.value)}
                      placeholder="SHA-256"
                      sx={{
                        flex: 1,
                        minWidth: 0,
                        height: 24,
                        px: 0.9,
                        borderRadius: "6px",
                        bgcolor: "background.default",
                        fontSize: 11,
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
                          fontSize: 11,
                          fontWeight: 600,
                          flexShrink: 0,
                          color: hashMatches ? "success.main" : "error.main",
                        }}
                      >
                        {hashMatches ? dict.matched : dict.mismatch}
                      </Typography>
                    )}
                  </>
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
                <ProgressVisual
                  style={settings.progressStyle}
                  variant="window"
                  status={task.status}
                  downloaded={task.downloaded}
                  totalSize={task.totalSize}
                  segments={task.segments}
                />
              </Box>
            )}
          </Box>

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

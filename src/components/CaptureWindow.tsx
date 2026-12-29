import CloseRounded from "@mui/icons-material/CloseRounded";
import FolderOpenRounded from "@mui/icons-material/FolderOpenRounded";
import RemoveRounded from "@mui/icons-material/RemoveRounded";
import {
  Box,
  Button,
  Checkbox,
  CircularProgress,
  FormControlLabel,
  IconButton,
  InputBase,
  Typography,
  useTheme,
} from "@mui/material";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useRef, useState } from "react";
import type { Dict } from "../i18n";
import { api, onProgress, onTaskUpdated } from "../lib/api";
import { formatBytes, formatEta, formatSpeed } from "../lib/format";
import type { AppSettings, BridgeConfirmPayload, DownloadTask } from "../types";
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

  const [taskId, setTaskId] = useState<string | null>(initialTaskId ?? null);
  const [task, setTask] = useState<DownloadTask | null>(null);

  const [confirmPayload, setConfirmPayload] =
    useState<BridgeConfirmPayload | null>(null);
  const [filename, setFilename] = useState("");
  const [saveDir, setSaveDir] = useState(settings.downloadDir);
  const [probedSize, setProbedSize] = useState<number | null>(null);
  const [probing, setProbing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [closeWhenDone, setCloseWhenDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shownRef = useRef(false);

  const ensureShown = () => {
    if (shownRef.current) return;
    shownRef.current = true;
    void getCurrentWindow().show();
    void getCurrentWindow().setFocus();
  };

  useEffect(() => {
    if (settings.downloadDir && !saveDir) {
      setSaveDir(settings.downloadDir);
    }
  }, [settings.downloadDir, saveDir]);

  // Load confirm payload if opened in confirm mode
  useEffect(() => {
    if (!confirmId || taskId) return;
    let cancelled = false;
    api
      .getConfirmPayload(confirmId)
      .then((payload) => {
        if (cancelled) return;
        if (!payload) {
          void getCurrentWindow().close();
          return;
        }
        setConfirmPayload(payload);
        setFilename(payload.filename || "");
        setProbedSize(payload.totalSize);
        ensureShown();

        setProbing(true);
        api
          .probeUrl(payload.url, payload.headers)
          .then((res) => {
            if (cancelled) return;
            setProbedSize(res.totalSize);
            if (!payload.filename && res.filename) {
              setFilename(res.filename);
            }
          })
          .catch(() => {})
          .finally(() => {
            if (!cancelled) setProbing(false);
          });
      })
      .catch(() => {
        if (!cancelled) ensureShown();
      });

    return () => {
      cancelled = true;
    };
  }, [confirmId, taskId]);

  // Load task snapshot & subscribe to live updates
  useEffect(() => {
    if (!taskId) return;
    let cancelled = false;
    api
      .getTask(taskId)
      .then((t) => {
        if (cancelled) return;
        if (t) setTask(t);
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
        const hit = ticks.find((x) => x.id === taskId);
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
        if (updated.id === taskId) {
          setTask(updated);
        }
      })
    );

    return () => {
      cancelled = true;
      for (const fn of unlisteners) fn();
    };
  }, [taskId]);

  // Auto-close smoothly when finished if opted in
  useEffect(() => {
    if (closeWhenDone && task?.status === "completed") {
      const timer = window.setTimeout(() => {
        void getCurrentWindow().close();
      }, 900);
      return () => window.clearTimeout(timer);
    }
  }, [closeWhenDone, task?.status]);

  const handleClose = async () => {
    if (confirmId && !taskId) {
      void api.discardConfirmPayload(confirmId);
    }
    await getCurrentWindow().close();
  };

  const handleCancelActive = async () => {
    if (task && task.status !== "completed") {
      await api.deleteDownload(task.id, false);
    }
    await getCurrentWindow().close();
  };

  const handleStartConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmPayload || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const created = await api.addDownload({
        url: confirmPayload.url,
        filename: filename.trim() || undefined,
        saveDir: saveDir.trim() || undefined,
        headers: confirmPayload.headers,
        autoStart: true,
      });
      if (confirmId) void api.discardConfirmPayload(confirmId);
      setTask(created);
      setTaskId(created.id);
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

  const isConfirmMode = !taskId && Boolean(confirmPayload);
  const titleText = isConfirmMode
    ? dict.newDownload
    : task?.filename || "Carbon";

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

  return (
    <Box
      className="anim-enter"
      sx={{
        display: "flex",
        flexDirection: "column",
        height: "100vh",
        width: "100vw",
        overflow: "hidden",
        bgcolor: "background.default",
        border: "1px solid",
        borderColor: "divider",
      }}
    >
      {/* Compact frameless drag header */}
      <Box
        className="chrome"
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          height: 34,
          flexShrink: 0,
          pl: 1.5,
          pr: 0.75,
          bgcolor: "background.paper",
          borderBottom: "1px solid",
          borderColor: "divider",
          gap: 1,
        }}
      >
        <Box
          data-tauri-drag-region
          sx={{
            display: "flex",
            alignItems: "center",
            flex: 1,
            minWidth: 0,
            height: "100%",
            gap: 1,
          }}
        >
          <CarbonLogo size={15} />
          <Typography
            data-tauri-drag-region
            noWrap
            sx={{ fontSize: 12, fontWeight: 500, color: "text.primary" }}
          >
            {titleText}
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
                  : "rgba(255,59,48,0.1)",
              },
            }}
          >
            <CloseRounded sx={{ fontSize: 15 }} />
          </IconButton>
        </Box>
      </Box>

      {/* Body */}
      {isConfirmMode && confirmPayload ? (
        <Box
          component="form"
          onSubmit={handleStartConfirm}
          className="anim-fade-slide"
          sx={{
            display: "flex",
            flexDirection: "column",
            flex: 1,
            justifyContent: "space-between",
            p: 2,
          }}
        >
          <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
              <CategoryBadge
                filename={filename || confirmPayload.url}
                mime={confirmPayload.mime}
                size={40}
              />
              <Box sx={{ flex: 1, minWidth: 0 }}>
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
                    bgcolor: "background.paper",
                    fontSize: 12.5,
                  }}
                />
                <Box
                  sx={{
                    display: "flex",
                    alignItems: "center",
                    gap: 1,
                    mt: 0.5,
                    minHeight: 16,
                  }}
                >
                  {probing ? (
                    <CircularProgress size={11} sx={{ color: "text.secondary" }} />
                  ) : (
                    probedSize !== null && (
                      <Typography
                        className="tabular"
                        sx={{ fontSize: 11, color: "text.secondary" }}
                      >
                        {formatBytes(probedSize)}
                      </Typography>
                    )
                  )}
                </Box>
              </Box>
            </Box>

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
                  bgcolor: "background.paper",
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
                  bgcolor: "background.paper",
                  color: "text.secondary",
                }}
              >
                <FolderOpenRounded sx={{ fontSize: 16 }} />
              </IconButton>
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
        <Box
          className="anim-fade-slide"
          sx={{
            display: "flex",
            flexDirection: "column",
            flex: 1,
            justifyContent: "space-between",
            p: 2,
          }}
        >
          {/* File header + status metric */}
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
                    ? "rgba(48,209,88,0.18)"
                    : "rgba(52,199,89,0.12)",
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
                sx={{ fontSize: 13.5, fontWeight: 500, color: "text.primary" }}
              >
                {task.filename}
              </Typography>
              <Box
                sx={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 1,
                  mt: 0.25,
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

                <Typography
                  className="tabular"
                  sx={{
                    fontSize: 11.5,
                    fontWeight: 500,
                    color: isDownloading
                      ? "primary.main"
                      : isCompleted
                        ? "success.main"
                        : isError
                          ? "error.main"
                          : "text.secondary",
                  }}
                >
                  {isDownloading
                    ? `${formatSpeed(task.speed)}${
                        task.eta !== null ? ` · ${formatEta(task.eta)}` : ""
                      } · ${pct}%`
                    : isQueued
                      ? dict.queued
                      : isPaused
                        ? `${dict.paused} · ${pct}%`
                        : isCompleted
                          ? dict.completed
                          : dict.failed}
                </Typography>
              </Box>
            </Box>
          </Box>

          {/* Animated Progress Bar or BitComet/GitHub Block Grid */}
          <Box sx={{ my: 1 }}>
            <ProgressVisual
              style={settings.progressStyle}
              variant="window"
              status={task.status}
              downloaded={task.downloaded}
              totalSize={task.totalSize}
              segments={task.segments}
            />
          </Box>

          {/* Error detail if failed */}
          {isError && task.error && (
            <Typography
              noWrap
              title={task.error}
              sx={{ fontSize: 11, color: "error.main", mb: 0.5 }}
            >
              {task.error}
            </Typography>
          )}

          {/* Footer controls */}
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
                <Button
                  variant="outlined"
                  size="small"
                  onClick={() => void api.revealTaskFile(task.id)}
                  sx={{ height: 30, px: 1.5, fontSize: 12 }}
                >
                  {dict.showInFolder}
                </Button>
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
                <FormControlLabel
                  control={
                    <Checkbox
                      size="small"
                      checked={closeWhenDone}
                      onChange={(_, v) => setCloseWhenDone(v)}
                      sx={{ p: 0.5 }}
                    />
                  }
                  label={
                    <Typography sx={{ fontSize: 11.5, color: "text.secondary" }}>
                      {dict.closeWhenDone}
                    </Typography>
                  }
                  sx={{ m: 0 }}
                />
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

import CloseRounded from "@mui/icons-material/CloseRounded";
import FolderOpenRounded from "@mui/icons-material/FolderOpenRounded";
import PauseRounded from "@mui/icons-material/PauseRounded";
import PlayArrowRounded from "@mui/icons-material/PlayArrowRounded";
import RefreshRounded from "@mui/icons-material/RefreshRounded";
import { Box, IconButton, Tooltip, Typography, useTheme } from "@mui/material";
import type { Dict } from "../i18n";
import {
  formatBytes,
  formatEta,
  formatShortTime,
  formatSpeed,
  pathBasename,
} from "../lib/format";
import type { DownloadTask, ProgressStyle } from "../types";
import { CategoryBadge } from "./CategoryIcon";
import { ProgressVisual } from "./ProgressVisual";

interface DownloadRowProps {
  task: DownloadTask;
  progressStyle: ProgressStyle;
  selected: boolean;
  dict: Dict;
  onSelect: () => void;
  onDoubleClick: () => void;
  onContextMenu: (e: React.MouseEvent) => void;
  onPause: () => void;
  onResume: () => void;
  onRetry: () => void;
  onReveal: () => void;
  onRemove: () => void;
}

export function DownloadRow({
  task,
  progressStyle,
  selected,
  dict,
  onSelect,
  onDoubleClick,
  onContextMenu,
  onPause,
  onResume,
  onRetry,
  onReveal,
  onRemove,
}: DownloadRowProps) {
  const theme = useTheme();
  const isDark = theme.palette.mode === "dark";

  const isDownloading = task.status === "downloading";
  const isPaused = task.status === "paused";
  const isQueued = task.status === "queued";
  const isCompleted = task.status === "completed";
  const isError = task.status === "error";

  const hasTotal = task.totalSize !== null && task.totalSize > 0;
  const pct = hasTotal
    ? Math.min(100, Math.round((task.downloaded / (task.totalSize as number)) * 100))
    : 0;

  let rightMetric = "";
  let rightColor = "text.secondary";
  if (isDownloading) {
    const etaStr = formatEta(task.eta);
    rightMetric = etaStr
      ? `${formatSpeed(task.speed)} · ${etaStr}`
      : formatSpeed(task.speed);
    rightColor = "primary.main";
  } else if (isQueued) {
    rightMetric = dict.queued;
  } else if (isPaused) {
    rightMetric = dict.paused;
  } else if (isError) {
    rightMetric = dict.failed;
    rightColor = "error.main";
  } else if (isCompleted) {
    rightMetric = formatBytes(task.totalSize ?? task.downloaded);
  }

  const alwaysShowActions = isDownloading || isQueued || isError || selected;

  return (
    <Box
      role="option"
      aria-selected={selected}
      onClick={onSelect}
      onDoubleClick={onDoubleClick}
      onContextMenu={onContextMenu}
      sx={{
        display: "flex",
        alignItems: "center",
        height: 58,
        gap: 1.5,
        px: 1.5,
        py: 1,
        borderRadius: "10px",
        bgcolor: "background.paper",
        border: "1px solid",
        borderColor: selected
          ? isDark
            ? "rgba(10,132,255,0.48)"
            : "rgba(0,122,255,0.38)"
          : "divider",
        cursor: "default",
        transition: "border-color 120ms ease, background-color 120ms ease",
        "&:hover": {
          borderColor: selected
            ? isDark
              ? "rgba(10,132,255,0.58)"
              : "rgba(0,122,255,0.46)"
            : isDark
              ? "rgba(255,255,255,0.14)"
              : "rgba(0,0,0,0.12)",
        },
        "& .row-actions": {
          opacity: alwaysShowActions ? 1 : 0,
          transition: "opacity 120ms ease",
        },
        "&:hover .row-actions, &:focus-within .row-actions": {
          opacity: 1,
        },
      }}
    >
      <CategoryBadge
        filename={task.filename}
        mime={task.mime}
        size={34}
        error={isError}
      />

      <Box
        sx={{
          display: "flex",
          flexDirection: "column",
          flex: 1,
          minWidth: 0,
          gap: 0.65,
        }}
      >
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 1.5,
          }}
        >
          <Typography
            noWrap
            title={task.filename}
            sx={{
              fontSize: 13,
              fontWeight: 500,
              color: "text.primary",
              lineHeight: 1.25,
            }}
          >
            {task.filename}
          </Typography>

          <Tooltip title={isError && task.error ? task.error : ""}>
            <Typography
              className="tabular"
              sx={{
                flexShrink: 0,
                fontSize: 11.5,
                fontWeight: isDownloading || isError ? 500 : 400,
                color: rightColor,
              }}
            >
              {rightMetric}
            </Typography>
          </Tooltip>
        </Box>

        {isCompleted ? (
          <Typography
            className="tabular"
            sx={{ fontSize: 11, color: "text.secondary" }}
          >
            {`${pathBasename(task.saveDir)} · ${formatShortTime(task.completedAt)}`}
          </Typography>
        ) : (
          <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
            <ProgressVisual
              style={progressStyle}
              variant="row"
              status={task.status}
              downloaded={task.downloaded}
              totalSize={task.totalSize}
              segments={task.segments}
            />
            <Typography
              className="tabular"
              sx={{
                flexShrink: 0,
                fontSize: 11,
                color: "text.secondary",
                minWidth: hasTotal ? 108 : 54,
                textAlign: "right",
              }}
            >
              {hasTotal
                ? `${formatBytes(task.downloaded)} / ${formatBytes(task.totalSize)} · ${pct}%`
                : formatBytes(task.downloaded)}
            </Typography>
          </Box>
        )}
      </Box>

      <Box
        className="row-actions"
        sx={{ display: "flex", alignItems: "center", gap: 0.25, flexShrink: 0 }}
      >
        {(isDownloading || isQueued) && (
          <Tooltip title={dict.pause}>
            <IconButton
              aria-label={dict.pause}
              onClick={(e) => {
                e.stopPropagation();
                onPause();
              }}
              sx={{ width: 26, height: 26, color: "text.secondary" }}
            >
              <PauseRounded sx={{ fontSize: 16 }} />
            </IconButton>
          </Tooltip>
        )}

        {isPaused && (
          <Tooltip title={dict.resume}>
            <IconButton
              aria-label={dict.resume}
              onClick={(e) => {
                e.stopPropagation();
                onResume();
              }}
              sx={{ width: 26, height: 26, color: "primary.main" }}
            >
              <PlayArrowRounded sx={{ fontSize: 17 }} />
            </IconButton>
          </Tooltip>
        )}

        {isError && (
          <Tooltip title={dict.retry}>
            <IconButton
              aria-label={dict.retry}
              onClick={(e) => {
                e.stopPropagation();
                onRetry();
              }}
              sx={{ width: 26, height: 26, color: "error.main" }}
            >
              <RefreshRounded sx={{ fontSize: 16 }} />
            </IconButton>
          </Tooltip>
        )}

        {isCompleted && (
          <Tooltip title={dict.showInFolder}>
            <IconButton
              aria-label={dict.showInFolder}
              onClick={(e) => {
                e.stopPropagation();
                onReveal();
              }}
              sx={{ width: 26, height: 26, color: "text.secondary" }}
            >
              <FolderOpenRounded sx={{ fontSize: 15 }} />
            </IconButton>
          </Tooltip>
        )}

        <Tooltip title={dict.remove}>
          <IconButton
            aria-label={dict.remove}
            onClick={(e) => {
              e.stopPropagation();
              onRemove();
            }}
            sx={{
              width: 26,
              height: 26,
              color: "text.secondary",
              "&:hover": {
                color: "error.main",
                bgcolor: isDark
                  ? "rgba(255,69,58,0.14)"
                  : "rgba(255,59,48,0.08)",
              },
            }}
          >
            <CloseRounded sx={{ fontSize: 15 }} />
          </IconButton>
        </Tooltip>
      </Box>
    </Box>
  );
}

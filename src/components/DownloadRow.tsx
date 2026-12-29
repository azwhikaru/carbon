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

  const etaStr = isDownloading ? formatEta(task.eta) : "";
  const alwaysShowActions = isDownloading || isQueued || isError || selected;

  return (
    <Box
      role="option"
      aria-selected={selected}
      onClick={onSelect}
      onDoubleClick={onDoubleClick}
      onContextMenu={onContextMenu}
      sx={{
        position: "relative",
        display: "flex",
        alignItems: "center",
        height: 62,
        gap: 1.5,
        px: 2.5,
        cursor: "default",
        bgcolor: selected ? "action.selected" : "transparent",
        transition: "background-color 110ms ease",
        "&:hover": {
          bgcolor: selected ? "action.selected" : "action.hover",
        },
        "&::after": {
          content: '""',
          position: "absolute",
          left: 68,
          right: 20,
          bottom: 0,
          height: "1px",
          bgcolor: "divider",
        },
        "& .row-actions": {
          opacity: alwaysShowActions ? 1 : 0,
          transition: "opacity 110ms ease",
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
          gap: 0.7,
        }}
      >
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 2,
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

          <Box sx={{ display: "flex", alignItems: "center", gap: 1.25, flexShrink: 0 }}>
            {isDownloading && (
              <>
                <Typography
                  className="tabular"
                  sx={{ fontSize: 11.5, fontWeight: 500, color: "primary.main" }}
                >
                  {formatSpeed(task.speed)}
                </Typography>
                {etaStr && (
                  <Typography
                    className="tabular"
                    sx={{ fontSize: 11, color: "text.secondary" }}
                  >
                    {etaStr}
                  </Typography>
                )}
              </>
            )}

            {isQueued && (
              <Typography sx={{ fontSize: 11.5, color: "text.secondary" }}>
                {dict.queued}
              </Typography>
            )}

            {isPaused && (
              <Typography sx={{ fontSize: 11.5, color: "text.secondary" }}>
                {dict.paused}
              </Typography>
            )}

            {isError && (
              <Tooltip title={task.error || ""}>
                <Typography
                  sx={{ fontSize: 11.5, fontWeight: 500, color: "error.main" }}
                >
                  {dict.failed}
                </Typography>
              </Tooltip>
            )}

            {isCompleted && (
              <Typography
                className="tabular"
                sx={{ fontSize: 11.5, color: "text.secondary" }}
              >
                {formatBytes(task.totalSize ?? task.downloaded)}
              </Typography>
            )}
          </Box>
        </Box>

        {isCompleted ? (
          <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
            <Typography sx={{ fontSize: 11, color: "text.secondary" }}>
              {pathBasename(task.saveDir)}
            </Typography>
            <Typography
              className="tabular"
              sx={{ fontSize: 11, color: "text.secondary", opacity: 0.78 }}
            >
              {formatShortTime(task.completedAt)}
            </Typography>
          </Box>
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
            <Box
              sx={{
                display: "flex",
                alignItems: "center",
                justifyContent: "flex-end",
                gap: 1,
                flexShrink: 0,
                minWidth: hasTotal ? 116 : 56,
              }}
            >
              <Typography
                className="tabular"
                sx={{ fontSize: 11, color: "text.secondary" }}
              >
                {hasTotal
                  ? `${formatBytes(task.downloaded)} / ${formatBytes(task.totalSize)}`
                  : formatBytes(task.downloaded)}
              </Typography>
              {hasTotal && (
                <Typography
                  className="tabular"
                  sx={{
                    fontSize: 11,
                    fontWeight: 500,
                    color: "text.secondary",
                    minWidth: 28,
                    textAlign: "right",
                  }}
                >
                  {`${pct}%`}
                </Typography>
              )}
            </Box>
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
                  : "rgba(239,68,68,0.08)",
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

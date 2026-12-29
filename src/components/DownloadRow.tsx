import AppsRounded from "@mui/icons-material/AppsRounded";
import CloseRounded from "@mui/icons-material/CloseRounded";
import CodeRounded from "@mui/icons-material/CodeRounded";
import DescriptionRounded from "@mui/icons-material/DescriptionRounded";
import ErrorOutlineRounded from "@mui/icons-material/ErrorOutlineRounded";
import FolderOpenRounded from "@mui/icons-material/FolderOpenRounded";
import ImageRounded from "@mui/icons-material/ImageRounded";
import InsertDriveFileRounded from "@mui/icons-material/InsertDriveFileRounded";
import Inventory2Rounded from "@mui/icons-material/Inventory2Rounded";
import MovieRounded from "@mui/icons-material/MovieRounded";
import MusicNoteRounded from "@mui/icons-material/MusicNoteRounded";
import PauseRounded from "@mui/icons-material/PauseRounded";
import PlayArrowRounded from "@mui/icons-material/PlayArrowRounded";
import RefreshRounded from "@mui/icons-material/RefreshRounded";
import {
  Box,
  IconButton,
  LinearProgress,
  Tooltip,
  Typography,
  useTheme,
} from "@mui/material";
import type { Dict } from "../i18n";
import {
  formatBytes,
  formatEta,
  formatShortTime,
  formatSpeed,
  getFileCategory,
  type FileCategory,
} from "../lib/format";
import type { DownloadTask } from "../types";

const CATEGORY_STYLE: Record<
  FileCategory,
  { color: string; bgLight: string; bgDark: string }
> = {
  video: {
    color: "#AF52DE",
    bgLight: "rgba(175,82,222,0.1)",
    bgDark: "rgba(191,90,242,0.18)",
  },
  audio: {
    color: "#FF2D55",
    bgLight: "rgba(255,45,85,0.1)",
    bgDark: "rgba(255,55,95,0.18)",
  },
  image: {
    color: "#FF9500",
    bgLight: "rgba(255,149,0,0.11)",
    bgDark: "rgba(255,159,10,0.18)",
  },
  archive: {
    color: "#5856D6",
    bgLight: "rgba(88,86,214,0.1)",
    bgDark: "rgba(94,92,230,0.18)",
  },
  doc: {
    color: "#007AFF",
    bgLight: "rgba(0,122,255,0.1)",
    bgDark: "rgba(10,132,255,0.18)",
  },
  app: {
    color: "#34C759",
    bgLight: "rgba(52,199,89,0.11)",
    bgDark: "rgba(48,209,88,0.18)",
  },
  code: {
    color: "#32ADE6",
    bgLight: "rgba(50,173,230,0.11)",
    bgDark: "rgba(100,210,255,0.18)",
  },
  file: {
    color: "#8E8E93",
    bgLight: "rgba(142,142,147,0.1)",
    bgDark: "rgba(152,152,157,0.16)",
  },
};

function CategoryIcon({ category }: { category: FileCategory }) {
  const sx = { fontSize: 20 };
  switch (category) {
    case "video":
      return <MovieRounded sx={sx} />;
    case "audio":
      return <MusicNoteRounded sx={sx} />;
    case "image":
      return <ImageRounded sx={sx} />;
    case "archive":
      return <Inventory2Rounded sx={sx} />;
    case "doc":
      return <DescriptionRounded sx={sx} />;
    case "app":
      return <AppsRounded sx={sx} />;
    case "code":
      return <CodeRounded sx={sx} />;
    default:
      return <InsertDriveFileRounded sx={sx} />;
  }
}

interface DownloadRowProps {
  task: DownloadTask;
  selected: boolean;
  dict: Dict;
  onSelect: () => void;
  onContextMenu: (e: React.MouseEvent) => void;
  onPause: () => void;
  onResume: () => void;
  onRetry: () => void;
  onOpen: () => void;
  onReveal: () => void;
  onRemove: () => void;
}

export function DownloadRow({
  task,
  selected,
  dict,
  onSelect,
  onContextMenu,
  onPause,
  onResume,
  onRetry,
  onOpen,
  onReveal,
  onRemove,
}: DownloadRowProps) {
  const theme = useTheme();
  const isDark = theme.palette.mode === "dark";
  const category = getFileCategory(task.filename, task.mime);
  const catStyle = CATEGORY_STYLE[category];

  const isDownloading = task.status === "downloading";
  const isPaused = task.status === "paused";
  const isQueued = task.status === "queued";
  const isCompleted = task.status === "completed";
  const isError = task.status === "error";

  const hasTotal = task.totalSize !== null && task.totalSize > 0;
  const pct = hasTotal
    ? Math.min(100, (task.downloaded / (task.totalSize as number)) * 100)
    : 0;

  const etaStr = formatEta(task.eta);
  const barColor = isError
    ? theme.palette.error.main
    : isPaused
      ? isDark
        ? "rgba(152,152,157,0.5)"
        : "rgba(142,142,147,0.55)"
      : theme.palette.primary.main;

  const trackColor = isDark
    ? "rgba(255,255,255,0.08)"
    : "rgba(0,0,0,0.06)";

  const alwaysShowActions = isDownloading || isQueued || isError || selected;

  return (
    <Box
      role="option"
      aria-selected={selected}
      onClick={onSelect}
      onDoubleClick={() => {
        if (isCompleted) onOpen();
      }}
      onContextMenu={onContextMenu}
      sx={{
        display: "flex",
        alignItems: "center",
        gap: 1.5,
        px: 1.75,
        py: 1.25,
        borderRadius: "14px",
        bgcolor: "background.paper",
        border: "1px solid",
        borderColor: selected
          ? isDark
            ? "rgba(10,132,255,0.45)"
            : "rgba(0,122,255,0.35)"
          : "divider",
        boxShadow: selected
          ? isDark
            ? "0 4px 16px rgba(0,0,0,0.32)"
            : "0 4px 16px rgba(0,122,255,0.08)"
          : isDark
            ? "0 1px 2px rgba(0,0,0,0.2)"
            : "0 1px 3px rgba(0,0,0,0.03)",
        cursor: "default",
        transition:
          "border-color 140ms ease, box-shadow 140ms ease, background-color 140ms ease",
        "&:hover": {
          boxShadow: isDark
            ? "0 4px 14px rgba(0,0,0,0.28)"
            : "0 4px 14px rgba(0,0,0,0.06)",
        },
        "& .row-actions": {
          opacity: alwaysShowActions ? 1 : 0,
          transition: "opacity 140ms ease",
        },
        "&:hover .row-actions, &:focus-within .row-actions": {
          opacity: 1,
        },
      }}
    >
      {/* Category squircle */}
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          width: 40,
          height: 40,
          flexShrink: 0,
          borderRadius: "11px",
          bgcolor: isError
            ? isDark
              ? "rgba(255,69,58,0.16)"
              : "rgba(255,59,48,0.1)"
            : isDark
              ? catStyle.bgDark
              : catStyle.bgLight,
          color: isError ? "error.main" : catStyle.color,
        }}
      >
        <CategoryIcon category={category} />
      </Box>

      {/* Main info */}
      <Box
        sx={{
          display: "flex",
          flexDirection: "column",
          flex: 1,
          minWidth: 0,
          gap: 0.75,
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
              fontSize: 13.5,
              fontWeight: 500,
              color: "text.primary",
              letterSpacing: "-0.01em",
              lineHeight: 1.3,
            }}
          >
            {task.filename}
          </Typography>

          {isDownloading && (
            <Typography
              className="tabular"
              sx={{
                flexShrink: 0,
                fontSize: 11.5,
                fontWeight: 500,
                color: "primary.main",
              }}
            >
              {etaStr
                ? `${formatSpeed(task.speed)} · ${etaStr}`
                : formatSpeed(task.speed)}
            </Typography>
          )}

          {isCompleted && (
            <Typography
              className="tabular"
              sx={{
                flexShrink: 0,
                fontSize: 12,
                color: "text.secondary",
              }}
            >
              {formatBytes(task.totalSize ?? task.downloaded)}
            </Typography>
          )}

          {isError && (
            <Tooltip title={task.error || dict.failed}>
              <ErrorOutlineRounded
                sx={{ flexShrink: 0, fontSize: 16, color: "error.main" }}
              />
            </Tooltip>
          )}
        </Box>

        {isCompleted ? (
          <Typography
            className="tabular"
            sx={{ fontSize: 11, color: "text.secondary", opacity: 0.8 }}
          >
            {formatShortTime(task.completedAt)}
          </Typography>
        ) : (
          <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
            {isQueued || (isDownloading && !hasTotal) ? (
              <LinearProgress
                sx={{
                  flex: 1,
                  height: 4,
                  borderRadius: 999,
                  bgcolor: trackColor,
                  "& .MuiLinearProgress-bar": {
                    borderRadius: 999,
                    bgcolor: barColor,
                  },
                }}
              />
            ) : (
              <Box
                sx={{
                  position: "relative",
                  flex: 1,
                  height: 4,
                  borderRadius: 999,
                  overflow: "hidden",
                  bgcolor: trackColor,
                }}
              >
                {hasTotal && task.segments.length > 0 ? (
                  task.segments.map((seg) => {
                    const total = task.totalSize as number;
                    const leftPct = (seg.start / total) * 100;
                    const widthPct = (seg.downloaded / total) * 100;
                    if (widthPct <= 0) return null;
                    return (
                      <Box
                        key={seg.id}
                        sx={{
                          position: "absolute",
                          top: 0,
                          bottom: 0,
                          left: `${leftPct}%`,
                          width: `${widthPct}%`,
                          bgcolor: barColor,
                          transition: "width 140ms linear",
                        }}
                      />
                    );
                  })
                ) : (
                  <Box
                    sx={{
                      height: "100%",
                      width: `${pct}%`,
                      borderRadius: 999,
                      bgcolor: barColor,
                      transition: "width 140ms linear",
                    }}
                  />
                )}
              </Box>
            )}

            <Typography
              className="tabular"
              sx={{
                flexShrink: 0,
                fontSize: 11,
                color: "text.secondary",
                opacity: 0.85,
              }}
            >
              {hasTotal
                ? `${formatBytes(task.downloaded)} / ${formatBytes(task.totalSize)}`
                : formatBytes(task.downloaded)}
            </Typography>
          </Box>
        )}
      </Box>

      {/* Action buttons */}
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
              sx={{ width: 30, height: 30, color: "text.secondary" }}
            >
              <PauseRounded sx={{ fontSize: 18 }} />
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
              sx={{ width: 30, height: 30, color: "primary.main" }}
            >
              <PlayArrowRounded sx={{ fontSize: 19 }} />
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
              sx={{ width: 30, height: 30, color: "error.main" }}
            >
              <RefreshRounded sx={{ fontSize: 18 }} />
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
              sx={{ width: 30, height: 30, color: "text.secondary" }}
            >
              <FolderOpenRounded sx={{ fontSize: 17 }} />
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
              width: 30,
              height: 30,
              color: "text.secondary",
              "&:hover": {
                color: "error.main",
                bgcolor: isDark
                  ? "rgba(255,69,58,0.14)"
                  : "rgba(255,59,48,0.08)",
              },
            }}
          >
            <CloseRounded sx={{ fontSize: 17 }} />
          </IconButton>
        </Tooltip>
      </Box>
    </Box>
  );
}

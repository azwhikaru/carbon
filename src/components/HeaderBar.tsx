import AddRounded from "@mui/icons-material/AddRounded";
import CleaningServicesRounded from "@mui/icons-material/CleaningServicesRounded";
import CloseRounded from "@mui/icons-material/CloseRounded";
import PauseRounded from "@mui/icons-material/PauseRounded";
import PlayArrowRounded from "@mui/icons-material/PlayArrowRounded";
import RefreshRounded from "@mui/icons-material/RefreshRounded";
import RemoveRounded from "@mui/icons-material/RemoveRounded";
import SearchRounded from "@mui/icons-material/SearchRounded";
import {
  Box,
  Button,
  IconButton,
  InputBase,
  Tooltip,
  Typography,
  useTheme,
} from "@mui/material";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { Dict } from "../i18n";
import { subtleTrackBg } from "../theme";
import type { NavView } from "../types";

interface HeaderBarProps {
  platform: string;
  view: NavView;
  search: string;
  searchRef: React.RefObject<HTMLInputElement | null>;
  onSearchChange: (value: string) => void;
  downloadingCount: number;
  pausedCount: number;
  failedCount: number;
  completedCount: number;
  onPauseAll: () => void;
  onResumeAll: () => void;
  onRetryAllFailed: () => void;
  onClearCompleted: () => void;
  onOpenNew: () => void;
  onHide: () => void;
  dict: Dict;
}

export function HeaderBar({
  platform,
  view,
  search,
  searchRef,
  onSearchChange,
  downloadingCount,
  pausedCount,
  failedCount,
  completedCount,
  onPauseAll,
  onResumeAll,
  onRetryAllFailed,
  onClearCompleted,
  onOpenNew,
  onHide,
  dict,
}: HeaderBarProps) {
  const theme = useTheme();
  const isMac = platform === "macos";
  const isDark = theme.palette.mode === "dark";

  const title =
    view === "settings"
      ? dict.settings
      : view === "active"
        ? dict.active
        : view === "completed"
          ? dict.completed
          : dict.all;

  return (
    <Box
      component="header"
      className="chrome"
      sx={{
        display: "flex",
        alignItems: "center",
        height: 46,
        flexShrink: 0,
        pl: 2.5,
        pr: isMac ? 2 : 1,
        bgcolor: "background.default",
        borderBottom: "1px solid",
        borderColor: "divider",
        gap: 1.25,
      }}
    >
      <Typography
        data-tauri-drag-region
        sx={{
          fontSize: 13.5,
          fontWeight: 600,
          letterSpacing: "-0.015em",
          color: "text.primary",
          flexShrink: 0,
        }}
      >
        {title}
      </Typography>

      {/* Drag spacer */}
      <Box data-tauri-drag-region sx={{ flex: 1, height: "100%" }} />

      {view !== "settings" && (
        <Box sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
          {downloadingCount > 0 && (
            <Tooltip title={dict.pauseAll}>
              <IconButton
                aria-label={dict.pauseAll}
                onClick={onPauseAll}
                sx={{ width: 28, height: 28, color: "text.secondary" }}
              >
                <PauseRounded sx={{ fontSize: 16 }} />
              </IconButton>
            </Tooltip>
          )}

          {pausedCount > 0 && (
            <Tooltip title={dict.resumeAll}>
              <IconButton
                aria-label={dict.resumeAll}
                onClick={onResumeAll}
                sx={{ width: 28, height: 28, color: "text.secondary" }}
              >
                <PlayArrowRounded sx={{ fontSize: 17 }} />
              </IconButton>
            </Tooltip>
          )}

          {failedCount > 0 && (
            <Tooltip title={dict.retryFailed}>
              <IconButton
                aria-label={dict.retryFailed}
                onClick={onRetryAllFailed}
                sx={{ width: 28, height: 28, color: "error.main" }}
              >
                <RefreshRounded sx={{ fontSize: 16 }} />
              </IconButton>
            </Tooltip>
          )}

          {completedCount > 0 && view === "completed" && (
            <Tooltip title={dict.clearCompleted}>
              <IconButton
                aria-label={dict.clearCompleted}
                onClick={onClearCompleted}
                sx={{ width: 28, height: 28, color: "text.secondary" }}
              >
                <CleaningServicesRounded sx={{ fontSize: 15 }} />
              </IconButton>
            </Tooltip>
          )}

          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              width: 152,
              height: 28,
              px: 1,
              gap: 0.65,
              borderRadius: "7px",
              bgcolor: subtleTrackBg(theme),
            }}
          >
            <SearchRounded sx={{ fontSize: 14, color: "text.secondary" }} />
            <InputBase
              inputRef={searchRef}
              value={search}
              placeholder={dict.search}
              onChange={(e) => onSearchChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") onSearchChange("");
              }}
              sx={{
                flex: 1,
                bgcolor: "transparent",
                fontSize: 12,
                "& input": { p: 0 },
              }}
            />
            {search && (
              <IconButton
                aria-label={dict.cancel}
                onClick={() => onSearchChange("")}
                sx={{ width: 18, height: 18, color: "text.secondary" }}
              >
                <CloseRounded sx={{ fontSize: 12 }} />
              </IconButton>
            )}
          </Box>

          <Button
            variant="contained"
            size="small"
            onClick={onOpenNew}
            startIcon={<AddRounded sx={{ fontSize: "15px !important" }} />}
            sx={{
              height: 28,
              px: 1.25,
              fontSize: 12,
              borderRadius: "7px",
              "& .MuiButton-startIcon": { mr: 0.35, ml: -0.2 },
            }}
          >
            {dict.newTask}
          </Button>
        </Box>
      )}

      {!isMac && (
        <Box sx={{ display: "flex", alignItems: "center", gap: 0.25, pl: 0.75 }}>
          <Box
            sx={{
              width: "1px",
              height: 14,
              mr: 0.5,
              bgcolor: "divider",
            }}
          />
          <Tooltip title={dict.minimize}>
            <IconButton
              aria-label={dict.minimize}
              onClick={() => void getCurrentWindow().minimize()}
              sx={{ width: 28, height: 28, color: "text.secondary" }}
            >
              <RemoveRounded sx={{ fontSize: 16 }} />
            </IconButton>
          </Tooltip>
          <Tooltip title={dict.hide}>
            <IconButton
              aria-label={dict.hide}
              onClick={onHide}
              sx={{
                width: 28,
                height: 28,
                color: "text.secondary",
                "&:hover": {
                  color: "error.main",
                  bgcolor: isDark
                    ? "rgba(255,69,58,0.14)"
                    : "rgba(255,59,48,0.1)",
                },
              }}
            >
              <CloseRounded sx={{ fontSize: 16 }} />
            </IconButton>
          </Tooltip>
        </Box>
      )}
    </Box>
  );
}

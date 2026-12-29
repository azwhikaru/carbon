import AddRounded from "@mui/icons-material/AddRounded";
import CloseRounded from "@mui/icons-material/CloseRounded";
import DeleteOutlineRounded from "@mui/icons-material/DeleteOutlineRounded";
import DeleteSweepRounded from "@mui/icons-material/DeleteSweepRounded";
import PauseRounded from "@mui/icons-material/PauseRounded";
import PlayArrowRounded from "@mui/icons-material/PlayArrowRounded";
import RefreshRounded from "@mui/icons-material/RefreshRounded";
import RemoveRounded from "@mui/icons-material/RemoveRounded";
import SearchRounded from "@mui/icons-material/SearchRounded";
import SelectAllRounded from "@mui/icons-material/SelectAllRounded";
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
  filteredCount: number;
  downloadingCount: number;
  pausedCount: number;
  failedCount: number;
  completedCount: number;
  selectedCount: number;
  allSelected: boolean;
  selectedActiveCount: number;
  selectedPausedCount: number;
  onToggleSelectAll: () => void;
  onClearSelection: () => void;
  onPauseSelected: () => void;
  onResumeSelected: () => void;
  onDeleteSelected: () => void;
  onPauseAll: () => void;
  onResumeAll: () => void;
  onRetryAllFailed: () => void;
  onClearVisible: () => void;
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
  filteredCount,
  downloadingCount,
  pausedCount,
  failedCount,
  completedCount,
  selectedCount,
  allSelected,
  selectedActiveCount,
  selectedPausedCount,
  onToggleSelectAll,
  onClearSelection,
  onPauseSelected,
  onResumeSelected,
  onDeleteSelected,
  onPauseAll,
  onResumeAll,
  onRetryAllFailed,
  onClearVisible,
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

  const isSelecting = view !== "settings" && selectedCount > 0;
  const clearLabel =
    view === "completed" && completedCount > 0
      ? dict.clearCompleted
      : dict.clearAll;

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
        {isSelecting ? `${dict.selectedCount} ${selectedCount}` : title}
      </Typography>

      {/* Drag spacer */}
      <Box data-tauri-drag-region sx={{ flex: 1, height: "100%" }} />

      {view !== "settings" && isSelecting ? (
        <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
          <Tooltip title={allSelected ? dict.clearSelection : dict.selectAll}>
            <IconButton
              aria-label={allSelected ? dict.clearSelection : dict.selectAll}
              onClick={onToggleSelectAll}
              sx={{
                width: 28,
                height: 28,
                color: allSelected ? "primary.main" : "text.secondary",
              }}
            >
              <SelectAllRounded sx={{ fontSize: 16 }} />
            </IconButton>
          </Tooltip>

          {selectedActiveCount > 0 && (
            <Tooltip title={dict.pause}>
              <IconButton
                aria-label={dict.pause}
                onClick={onPauseSelected}
                sx={{ width: 28, height: 28, color: "text.secondary" }}
              >
                <PauseRounded sx={{ fontSize: 16 }} />
              </IconButton>
            </Tooltip>
          )}

          {selectedPausedCount > 0 && (
            <Tooltip title={dict.resume}>
              <IconButton
                aria-label={dict.resume}
                onClick={onResumeSelected}
                sx={{ width: 28, height: 28, color: "primary.main" }}
              >
                <PlayArrowRounded sx={{ fontSize: 17 }} />
              </IconButton>
            </Tooltip>
          )}

          <Button
            variant="outlined"
            size="small"
            onClick={onDeleteSelected}
            startIcon={
              <DeleteOutlineRounded sx={{ fontSize: "14px !important" }} />
            }
            sx={{
              height: 28,
              px: 1.1,
              fontSize: 12,
              borderRadius: "7px",
              color: "error.main",
              borderColor: isDark
                ? "rgba(255,69,58,0.28)"
                : "rgba(239,68,68,0.26)",
              "& .MuiButton-startIcon": { mr: 0.35, ml: -0.2 },
              "&:hover": {
                bgcolor: isDark
                  ? "rgba(255,69,58,0.12)"
                  : "rgba(239,68,68,0.06)",
                borderColor: "error.main",
              },
            }}
          >
            {dict.remove}
          </Button>

          <Tooltip title={dict.clearSelection}>
            <IconButton
              aria-label={dict.clearSelection}
              onClick={onClearSelection}
              sx={{ width: 28, height: 28, color: "text.secondary" }}
            >
              <CloseRounded sx={{ fontSize: 15 }} />
            </IconButton>
          </Tooltip>
        </Box>
      ) : view !== "settings" ? (
        <Box sx={{ display: "flex", alignItems: "center", gap: 0.65 }}>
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

          {filteredCount > 0 && (
            <Tooltip title={clearLabel}>
              <IconButton
                aria-label={clearLabel}
                onClick={onClearVisible}
                sx={{ width: 28, height: 28, color: "text.secondary" }}
              >
                <DeleteSweepRounded sx={{ fontSize: 16 }} />
              </IconButton>
            </Tooltip>
          )}

          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              width: 148,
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
      ) : null}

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

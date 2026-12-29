import ArrowDownwardRounded from "@mui/icons-material/ArrowDownwardRounded";
import CleaningServicesRounded from "@mui/icons-material/CleaningServicesRounded";
import PauseRounded from "@mui/icons-material/PauseRounded";
import PlayArrowRounded from "@mui/icons-material/PlayArrowRounded";
import { Box, IconButton, Tooltip, Typography } from "@mui/material";
import type { Dict } from "../i18n";
import { formatSpeed } from "../lib/format";

interface StatusBarProps {
  totalSpeed: number;
  activeCount: number;
  pausedCount: number;
  completedCount: number;
  speedLimitBps: number;
  browserConnected: boolean;
  dict: Dict;
  onPauseAll: () => void;
  onResumeAll: () => void;
  onClearCompleted: () => void;
  onCycleSpeedLimit: () => void;
}

export function StatusBar({
  totalSpeed,
  activeCount,
  pausedCount,
  completedCount,
  speedLimitBps,
  browserConnected,
  dict,
  onPauseAll,
  onResumeAll,
  onClearCompleted,
  onCycleSpeedLimit,
}: StatusBarProps) {
  const limitLabel =
    speedLimitBps > 0 ? formatSpeed(speedLimitBps) : dict.unlimited;

  return (
    <Box
      component="footer"
      className="chrome"
      sx={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        height: 28,
        flexShrink: 0,
        px: 1.75,
        bgcolor: "background.paper",
        borderTop: "1px solid",
        borderColor: "divider",
      }}
    >
      <Box sx={{ display: "flex", alignItems: "center", gap: 0.6 }}>
        {activeCount > 0 ? (
          <>
            <ArrowDownwardRounded sx={{ fontSize: 12, color: "primary.main" }} />
            <Typography
              className="tabular"
              sx={{ fontSize: 11, fontWeight: 500, color: "text.primary" }}
            >
              {formatSpeed(totalSpeed)}
            </Typography>
          </>
        ) : (
          <Typography sx={{ fontSize: 11, color: "text.secondary" }}>
            {dict.idle}
          </Typography>
        )}
      </Box>

      <Box sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
        {activeCount > 0 && (
          <Tooltip title={dict.pauseAll}>
            <IconButton
              aria-label={dict.pauseAll}
              onClick={onPauseAll}
              sx={{
                width: 22,
                height: 22,
                borderRadius: "5px",
                color: "text.secondary",
              }}
            >
              <PauseRounded sx={{ fontSize: 13 }} />
            </IconButton>
          </Tooltip>
        )}

        {pausedCount > 0 && (
          <Tooltip title={dict.resumeAll}>
            <IconButton
              aria-label={dict.resumeAll}
              onClick={onResumeAll}
              sx={{
                width: 22,
                height: 22,
                borderRadius: "5px",
                color: "text.secondary",
              }}
            >
              <PlayArrowRounded sx={{ fontSize: 13 }} />
            </IconButton>
          </Tooltip>
        )}

        {completedCount > 0 && (
          <Tooltip title={dict.clearCompleted}>
            <IconButton
              aria-label={dict.clearCompleted}
              onClick={onClearCompleted}
              sx={{
                width: 22,
                height: 22,
                borderRadius: "5px",
                color: "text.secondary",
              }}
            >
              <CleaningServicesRounded sx={{ fontSize: 12 }} />
            </IconButton>
          </Tooltip>
        )}

        <Box
          component="button"
          type="button"
          onClick={onCycleSpeedLimit}
          className="tabular"
          sx={{
            border: "none",
            bgcolor: "transparent",
            cursor: "pointer",
            height: 20,
            px: 0.75,
            borderRadius: "5px",
            fontSize: 11,
            color: speedLimitBps > 0 ? "primary.main" : "text.secondary",
            "&:hover": { bgcolor: "action.hover" },
          }}
        >
          {limitLabel}
        </Box>

        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            gap: 0.6,
            pl: 0.25,
          }}
        >
          <Box
            sx={{
              width: 6,
              height: 6,
              borderRadius: "50%",
              bgcolor: browserConnected ? "success.main" : "text.secondary",
              opacity: browserConnected ? 1 : 0.4,
            }}
          />
          <Typography sx={{ fontSize: 11, color: "text.secondary" }}>
            {dict.browser}
          </Typography>
        </Box>
      </Box>
    </Box>
  );
}

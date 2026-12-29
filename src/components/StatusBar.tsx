import ArrowDownwardRounded from "@mui/icons-material/ArrowDownwardRounded";
import CleaningServicesRounded from "@mui/icons-material/CleaningServicesRounded";
import PauseRounded from "@mui/icons-material/PauseRounded";
import PlayArrowRounded from "@mui/icons-material/PlayArrowRounded";
import PublicRounded from "@mui/icons-material/PublicRounded";
import SpeedRounded from "@mui/icons-material/SpeedRounded";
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

function shortLimit(bps: number): string {
  const mb = bps / (1024 * 1024);
  if (mb >= 1) return `${Math.round(mb)}M`;
  return `${Math.round(bps / 1024)}K`;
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
  return (
    <Box
      component="footer"
      className="chrome"
      sx={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        height: 34,
        flexShrink: 0,
        px: 2,
        bgcolor: "background.default",
        borderTop: "1px solid",
        borderColor: "divider",
      }}
    >
      <Box sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
        {activeCount > 0 ? (
          <>
            <ArrowDownwardRounded sx={{ fontSize: 13, color: "primary.main" }} />
            <Typography
              className="tabular"
              sx={{ fontSize: 11.5, fontWeight: 500, color: "text.primary" }}
            >
              {formatSpeed(totalSpeed)}
            </Typography>
          </>
        ) : (
          <Box
            sx={{
              width: 6,
              height: 6,
              borderRadius: "50%",
              bgcolor: "text.secondary",
              opacity: 0.35,
            }}
          />
        )}
      </Box>

      <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
        {activeCount > 0 && (
          <Tooltip title={dict.pauseAll}>
            <IconButton
              aria-label={dict.pauseAll}
              onClick={onPauseAll}
              sx={{ width: 26, height: 26, color: "text.secondary" }}
            >
              <PauseRounded sx={{ fontSize: 15 }} />
            </IconButton>
          </Tooltip>
        )}

        {pausedCount > 0 && (
          <Tooltip title={dict.resumeAll}>
            <IconButton
              aria-label={dict.resumeAll}
              onClick={onResumeAll}
              sx={{ width: 26, height: 26, color: "text.secondary" }}
            >
              <PlayArrowRounded sx={{ fontSize: 15 }} />
            </IconButton>
          </Tooltip>
        )}

        {completedCount > 0 && (
          <Tooltip title={dict.clearCompleted}>
            <IconButton
              aria-label={dict.clearCompleted}
              onClick={onClearCompleted}
              sx={{ width: 26, height: 26, color: "text.secondary" }}
            >
              <CleaningServicesRounded sx={{ fontSize: 14 }} />
            </IconButton>
          </Tooltip>
        )}

        <Tooltip
          title={
            speedLimitBps > 0 ? formatSpeed(speedLimitBps) : dict.unlimited
          }
        >
          <IconButton
            aria-label={dict.speedLimit}
            onClick={onCycleSpeedLimit}
            sx={{
              height: 26,
              px: speedLimitBps > 0 ? 0.75 : 0,
              minWidth: 26,
              gap: 0.5,
              borderRadius: "8px",
              color: speedLimitBps > 0 ? "primary.main" : "text.secondary",
            }}
          >
            <SpeedRounded sx={{ fontSize: 15 }} />
            {speedLimitBps > 0 && (
              <Typography
                className="tabular"
                sx={{ fontSize: 10.5, fontWeight: 600 }}
              >
                {shortLimit(speedLimitBps)}
              </Typography>
            )}
          </IconButton>
        </Tooltip>

        <Tooltip title={dict.browser}>
          <Box
            sx={{
              position: "relative",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: 26,
              height: 26,
              color: browserConnected ? "text.primary" : "text.secondary",
              opacity: browserConnected ? 0.9 : 0.55,
            }}
          >
            <PublicRounded sx={{ fontSize: 15 }} />
            <Box
              sx={{
                position: "absolute",
                top: 4,
                right: 3,
                width: 5,
                height: 5,
                borderRadius: "50%",
                bgcolor: browserConnected ? "success.main" : "text.secondary",
              }}
            />
          </Box>
        </Tooltip>
      </Box>
    </Box>
  );
}

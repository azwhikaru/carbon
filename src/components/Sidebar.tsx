import ArrowDownwardRounded from "@mui/icons-material/ArrowDownwardRounded";
import CheckCircleOutlineRounded from "@mui/icons-material/CheckCircleOutlineRounded";
import DownloadingRounded from "@mui/icons-material/DownloadingRounded";
import InboxRounded from "@mui/icons-material/InboxRounded";
import SpeedRounded from "@mui/icons-material/SpeedRounded";
import TuneRounded from "@mui/icons-material/TuneRounded";
import { Box, Stack, Typography, useTheme } from "@mui/material";
import type { Dict } from "../i18n";
import { formatSpeed } from "../lib/format";
import type { NavView } from "../types";
import { CarbonLogo } from "./CarbonLogo";

interface SidebarProps {
  platform: string;
  view: NavView;
  onViewChange: (view: NavView) => void;
  counts: { all: number; active: number; completed: number };
  totalSpeed: number;
  downloadingCount: number;
  speedLimitBps: number;
  browserConnected: boolean;
  onCycleSpeedLimit: () => void;
  dict: Dict;
}

function SidebarIcon({ children }: { children: React.ReactNode }) {
  return (
    <Box
      sx={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        width: 16,
        height: 16,
        flexShrink: 0,
      }}
    >
      {children}
    </Box>
  );
}

export function Sidebar({
  platform,
  view,
  onViewChange,
  counts,
  totalSpeed,
  downloadingCount,
  speedLimitBps,
  browserConnected,
  onCycleSpeedLimit,
  dict,
}: SidebarProps) {
  const theme = useTheme();
  const isMac = platform === "macos";
  const isDark = theme.palette.mode === "dark";

  const navItems: {
    key: NavView;
    label: string;
    icon: React.ReactNode;
    count?: number;
    accentCount?: boolean;
  }[] = [
    {
      key: "all",
      label: dict.all,
      icon: <InboxRounded sx={{ fontSize: 16 }} />,
      count: counts.all > 0 ? counts.all : undefined,
    },
    {
      key: "active",
      label: dict.active,
      icon: <DownloadingRounded sx={{ fontSize: 16 }} />,
      count: counts.active > 0 ? counts.active : undefined,
      accentCount: downloadingCount > 0,
    },
    {
      key: "completed",
      label: dict.completed,
      icon: <CheckCircleOutlineRounded sx={{ fontSize: 16 }} />,
      count: counts.completed > 0 ? counts.completed : undefined,
    },
  ];

  const limitLabel =
    speedLimitBps > 0 ? formatSpeed(speedLimitBps) : dict.unlimited;

  return (
    <Box
      component="aside"
      className="chrome"
      sx={{
        display: "flex",
        flexDirection: "column",
        width: 158,
        flexShrink: 0,
        bgcolor: isDark ? "#161618" : "#F5F5F7",
        borderRight: "1px solid",
        borderColor: "divider",
      }}
    >
      {/* Top brand + drag strip */}
      <Box
        data-tauri-drag-region
        sx={{
          display: "flex",
          alignItems: "center",
          height: 46,
          flexShrink: 0,
          px: 2,
          pt: isMac ? 2 : 0,
          gap: 1.1,
        }}
      >
        <CarbonLogo size={18} />
        <Typography
          data-tauri-drag-region
          sx={{
            fontSize: 13.5,
            fontWeight: 600,
            letterSpacing: "-0.02em",
            color: "text.primary",
          }}
        >
          Carbon
        </Typography>
      </Box>

      {/* Main filter navigation */}
      <Stack spacing={0.35} sx={{ px: 1, pt: 0.75, flex: 1 }}>
        {navItems.map((item) => {
          const active = view === item.key;
          return (
            <Box
              key={item.key}
              component="button"
              type="button"
              onClick={() => onViewChange(item.key)}
              sx={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                height: 30,
                px: 1.1,
                border: "none",
                borderRadius: "7px",
                cursor: "pointer",
                bgcolor: active
                  ? isDark
                    ? "rgba(255,255,255,0.09)"
                    : "rgba(0,0,0,0.065)"
                  : "transparent",
                color: active ? "text.primary" : "text.secondary",
                fontSize: 12.5,
                fontWeight: active ? 600 : 500,
                transition: "background-color 110ms ease, color 110ms ease",
                "&:hover": {
                  bgcolor: active
                    ? isDark
                      ? "rgba(255,255,255,0.1)"
                      : "rgba(0,0,0,0.075)"
                    : isDark
                      ? "rgba(255,255,255,0.04)"
                      : "rgba(0,0,0,0.035)",
                  color: "text.primary",
                },
              }}
            >
              <Box sx={{ display: "flex", alignItems: "center", gap: 1.1 }}>
                <SidebarIcon>
                  <Box
                    sx={{
                      display: "flex",
                      color: active
                        ? item.accentCount
                          ? "primary.main"
                          : "text.primary"
                        : "text.secondary",
                    }}
                  >
                    {item.icon}
                  </Box>
                </SidebarIcon>
                <span>{item.label}</span>
              </Box>
              {item.count !== undefined && (
                <Typography
                  className="tabular"
                  sx={{
                    fontSize: 11,
                    fontWeight: item.accentCount ? 600 : 500,
                    color: item.accentCount ? "primary.main" : "text.secondary",
                  }}
                >
                  {item.count}
                </Typography>
              )}
            </Box>
          );
        })}
      </Stack>

      {/* Bottom controls: speed -> limit -> settings -> browser status pinned at very bottom */}
      <Stack
        spacing={0.35}
        sx={{
          px: 1,
          pt: 1,
          pb: 0.75,
          borderTop: "1px solid",
          borderColor: "divider",
        }}
      >
        {downloadingCount > 0 && (
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              gap: 1.1,
              px: 1.1,
              height: 28,
            }}
          >
            <SidebarIcon>
              <ArrowDownwardRounded sx={{ fontSize: 16, color: "primary.main" }} />
            </SidebarIcon>
            <Typography
              className="tabular"
              sx={{ fontSize: 12, fontWeight: 600, color: "text.primary" }}
            >
              {formatSpeed(totalSpeed)}
            </Typography>
          </Box>
        )}

        <Box
          component="button"
          type="button"
          onClick={onCycleSpeedLimit}
          sx={{
            display: "flex",
            alignItems: "center",
            gap: 1.1,
            height: 30,
            px: 1.1,
            border: "none",
            borderRadius: "7px",
            cursor: "pointer",
            bgcolor: "transparent",
            color: speedLimitBps > 0 ? "primary.main" : "text.secondary",
            fontSize: 12.5,
            fontWeight: 500,
            "&:hover": { bgcolor: "action.hover", color: speedLimitBps > 0 ? "primary.main" : "text.primary" },
          }}
        >
          <SidebarIcon>
            <SpeedRounded sx={{ fontSize: 16 }} />
          </SidebarIcon>
          <span className="tabular">{limitLabel}</span>
        </Box>

        <Box
          component="button"
          type="button"
          onClick={() => onViewChange("settings")}
          sx={{
            display: "flex",
            alignItems: "center",
            gap: 1.1,
            height: 30,
            px: 1.1,
            border: "none",
            borderRadius: "7px",
            cursor: "pointer",
            bgcolor:
              view === "settings"
                ? isDark
                  ? "rgba(255,255,255,0.09)"
                  : "rgba(0,0,0,0.065)"
                : "transparent",
            color: view === "settings" ? "text.primary" : "text.secondary",
            fontSize: 12.5,
            fontWeight: view === "settings" ? 600 : 500,
            "&:hover": {
              bgcolor:
                view === "settings"
                  ? isDark
                    ? "rgba(255,255,255,0.1)"
                    : "rgba(0,0,0,0.075)"
                  : "action.hover",
              color: "text.primary",
            },
          }}
        >
          <SidebarIcon>
            <TuneRounded sx={{ fontSize: 16 }} />
          </SidebarIcon>
          <span>{dict.settings}</span>
        </Box>
      </Stack>

      {/* Browser extension status pinned at very bottom */}
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          gap: 1.1,
          px: 2.1,
          height: 32,
          flexShrink: 0,
          borderTop: "1px solid",
          borderColor: "divider",
        }}
      >
        <SidebarIcon>
          <Box
            sx={{
              width: 7,
              height: 7,
              borderRadius: "50%",
              bgcolor: browserConnected ? "success.main" : "text.secondary",
              opacity: browserConnected ? 1 : 0.35,
            }}
          />
        </SidebarIcon>
        <Typography sx={{ fontSize: 11.5, color: "text.secondary" }}>
          {dict.browser}
        </Typography>
      </Box>
    </Box>
  );
}

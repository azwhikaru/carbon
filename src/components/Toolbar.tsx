import AddRounded from "@mui/icons-material/AddRounded";
import AppsRounded from "@mui/icons-material/AppsRounded";
import CheckCircleOutlineRounded from "@mui/icons-material/CheckCircleOutlineRounded";
import CloseRounded from "@mui/icons-material/CloseRounded";
import DownloadingRounded from "@mui/icons-material/DownloadingRounded";
import RemoveRounded from "@mui/icons-material/RemoveRounded";
import SearchRounded from "@mui/icons-material/SearchRounded";
import TuneRounded from "@mui/icons-material/TuneRounded";
import { Box, IconButton, InputBase, Tooltip, useTheme } from "@mui/material";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useRef } from "react";
import type { Dict } from "../i18n";
import { subtleTrackBg } from "../theme";
import type { FilterTab } from "../types";
import { CarbonLogo } from "./CarbonLogo";

interface ToolbarProps {
  platform: string;
  tab: FilterTab;
  onTabChange: (tab: FilterTab) => void;
  activeCount: number;
  search: string;
  searchOpen: boolean;
  onSearchOpen: (open: boolean) => void;
  onSearchChange: (value: string) => void;
  onOpenNew: () => void;
  onOpenSettings: () => void;
  onHide: () => void;
  dict: Dict;
}

export function Toolbar({
  platform,
  tab,
  onTabChange,
  activeCount,
  search,
  searchOpen,
  onSearchOpen,
  onSearchChange,
  onOpenNew,
  onOpenSettings,
  onHide,
  dict,
}: ToolbarProps) {
  const theme = useTheme();
  const isMac = platform === "macos";
  const isDark = theme.palette.mode === "dark";
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (searchOpen) {
      inputRef.current?.focus();
    }
  }, [searchOpen]);

  const filters: {
    key: FilterTab;
    tooltip: string;
    icon: React.ReactNode;
    dot?: boolean;
  }[] = [
    {
      key: "all",
      tooltip: dict.all,
      icon: <AppsRounded sx={{ fontSize: 16 }} />,
    },
    {
      key: "active",
      tooltip: dict.active,
      icon: <DownloadingRounded sx={{ fontSize: 16 }} />,
      dot: activeCount > 0,
    },
    {
      key: "completed",
      tooltip: dict.completed,
      icon: <CheckCircleOutlineRounded sx={{ fontSize: 16 }} />,
    },
  ];

  return (
    <Box
      component="header"
      className="chrome"
      sx={{
        display: "flex",
        alignItems: "center",
        height: 52,
        flexShrink: 0,
        pl: isMac ? "80px" : 2,
        pr: isMac ? 2 : 1,
        bgcolor: "background.default",
        borderBottom: "1px solid",
        borderColor: "divider",
        gap: 1.5,
      }}
    >
      <Box
        data-tauri-drag-region
        sx={{ display: "flex", alignItems: "center", flexShrink: 0 }}
      >
        <CarbonLogo size={20} />
      </Box>

      {/* Icon-only Apple Segmented Filter */}
      <Box
        role="tablist"
        sx={{
          display: "flex",
          alignItems: "center",
          p: "3px",
          borderRadius: "10px",
          bgcolor: subtleTrackBg(theme),
          gap: "2px",
        }}
      >
        {filters.map((item) => {
          const selected = tab === item.key;
          return (
            <Tooltip key={item.key} title={item.tooltip} placement="bottom">
              <IconButton
                role="tab"
                aria-selected={selected}
                aria-label={item.tooltip}
                onClick={() => onTabChange(item.key)}
                sx={{
                  position: "relative",
                  width: 30,
                  height: 24,
                  borderRadius: "7px",
                  color: selected ? "text.primary" : "text.secondary",
                  bgcolor: selected ? "background.paper" : "transparent",
                  boxShadow: selected
                    ? isDark
                      ? "0 1px 3px rgba(0,0,0,0.4)"
                      : "0 1px 3px rgba(0,0,0,0.1)"
                    : "none",
                  "&:hover": {
                    bgcolor: selected
                      ? "background.paper"
                      : isDark
                        ? "rgba(255,255,255,0.06)"
                        : "rgba(0,0,0,0.04)",
                  },
                }}
              >
                {item.icon}
                {item.dot && (
                  <Box
                    sx={{
                      position: "absolute",
                      top: 3,
                      right: 4,
                      width: 5,
                      height: 5,
                      borderRadius: "50%",
                      bgcolor: "primary.main",
                    }}
                  />
                )}
              </IconButton>
            </Tooltip>
          );
        })}
      </Box>

      {/* Wide drag spacer */}
      <Box data-tauri-drag-region sx={{ flex: 1, height: "100%" }} />

      {/* Right controls */}
      <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
        {searchOpen ? (
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              width: 168,
              height: 30,
              px: 1.25,
              gap: 0.75,
              borderRadius: "999px",
              bgcolor: subtleTrackBg(theme),
            }}
          >
            <SearchRounded sx={{ fontSize: 15, color: "text.secondary" }} />
            <InputBase
              inputRef={inputRef}
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  onSearchChange("");
                  onSearchOpen(false);
                }
              }}
              sx={{
                flex: 1,
                bgcolor: "transparent",
                fontSize: 12.5,
                "& input": { p: 0 },
              }}
            />
            <IconButton
              aria-label={dict.cancel}
              onClick={() => {
                onSearchChange("");
                onSearchOpen(false);
              }}
              sx={{ width: 20, height: 20, color: "text.secondary" }}
            >
              <CloseRounded sx={{ fontSize: 14 }} />
            </IconButton>
          </Box>
        ) : (
          <Tooltip title={dict.search}>
            <IconButton
              aria-label={dict.search}
              onClick={() => onSearchOpen(true)}
              sx={{ width: 32, height: 32, color: "text.secondary" }}
            >
              <SearchRounded sx={{ fontSize: 18 }} />
            </IconButton>
          </Tooltip>
        )}

        <Tooltip title={dict.newTask}>
          <IconButton
            aria-label={dict.newTask}
            onClick={onOpenNew}
            sx={{
              width: 30,
              height: 30,
              mx: 0.5,
              borderRadius: "50%",
              bgcolor: "primary.main",
              color: "#FFFFFF",
              boxShadow: isDark
                ? "0 2px 8px rgba(10,132,255,0.35)"
                : "0 2px 8px rgba(0,122,255,0.28)",
              "&:hover": {
                bgcolor: "primary.main",
                filter: "brightness(1.06)",
              },
            }}
          >
            <AddRounded sx={{ fontSize: 19 }} />
          </IconButton>
        </Tooltip>

        <Tooltip title={dict.settings}>
          <IconButton
            aria-label={dict.settings}
            onClick={onOpenSettings}
            sx={{ width: 32, height: 32, color: "text.secondary" }}
          >
            <TuneRounded sx={{ fontSize: 18 }} />
          </IconButton>
        </Tooltip>

        {!isMac && (
          <>
            <Box
              sx={{
                width: "1px",
                height: 14,
                mx: 0.75,
                bgcolor: "divider",
              }}
            />
            <Tooltip title={dict.minimize}>
              <IconButton
                aria-label={dict.minimize}
                onClick={() => void getCurrentWindow().minimize()}
                sx={{ width: 30, height: 30, color: "text.secondary" }}
              >
                <RemoveRounded sx={{ fontSize: 17 }} />
              </IconButton>
            </Tooltip>
            <Tooltip title={dict.hide}>
              <IconButton
                aria-label={dict.hide}
                onClick={onHide}
                sx={{
                  width: 30,
                  height: 30,
                  color: "text.secondary",
                  "&:hover": {
                    color: "error.main",
                    bgcolor: isDark
                      ? "rgba(255,69,58,0.14)"
                      : "rgba(255,59,48,0.1)",
                  },
                }}
              >
                <CloseRounded sx={{ fontSize: 17 }} />
              </IconButton>
            </Tooltip>
          </>
        )}
      </Box>
    </Box>
  );
}

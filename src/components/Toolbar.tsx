import AddRounded from "@mui/icons-material/AddRounded";
import CloseRounded from "@mui/icons-material/CloseRounded";
import RemoveRounded from "@mui/icons-material/RemoveRounded";
import SearchRounded from "@mui/icons-material/SearchRounded";
import TuneRounded from "@mui/icons-material/TuneRounded";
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

  const filters: { key: FilterTab; label: string; count?: number }[] = [
    { key: "all", label: dict.all },
    {
      key: "active",
      label: dict.active,
      count: activeCount > 0 ? activeCount : undefined,
    },
    { key: "completed", label: dict.completed },
  ];

  return (
    <Box
      component="header"
      className="chrome"
      sx={{
        display: "flex",
        alignItems: "center",
        height: 44,
        flexShrink: 0,
        pl: isMac ? "78px" : 1.75,
        pr: isMac ? 1.5 : 1,
        bgcolor: "background.paper",
        borderBottom: "1px solid",
        borderColor: "divider",
        gap: 1.5,
      }}
    >
      <Box
        data-tauri-drag-region
        sx={{ display: "flex", alignItems: "center", flexShrink: 0 }}
      >
        <CarbonLogo size={18} />
      </Box>

      {/* Concise segmented text tabs for crisp mouse targeting */}
      <Box
        role="tablist"
        sx={{
          display: "flex",
          alignItems: "center",
          p: "2px",
          borderRadius: "7px",
          bgcolor: subtleTrackBg(theme),
          gap: "2px",
        }}
      >
        {filters.map((item) => {
          const selected = tab === item.key;
          return (
            <Box
              key={item.key}
              component="button"
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => onTabChange(item.key)}
              sx={{
                display: "flex",
                alignItems: "center",
                gap: 0.6,
                height: 24,
                px: 1.25,
                border: "none",
                borderRadius: "5.5px",
                cursor: "pointer",
                fontSize: 12,
                fontWeight: selected ? 600 : 500,
                color: selected ? "text.primary" : "text.secondary",
                bgcolor: selected ? "background.paper" : "transparent",
                boxShadow: selected
                  ? isDark
                    ? "0 1px 2px rgba(0,0,0,0.42)"
                    : "0 1px 2px rgba(0,0,0,0.08)"
                  : "none",
                transition: "background-color 120ms ease, color 120ms ease",
                "&:hover": {
                  color: "text.primary",
                },
              }}
            >
              <span>{item.label}</span>
              {item.count !== undefined && (
                <Typography
                  component="span"
                  className="tabular"
                  sx={{
                    fontSize: 11,
                    fontWeight: 600,
                    color: selected ? "primary.main" : "text.secondary",
                  }}
                >
                  {item.count}
                </Typography>
              )}
            </Box>
          );
        })}
      </Box>

      {/* Wide drag spacer */}
      <Box data-tauri-drag-region sx={{ flex: 1, height: "100%" }} />

      {/* Right desktop mouse controls */}
      <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
        {searchOpen ? (
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              width: 160,
              height: 28,
              px: 1,
              gap: 0.5,
              borderRadius: "7px",
              bgcolor: subtleTrackBg(theme),
            }}
          >
            <SearchRounded sx={{ fontSize: 14, color: "text.secondary" }} />
            <InputBase
              inputRef={inputRef}
              value={search}
              placeholder={dict.search}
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
                fontSize: 12,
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
              <CloseRounded sx={{ fontSize: 13 }} />
            </IconButton>
          </Box>
        ) : (
          <Tooltip title={dict.search}>
            <IconButton
              aria-label={dict.search}
              onClick={() => onSearchOpen(true)}
              sx={{ width: 28, height: 28, color: "text.secondary" }}
            >
              <SearchRounded sx={{ fontSize: 16 }} />
            </IconButton>
          </Tooltip>
        )}

        <Button
          variant="contained"
          size="small"
          onClick={onOpenNew}
          startIcon={<AddRounded sx={{ fontSize: "16px !important" }} />}
          sx={{
            height: 28,
            px: 1.25,
            mx: 0.5,
            fontSize: 12,
            borderRadius: "7px",
            "& .MuiButton-startIcon": { mr: 0.4, ml: -0.25 },
          }}
        >
          {dict.newTask}
        </Button>

        <Tooltip title={dict.settings}>
          <IconButton
            aria-label={dict.settings}
            onClick={onOpenSettings}
            sx={{ width: 28, height: 28, color: "text.secondary" }}
          >
            <TuneRounded sx={{ fontSize: 16 }} />
          </IconButton>
        </Tooltip>

        {!isMac && (
          <>
            <Box
              sx={{
                width: "1px",
                height: 14,
                mx: 0.5,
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
          </>
        )}
      </Box>
    </Box>
  );
}

import ContrastRounded from "@mui/icons-material/ContrastRounded";
import DarkModeRounded from "@mui/icons-material/DarkModeRounded";
import FolderOpenRounded from "@mui/icons-material/FolderOpenRounded";
import LaptopMacRounded from "@mui/icons-material/LaptopMacRounded";
import LayersRounded from "@mui/icons-material/LayersRounded";
import LightModeRounded from "@mui/icons-material/LightModeRounded";
import NotificationsActiveRounded from "@mui/icons-material/NotificationsActiveRounded";
import PowerSettingsNewRounded from "@mui/icons-material/PowerSettingsNewRounded";
import SpeedRounded from "@mui/icons-material/SpeedRounded";
import TranslateRounded from "@mui/icons-material/TranslateRounded";
import ViewStreamRounded from "@mui/icons-material/ViewStreamRounded";
import VisibilityOffRounded from "@mui/icons-material/VisibilityOffRounded";
import CloseRounded from "@mui/icons-material/CloseRounded";
import {
  Box,
  Dialog,
  Divider,
  IconButton,
  Stack,
  Tooltip,
  Typography,
  useTheme,
} from "@mui/material";
import type { Dict } from "../i18n";
import { api } from "../lib/api";
import { AppleSwitch, subtleTrackBg } from "../theme";
import type { AppSettings } from "../types";

interface SettingsDialogProps {
  settings: AppSettings;
  dict: Dict;
  onClose: () => void;
  onChange: (next: AppSettings) => Promise<void>;
}

const SEGMENT_PILLS = [4, 8, 16];
const CONCURRENT_PILLS = [1, 3, 5];
const LIMIT_PILLS = [
  { label: "∞", bps: 0 },
  { label: "2M", bps: 2 * 1024 * 1024 },
  { label: "5M", bps: 5 * 1024 * 1024 },
  { label: "10M", bps: 10 * 1024 * 1024 },
];

export function SettingsDialog({
  settings,
  dict,
  onClose,
  onChange,
}: SettingsDialogProps) {
  const theme = useTheme();
  const isDark = theme.palette.mode === "dark";

  const patch = <K extends keyof AppSettings>(key: K, val: AppSettings[K]) => {
    void onChange({ ...settings, [key]: val });
  };

  const handleBrowse = async () => {
    const picked = await api.pickFolder(settings.downloadDir);
    if (picked) patch("downloadDir", picked);
  };

  return (
    <Dialog
      open
      onClose={onClose}
      fullWidth
      maxWidth={false}
      slotProps={{
        paper: {
          sx: {
            maxWidth: 390,
            bgcolor: "background.default",
          },
        },
      }}
    >
      <Stack spacing={1.5} sx={{ p: 2 }}>
        {/* Card 1: Download */}
        <GroupCard>
          <SettingRow
            icon={<FolderOpenRounded sx={{ fontSize: 17 }} />}
            tooltip={dict.location}
            onClick={() => void handleBrowse()}
          >
            <Typography
              noWrap
              title={settings.downloadDir}
              sx={{
                maxWidth: 260,
                fontSize: 12.5,
                color: "text.secondary",
                textAlign: "right",
              }}
            >
              {settings.downloadDir}
            </Typography>
          </SettingRow>
          <Divider />
          <SettingRow
            icon={<ViewStreamRounded sx={{ fontSize: 17 }} />}
            tooltip={dict.segments}
          >
            <PillGroup
              value={settings.segments}
              options={SEGMENT_PILLS.map((n) => ({ value: n, label: String(n) }))}
              onChange={(v) => patch("segments", v)}
            />
          </SettingRow>
          <Divider />
          <SettingRow
            icon={<LayersRounded sx={{ fontSize: 17 }} />}
            tooltip={dict.concurrent}
          >
            <PillGroup
              value={settings.maxConcurrent}
              options={CONCURRENT_PILLS.map((n) => ({ value: n, label: String(n) }))}
              onChange={(v) => patch("maxConcurrent", v)}
            />
          </SettingRow>
          <Divider />
          <SettingRow
            icon={<SpeedRounded sx={{ fontSize: 17 }} />}
            tooltip={dict.speedLimit}
          >
            <PillGroup
              value={settings.speedLimitBps}
              options={LIMIT_PILLS.map((o) => ({ value: o.bps, label: o.label }))}
              onChange={(v) => patch("speedLimitBps", v)}
            />
          </SettingRow>
        </GroupCard>

        {/* Card 2: Behavior */}
        <GroupCard>
          <ToggleRow
            icon={<NotificationsActiveRounded sx={{ fontSize: 16 }} />}
            label={dict.askFirst}
            checked={settings.confirmBrowserDownloads}
            onChange={(v) => patch("confirmBrowserDownloads", v)}
          />
          <Divider />
          <ToggleRow
            icon={<PowerSettingsNewRounded sx={{ fontSize: 16 }} />}
            label={dict.launchAtLogin}
            checked={settings.autoStart}
            onChange={(v) => patch("autoStart", v)}
          />
          <Divider />
          <ToggleRow
            icon={<CloseRounded sx={{ fontSize: 16 }} />}
            label={dict.closeToTray}
            checked={settings.closeToTray}
            onChange={(v) => patch("closeToTray", v)}
          />
          <Divider />
          <ToggleRow
            icon={<VisibilityOffRounded sx={{ fontSize: 16 }} />}
            label={dict.startMinimized}
            checked={settings.startMinimized}
            onChange={(v) => patch("startMinimized", v)}
          />
        </GroupCard>

        {/* Card 3: Appearance & Language */}
        <GroupCard>
          <SettingRow
            icon={<ContrastRounded sx={{ fontSize: 17 }} />}
            tooltip={dict.theme}
          >
            <Box
              sx={{
                display: "flex",
                p: "3px",
                borderRadius: "9px",
                bgcolor: subtleTrackBg(theme),
                gap: "2px",
              }}
            >
              {(
                [
                  { value: "system", icon: <LaptopMacRounded sx={{ fontSize: 15 }} />, tip: dict.system },
                  { value: "light", icon: <LightModeRounded sx={{ fontSize: 15 }} />, tip: dict.light },
                  { value: "dark", icon: <DarkModeRounded sx={{ fontSize: 15 }} />, tip: dict.dark },
                ] as const
              ).map((opt) => {
                const active = settings.theme === opt.value;
                return (
                  <Tooltip key={opt.value} title={opt.tip}>
                    <IconButton
                      aria-label={opt.tip}
                      onClick={() => patch("theme", opt.value)}
                      sx={{
                        width: 30,
                        height: 24,
                        borderRadius: "6.5px",
                        color: active ? "text.primary" : "text.secondary",
                        bgcolor: active ? "background.paper" : "transparent",
                        boxShadow: active
                          ? isDark
                            ? "0 1px 3px rgba(0,0,0,0.4)"
                            : "0 1px 3px rgba(0,0,0,0.1)"
                          : "none",
                        "&:hover": {
                          bgcolor: active ? "background.paper" : "action.hover",
                        },
                      }}
                    >
                      {opt.icon}
                    </IconButton>
                  </Tooltip>
                );
              })}
            </Box>
          </SettingRow>
          <Divider />
          <SettingRow
            icon={<TranslateRounded sx={{ fontSize: 17 }} />}
            tooltip={dict.language}
          >
            <PillGroup
              value={settings.language}
              options={[
                { value: "auto", label: "Auto" },
                { value: "zh", label: "中" },
                { value: "en", label: "EN" },
              ]}
              onChange={(v) => patch("language", v as AppSettings["language"])}
            />
          </SettingRow>
        </GroupCard>
      </Stack>
    </Dialog>
  );
}

function GroupCard({ children }: { children: React.ReactNode }) {
  return (
    <Box
      sx={{
        bgcolor: "background.paper",
        borderRadius: "14px",
        border: "1px solid",
        borderColor: "divider",
        overflow: "hidden",
      }}
    >
      {children}
    </Box>
  );
}

function SettingRow({
  icon,
  tooltip,
  onClick,
  children,
}: {
  icon: React.ReactNode;
  tooltip: string;
  onClick?: () => void;
  children: React.ReactNode;
}) {
  return (
    <Box
      onClick={onClick}
      sx={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        height: 44,
        px: 1.75,
        gap: 2,
        cursor: onClick ? "pointer" : "default",
        "&:hover": onClick ? { bgcolor: "action.hover" } : undefined,
      }}
    >
      <Tooltip title={tooltip} placement="left">
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            color: "text.secondary",
          }}
        >
          {icon}
        </Box>
      </Tooltip>
      {children}
    </Box>
  );
}

function ToggleRow({
  icon,
  label,
  checked,
  onChange,
}: {
  icon: React.ReactNode;
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <Box
      sx={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        height: 44,
        px: 1.75,
        gap: 2,
      }}
    >
      <Box sx={{ display: "flex", alignItems: "center", gap: 1.25 }}>
        <Box sx={{ display: "flex", color: "text.secondary" }}>{icon}</Box>
        <Typography sx={{ fontSize: 13, color: "text.primary" }}>
          {label}
        </Typography>
      </Box>
      <AppleSwitch
        checked={checked}
        onChange={(_, v) => onChange(v)}
        inputProps={{ "aria-label": label }}
      />
    </Box>
  );
}

function PillGroup<T extends string | number>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  const theme = useTheme();
  const isDark = theme.palette.mode === "dark";

  return (
    <Box
      sx={{
        display: "flex",
        p: "3px",
        borderRadius: "9px",
        bgcolor: subtleTrackBg(theme),
        gap: "2px",
      }}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <Box
            key={String(opt.value)}
            component="button"
            type="button"
            onClick={() => onChange(opt.value)}
            className="tabular"
            sx={{
              border: "none",
              cursor: "pointer",
              height: 24,
              minWidth: 32,
              px: 1,
              borderRadius: "6.5px",
              fontSize: 11.5,
              fontWeight: active ? 600 : 500,
              color: active ? "text.primary" : "text.secondary",
              bgcolor: active ? "background.paper" : "transparent",
              boxShadow: active
                ? isDark
                  ? "0 1px 3px rgba(0,0,0,0.4)"
                  : "0 1px 3px rgba(0,0,0,0.1)"
                : "none",
              transition: "background-color 140ms ease, color 140ms ease",
              "&:hover": {
                bgcolor: active ? "background.paper" : "action.hover",
              },
            }}
          >
            {opt.label}
          </Box>
        );
      })}
    </Box>
  );
}

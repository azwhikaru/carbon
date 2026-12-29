import CloseRounded from "@mui/icons-material/CloseRounded";
import DarkModeRounded from "@mui/icons-material/DarkModeRounded";
import FolderOpenRounded from "@mui/icons-material/FolderOpenRounded";
import LaptopMacRounded from "@mui/icons-material/LaptopMacRounded";
import LightModeRounded from "@mui/icons-material/LightModeRounded";
import {
  Box,
  Dialog,
  Divider,
  IconButton,
  Stack,
  Typography,
  useTheme,
} from "@mui/material";
import type { Dict } from "../i18n";
import { api } from "../lib/api";
import { AppleSwitch, subtleTrackBg } from "../theme";
import type { AppSettings, ProgressStyle } from "../types";

interface SettingsDialogProps {
  settings: AppSettings;
  dict: Dict;
  onClose: () => void;
  onChange: (next: AppSettings) => Promise<void>;
}

const SEGMENT_PILLS = [4, 8, 16];
const CONCURRENT_PILLS = [1, 3, 5];
const LIMIT_PILLS = [
  { bps: 0, labelKey: "unlimited" as const },
  { bps: 2 * 1024 * 1024, label: "2M" },
  { bps: 5 * 1024 * 1024, label: "5M" },
  { bps: 10 * 1024 * 1024, label: "10M" },
];

// Pattern of gray intensities mimicking an active BitComet / GitHub contribution grid
const SKELETON_GRID_LEVELS = [
  3, 3, 3, 3, 3, 3, 2, 1, 0, 0, 0, 0,
  3, 3, 3, 2, 1, 0, 0, 0, 0, 0, 0, 0,
  3, 3, 3, 3, 2, 0, 0, 0, 0, 0, 0, 0,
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
            maxWidth: 420,
            bgcolor: "background.default",
          },
        },
      }}
    >
      <Box sx={{ p: 2 }}>
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            mb: 1.5,
            px: 0.25,
          }}
        >
          <Typography sx={{ fontSize: 13.5, fontWeight: 600 }}>
            {dict.settings}
          </Typography>
          <IconButton
            aria-label={dict.close}
            onClick={onClose}
            sx={{ width: 26, height: 26, color: "text.secondary" }}
          >
            <CloseRounded sx={{ fontSize: 16 }} />
          </IconButton>
        </Box>

        <Stack spacing={1.25}>
          {/* Card 1: Download */}
          <GroupCard>
            <SettingRow label={dict.location}>
              <Box
                onClick={() => void handleBrowse()}
                sx={{
                  display: "flex",
                  alignItems: "center",
                  gap: 0.75,
                  minWidth: 0,
                  maxWidth: 250,
                  px: 1,
                  height: 26,
                  borderRadius: "6px",
                  cursor: "pointer",
                  bgcolor: subtleTrackBg(theme),
                  "&:hover": { bgcolor: "action.selected" },
                }}
              >
                <Typography
                  noWrap
                  title={settings.downloadDir}
                  sx={{ fontSize: 11.5, color: "text.secondary" }}
                >
                  {settings.downloadDir}
                </Typography>
                <FolderOpenRounded
                  sx={{ fontSize: 14, color: "text.secondary", flexShrink: 0 }}
                />
              </Box>
            </SettingRow>
            <Divider />
            <SettingRow label={dict.segments}>
              <PillGroup
                value={settings.segments}
                options={SEGMENT_PILLS.map((n) => ({ value: n, label: String(n) }))}
                onChange={(v) => patch("segments", v)}
              />
            </SettingRow>
            <Divider />
            <SettingRow label={dict.concurrent}>
              <PillGroup
                value={settings.maxConcurrent}
                options={CONCURRENT_PILLS.map((n) => ({
                  value: n,
                  label: String(n),
                }))}
                onChange={(v) => patch("maxConcurrent", v)}
              />
            </SettingRow>
            <Divider />
            <SettingRow label={dict.speedLimit}>
              <PillGroup
                value={settings.speedLimitBps}
                options={LIMIT_PILLS.map((o) => ({
                  value: o.bps,
                  label: "labelKey" in o && o.labelKey ? dict[o.labelKey] : o.label!,
                }))}
                onChange={(v) => patch("speedLimitBps", v)}
              />
            </SettingRow>
          </GroupCard>

          {/* Card 2: Progress style with two gray skeleton previews */}
          <GroupCard>
            <Box sx={{ p: 1.5 }}>
              <Typography
                sx={{
                  fontSize: 12,
                  fontWeight: 500,
                  color: "text.primary",
                  mb: 1,
                }}
              >
                {dict.progressStyle}
              </Typography>
              <Box
                sx={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: 1.25,
                }}
              >
                <StylePreviewCard
                  style="bar"
                  label={dict.styleBar}
                  selected={settings.progressStyle === "bar"}
                  isDark={isDark}
                  onSelect={() => patch("progressStyle", "bar")}
                />
                <StylePreviewCard
                  style="grid"
                  label={dict.styleGrid}
                  selected={settings.progressStyle === "grid"}
                  isDark={isDark}
                  onSelect={() => patch("progressStyle", "grid")}
                />
              </Box>
            </Box>
          </GroupCard>

          {/* Card 3: Behavior */}
          <GroupCard>
            <ToggleRow
              label={dict.askFirst}
              checked={settings.confirmBrowserDownloads}
              onChange={(v) => patch("confirmBrowserDownloads", v)}
            />
            <Divider />
            <ToggleRow
              label={dict.launchAtLogin}
              checked={settings.autoStart}
              onChange={(v) => patch("autoStart", v)}
            />
            <Divider />
            <ToggleRow
              label={dict.closeToTray}
              checked={settings.closeToTray}
              onChange={(v) => patch("closeToTray", v)}
            />
            <Divider />
            <ToggleRow
              label={dict.startMinimized}
              checked={settings.startMinimized}
              onChange={(v) => patch("startMinimized", v)}
            />
          </GroupCard>

          {/* Card 4: Appearance & Language */}
          <GroupCard>
            <SettingRow label={dict.theme}>
              <PillGroup
                value={settings.theme}
                options={[
                  {
                    value: "system",
                    label: dict.system,
                    icon: <LaptopMacRounded sx={{ fontSize: 13 }} />,
                  },
                  {
                    value: "light",
                    label: dict.light,
                    icon: <LightModeRounded sx={{ fontSize: 13 }} />,
                  },
                  {
                    value: "dark",
                    label: dict.dark,
                    icon: <DarkModeRounded sx={{ fontSize: 13 }} />,
                  },
                ]}
                onChange={(v) => patch("theme", v as AppSettings["theme"])}
              />
            </SettingRow>
            <Divider />
            <SettingRow label={dict.language}>
              <PillGroup
                value={settings.language}
                options={[
                  { value: "auto", label: dict.auto },
                  { value: "zh", label: "中文" },
                  { value: "en", label: "EN" },
                ]}
                onChange={(v) => patch("language", v as AppSettings["language"])}
              />
            </SettingRow>
          </GroupCard>
        </Stack>
      </Box>
    </Dialog>
  );
}

function StylePreviewCard({
  style,
  label,
  selected,
  isDark,
  onSelect,
}: {
  style: ProgressStyle;
  label: string;
  selected: boolean;
  isDark: boolean;
  onSelect: () => void;
}) {
  // Neutral monochrome gray wireframe skeleton shades
  const s0 = isDark ? "rgba(255,255,255,0.08)" : "#E8E8EC";
  const s1 = isDark ? "rgba(255,255,255,0.2)" : "#CFCFD5";
  const s2 = isDark ? "rgba(255,255,255,0.38)" : "#AEAEB5";
  const s3 = isDark ? "rgba(255,255,255,0.62)" : "#84848C";
  const frameBg = isDark ? "rgba(255,255,255,0.035)" : "#F8F8FA";
  const levels = [s0, s1, s2, s3];

  return (
    <Box
      component="button"
      type="button"
      onClick={onSelect}
      sx={{
        display: "flex",
        flexDirection: "column",
        gap: 0.9,
        p: 1.15,
        borderRadius: "9px",
        border: "1.5px solid",
        borderColor: selected ? "primary.main" : "divider",
        bgcolor: frameBg,
        cursor: "pointer",
        textAlign: "left",
        transition: "border-color 140ms ease, background-color 140ms ease",
        "&:hover": {
          borderColor: selected
            ? "primary.main"
            : isDark
              ? "rgba(255,255,255,0.2)"
              : "rgba(0,0,0,0.18)",
        },
      }}
    >
      {/* Mini header skeleton line */}
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          width: "100%",
        }}
      >
        <Box sx={{ width: "52%", height: 5, borderRadius: 99, bgcolor: s2 }} />
        <Box sx={{ width: "20%", height: 5, borderRadius: 99, bgcolor: s1 }} />
      </Box>

      {/* Progress skeleton area */}
      {style === "bar" ? (
        <Box
          sx={{
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            height: 26,
            gap: 0.75,
          }}
        >
          <Box
            sx={{
              position: "relative",
              width: "100%",
              height: 6,
              borderRadius: 99,
              bgcolor: s0,
              overflow: "hidden",
            }}
          >
            <Box
              sx={{
                position: "absolute",
                top: 0,
                bottom: 0,
                left: 0,
                width: "24%",
                bgcolor: s3,
              }}
            />
            <Box
              sx={{
                position: "absolute",
                top: 0,
                bottom: 0,
                left: "28%",
                width: "18%",
                bgcolor: s2,
              }}
            />
            <Box
              sx={{
                position: "absolute",
                top: 0,
                bottom: 0,
                left: "56%",
                width: "14%",
                bgcolor: s3,
              }}
            />
          </Box>
          <Box sx={{ width: "36%", height: 4, borderRadius: 99, bgcolor: s0 }} />
        </Box>
      ) : (
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: "repeat(12, minmax(0, 1fr))",
            gap: "3px",
            height: 26,
            alignContent: "center",
          }}
        >
          {SKELETON_GRID_LEVELS.map((lvl, idx) => (
            <Box
              key={idx}
              sx={{
                height: 6,
                borderRadius: "1.5px",
                bgcolor: levels[lvl],
              }}
            />
          ))}
        </Box>
      )}

      {/* Label + active indicator */}
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          width: "100%",
        }}
      >
        <Typography
          sx={{
            fontSize: 11.5,
            fontWeight: selected ? 600 : 500,
            color: selected ? "primary.main" : "text.secondary",
          }}
        >
          {label}
        </Typography>
        <Box
          sx={{
            width: 7,
            height: 7,
            borderRadius: "50%",
            bgcolor: selected ? "primary.main" : s1,
            opacity: selected ? 1 : 0.4,
          }}
        />
      </Box>
    </Box>
  );
}

function GroupCard({ children }: { children: React.ReactNode }) {
  return (
    <Box
      sx={{
        bgcolor: "background.paper",
        borderRadius: "10px",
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
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <Box
      sx={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        height: 40,
        px: 1.5,
        gap: 2,
      }}
    >
      <Typography sx={{ fontSize: 12.5, color: "text.primary", flexShrink: 0 }}>
        {label}
      </Typography>
      {children}
    </Box>
  );
}

function ToggleRow({
  label,
  checked,
  onChange,
}: {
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
        height: 38,
        px: 1.5,
        gap: 2,
      }}
    >
      <Typography sx={{ fontSize: 12.5, color: "text.primary" }}>
        {label}
      </Typography>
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
  options: { value: T; label: string; icon?: React.ReactNode }[];
  onChange: (v: T) => void;
}) {
  const theme = useTheme();
  const isDark = theme.palette.mode === "dark";

  return (
    <Box
      sx={{
        display: "flex",
        p: "2px",
        borderRadius: "7px",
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
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 0.45,
              border: "none",
              cursor: "pointer",
              height: 22,
              minWidth: 32,
              px: 1,
              borderRadius: "5px",
              fontSize: 11.5,
              fontWeight: active ? 600 : 500,
              color: active ? "text.primary" : "text.secondary",
              bgcolor: active ? "background.paper" : "transparent",
              boxShadow: active
                ? isDark
                  ? "0 1px 2px rgba(0,0,0,0.4)"
                  : "0 1px 2px rgba(0,0,0,0.08)"
                : "none",
              transition: "background-color 120ms ease, color 120ms ease",
              "&:hover": {
                color: "text.primary",
              },
            }}
          >
            {opt.icon}
            <span>{opt.label}</span>
          </Box>
        );
      })}
    </Box>
  );
}

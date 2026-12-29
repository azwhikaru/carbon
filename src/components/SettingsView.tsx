import AddRounded from "@mui/icons-material/AddRounded";
import CheckRounded from "@mui/icons-material/CheckRounded";
import CloseRounded from "@mui/icons-material/CloseRounded";
import DarkModeRounded from "@mui/icons-material/DarkModeRounded";
import FolderOpenRounded from "@mui/icons-material/FolderOpenRounded";
import LaptopMacRounded from "@mui/icons-material/LaptopMacRounded";
import LightModeRounded from "@mui/icons-material/LightModeRounded";
import {
  Box,
  Button,
  Divider,
  IconButton,
  InputBase,
  Stack,
  Typography,
  useTheme,
} from "@mui/material";
import { useEffect, useState } from "react";
import type { Dict } from "../i18n";
import { api } from "../lib/api";
import { AppleSwitch, subtleTrackBg } from "../theme";
import type {
  AppSettings,
  CategoryRule,
  ProgressStyle,
  ProxyMode,
} from "../types";

interface SettingsViewProps {
  settings: AppSettings;
  dict: Dict;
  onChange: (next: AppSettings) => Promise<string | null>;
}

type SettingsTab = "general" | "categories" | "proxy" | "appearance";

const SEGMENT_PILLS = [4, 8, 16];
const CONCURRENT_PILLS = [1, 3, 5];
const LIMIT_PILLS = [
  { bps: 0, labelKey: "unlimited" as const },
  { bps: 2 * 1024 * 1024, label: "2M" },
  { bps: 5 * 1024 * 1024, label: "5M" },
  { bps: 10 * 1024 * 1024, label: "10M" },
];

const SKELETON_GRID_LEVELS = [
  3, 3, 3, 3, 3, 3, 2, 1, 0, 0, 0, 0,
  3, 3, 3, 2, 1, 0, 0, 0, 0, 0, 0, 0,
  3, 3, 3, 3, 2, 0, 0, 0, 0, 0, 0, 0,
];

export function SettingsView({ settings, dict, onChange }: SettingsViewProps) {
  const theme = useTheme();
  const isDark = theme.palette.mode === "dark";
  const [tab, setTab] = useState<SettingsTab>("general");

  // Local draft for custom numeric segment count
  const [segInput, setSegInput] = useState(String(settings.segments));
  useEffect(() => {
    setSegInput(String(settings.segments));
  }, [settings.segments]);

  // Local draft for custom proxy fields (validated on Apply)
  const [proxyUrl, setProxyUrl] = useState(settings.proxyUrl);
  const [proxyUser, setProxyUser] = useState(settings.proxyUsername);
  const [proxyPass, setProxyPass] = useState(settings.proxyPassword);
  const [proxyState, setProxyState] = useState<"idle" | "saved" | "error">("idle");
  const [proxyError, setProxyError] = useState<string | null>(null);

  useEffect(() => {
    setProxyUrl(settings.proxyUrl);
    setProxyUser(settings.proxyUsername);
    setProxyPass(settings.proxyPassword);
  }, [settings.proxyUrl, settings.proxyUsername, settings.proxyPassword]);

  // Local draft for category editing so typing stays silky smooth
  const [rulesDraft, setRulesDraft] = useState<CategoryRule[]>(settings.categoryRules);
  useEffect(() => {
    setRulesDraft(settings.categoryRules);
  }, [settings.categoryRules]);

  const patch = <K extends keyof AppSettings>(key: K, val: AppSettings[K]) => {
    void onChange({ ...settings, [key]: val });
  };

  const commitSegmentInput = () => {
    const parsed = parseInt(segInput, 10);
    if (!Number.isFinite(parsed)) {
      setSegInput(String(settings.segments));
      return;
    }
    const clamped = Math.max(1, Math.min(64, parsed));
    setSegInput(String(clamped));
    if (clamped !== settings.segments) {
      patch("segments", clamped);
    }
  };

  const handleBrowse = async () => {
    const picked = await api.pickFolder(settings.downloadDir);
    if (picked) patch("downloadDir", picked);
  };

  const handleProxyMode = async (mode: ProxyMode) => {
    setProxyError(null);
    setProxyState("idle");
    if (mode === "custom" && !proxyUrl.trim()) {
      // Allow switching UI to custom first without rejecting immediately
      await onChange({ ...settings, proxyMode: "system" }).catch(() => {});
      setLocalCustomMode(true);
      return;
    }
    setLocalCustomMode(false);
    const err = await onChange({
      ...settings,
      proxyMode: mode,
      proxyUrl: proxyUrl.trim(),
      proxyUsername: proxyUser.trim(),
      proxyPassword: proxyPass,
    });
    if (err) {
      setProxyError(err);
      setProxyState("error");
    }
  };

  const [localCustomMode, setLocalCustomMode] = useState(
    settings.proxyMode === "custom"
  );
  useEffect(() => {
    if (settings.proxyMode === "custom") setLocalCustomMode(true);
  }, [settings.proxyMode]);

  const effectiveProxyMode: ProxyMode = localCustomMode
    ? "custom"
    : settings.proxyMode;

  const handleApplyProxy = async () => {
    setProxyError(null);
    setProxyState("idle");
    const err = await onChange({
      ...settings,
      proxyMode: "custom",
      proxyUrl: proxyUrl.trim(),
      proxyUsername: proxyUser.trim(),
      proxyPassword: proxyPass,
    });
    if (err) {
      setProxyError(err);
      setProxyState("error");
    } else {
      setProxyState("saved");
      window.setTimeout(() => setProxyState("idle"), 1600);
    }
  };

  const commitRules = (nextRules: CategoryRule[]) => {
    setRulesDraft(nextRules);
    patch("categoryRules", nextRules);
  };

  const updateRuleFolder = (id: string, folder: string) => {
    setRulesDraft((prev) =>
      prev.map((r) => (r.id === id ? { ...r, folder } : r))
    );
  };

  const updateRuleExts = (id: string, rawExts: string) => {
    const extensions = rawExts
      .split(/[\s,;，；]+/)
      .map((s) => s.trim().replace(/^\./, "").toLowerCase())
      .filter(Boolean);
    setRulesDraft((prev) =>
      prev.map((r) => (r.id === id ? { ...r, extensions } : r))
    );
  };

  const addCategoryRule = () => {
    const next: CategoryRule = {
      id: `cat-${Date.now()}`,
      folder: "Other",
      extensions: [],
    };
    const updated = [...rulesDraft, next];
    commitRules(updated);
  };

  const removeCategoryRule = (id: string) => {
    commitRules(rulesDraft.filter((r) => r.id !== id));
  };

  const tabs: { key: SettingsTab; label: string }[] = [
    { key: "general", label: dict.tabGeneral },
    { key: "categories", label: dict.tabCategories },
    { key: "proxy", label: dict.tabProxy },
    { key: "appearance", label: dict.tabAppearance },
  ];

  return (
    <Box
      sx={{
        flex: 1,
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
      }}
    >
      {/* Clean top tab strip */}
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          px: 2.5,
          pt: 1.5,
          pb: 1.25,
          borderBottom: "1px solid",
          borderColor: "divider",
          flexShrink: 0,
        }}
      >
        <Box
          sx={{
            display: "flex",
            p: "2px",
            borderRadius: "7px",
            bgcolor: subtleTrackBg(theme),
            gap: "2px",
          }}
        >
          {tabs.map((item) => {
            const active = tab === item.key;
            return (
              <Box
                key={item.key}
                component="button"
                type="button"
                onClick={() => setTab(item.key)}
                sx={{
                  border: "none",
                  cursor: "pointer",
                  height: 25,
                  px: 1.5,
                  borderRadius: "5.5px",
                  fontSize: 12,
                  fontWeight: active ? 600 : 500,
                  color: active ? "text.primary" : "text.secondary",
                  bgcolor: active ? "background.paper" : "transparent",
                  boxShadow: active
                    ? isDark
                      ? "0 1px 2px rgba(0,0,0,0.4)"
                      : "0 1px 2px rgba(0,0,0,0.08)"
                    : "none",
                  transition: "background-color 110ms ease, color 110ms ease",
                  "&:hover": { color: "text.primary" },
                }}
              >
                {item.label}
              </Box>
            );
          })}
        </Box>
      </Box>

      {/* Scrollable spacious content */}
      <Box sx={{ flex: 1, overflowY: "auto", px: 2.5, py: 2 }}>
        {tab === "general" && (
          <Box sx={{ maxWidth: 520 }}>
            <Row label={dict.location}>
              <Box
                onClick={() => void handleBrowse()}
                sx={{
                  display: "flex",
                  alignItems: "center",
                  gap: 0.75,
                  maxWidth: 300,
                  height: 28,
                  px: 1.1,
                  borderRadius: "7px",
                  cursor: "pointer",
                  bgcolor: subtleTrackBg(theme),
                  "&:hover": { bgcolor: "action.hover" },
                }}
              >
                <Typography
                  noWrap
                  title={settings.downloadDir}
                  sx={{ fontSize: 12, color: "text.secondary" }}
                >
                  {settings.downloadDir}
                </Typography>
                <FolderOpenRounded
                  sx={{ fontSize: 15, color: "text.secondary", flexShrink: 0 }}
                />
              </Box>
            </Row>
            <Divider />

            <Row label={dict.segments}>
              <Box sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
                <PillGroup
                  value={settings.segments}
                  options={SEGMENT_PILLS.map((n) => ({
                    value: n,
                    label: String(n),
                  }))}
                  onChange={(v) => patch("segments", v)}
                />
                <InputBase
                  value={segInput}
                  onChange={(e) =>
                    setSegInput(e.target.value.replace(/[^\d]/g, "").slice(0, 2))
                  }
                  onBlur={commitSegmentInput}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      commitSegmentInput();
                      (e.target as HTMLInputElement).blur();
                    }
                  }}
                  inputProps={{
                    "aria-label": dict.segments,
                    inputMode: "numeric",
                    style: { textAlign: "center" },
                  }}
                  className="tabular"
                  sx={{
                    width: 48,
                    height: 26,
                    borderRadius: "6px",
                    border: "1px solid",
                    borderColor: "divider",
                    bgcolor: "background.default",
                    fontSize: 12,
                    fontWeight: 500,
                  }}
                />
              </Box>
            </Row>
            <Divider />

            <Row label={dict.concurrent}>
              <PillGroup
                value={settings.maxConcurrent}
                options={CONCURRENT_PILLS.map((n) => ({
                  value: n,
                  label: String(n),
                }))}
                onChange={(v) => patch("maxConcurrent", v)}
              />
            </Row>
            <Divider />

            <Row label={dict.speedLimit}>
              <PillGroup
                value={settings.speedLimitBps}
                options={LIMIT_PILLS.map((o) => ({
                  value: o.bps,
                  label: "labelKey" in o && o.labelKey ? dict[o.labelKey] : o.label!,
                }))}
                onChange={(v) => patch("speedLimitBps", v)}
              />
            </Row>
            <Divider />

            <Box sx={{ mt: 1 }}>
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
            </Box>
          </Box>
        )}

        {tab === "categories" && (
          <Box sx={{ maxWidth: 580 }}>
            <Box
              sx={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                height: 40,
                mb: 0.75,
              }}
            >
              <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
                <Typography sx={{ fontSize: 13, fontWeight: 500 }}>
                  {dict.organizeByCategory}
                </Typography>
                <AppleSwitch
                  checked={settings.organizeByCategory}
                  onChange={(_, v) => patch("organizeByCategory", v)}
                />
              </Box>
              {settings.organizeByCategory && (
                <Button
                  variant="outlined"
                  size="small"
                  onClick={addCategoryRule}
                  startIcon={<AddRounded sx={{ fontSize: "15px !important" }} />}
                  sx={{
                    height: 26,
                    px: 1.1,
                    fontSize: 11.5,
                    "& .MuiButton-startIcon": { mr: 0.3, ml: -0.2 },
                  }}
                >
                  {dict.add}
                </Button>
              )}
            </Box>

            <Box
              sx={{
                opacity: settings.organizeByCategory ? 1 : 0.42,
                pointerEvents: settings.organizeByCategory ? "auto" : "none",
                transition: "opacity 140ms ease",
              }}
            >
              <Box
                sx={{
                  display: "grid",
                  gridTemplateColumns: "128px 1fr 28px",
                  gap: 1,
                  pb: 0.75,
                  px: 0.25,
                }}
              >
                <Typography sx={{ fontSize: 11, color: "text.secondary" }}>
                  {dict.folderName}
                </Typography>
                <Typography sx={{ fontSize: 11, color: "text.secondary" }}>
                  {dict.extensions}
                </Typography>
                <Box />
              </Box>

              <Stack spacing={0.75}>
                {rulesDraft.map((rule) => (
                  <CategoryRuleRow
                    key={rule.id}
                    rule={rule}
                    onFolderChange={(v) => updateRuleFolder(rule.id, v)}
                    onExtsChange={(v) => updateRuleExts(rule.id, v)}
                    onCommit={() => commitRules(rulesDraft)}
                    onRemove={() => removeCategoryRule(rule.id)}
                  />
                ))}
              </Stack>
            </Box>
          </Box>
        )}

        {tab === "proxy" && (
          <Box sx={{ maxWidth: 460 }}>
            <Row label={dict.proxyMode}>
              <PillGroup
                value={effectiveProxyMode}
                options={[
                  { value: "system" as ProxyMode, label: dict.proxySystem },
                  { value: "none" as ProxyMode, label: dict.proxyNone },
                  { value: "custom" as ProxyMode, label: dict.proxyCustom },
                ]}
                onChange={(v) => void handleProxyMode(v)}
              />
            </Row>

            {effectiveProxyMode === "custom" && (
              <Stack spacing={1.5} sx={{ pt: 2 }}>
                <Box sx={{ display: "flex", flexDirection: "column", gap: 0.5 }}>
                  <Typography
                    sx={{ fontSize: 11.5, color: "text.secondary" }}
                  >
                    {dict.proxyAddress}
                  </Typography>
                  <InputBase
                    value={proxyUrl}
                    placeholder="http://127.0.0.1:7890"
                    onChange={(e) => {
                      setProxyUrl(e.target.value);
                      setProxyState("idle");
                      setProxyError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void handleApplyProxy();
                    }}
                    sx={{
                      height: 34,
                      px: 1.25,
                      borderRadius: "7px",
                      border: "1px solid",
                      borderColor:
                        proxyState === "error" ? "error.main" : "divider",
                      bgcolor: "background.default",
                    }}
                  />
                </Box>

                <Box
                  sx={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: 1.25,
                  }}
                >
                  <Box
                    sx={{ display: "flex", flexDirection: "column", gap: 0.5 }}
                  >
                    <Typography
                      sx={{ fontSize: 11.5, color: "text.secondary" }}
                    >
                      {dict.username}
                    </Typography>
                    <InputBase
                      value={proxyUser}
                      onChange={(e) => {
                        setProxyUser(e.target.value);
                        setProxyState("idle");
                      }}
                      sx={{
                        height: 34,
                        px: 1.25,
                        borderRadius: "7px",
                        border: "1px solid",
                        borderColor: "divider",
                        bgcolor: "background.default",
                      }}
                    />
                  </Box>
                  <Box
                    sx={{ display: "flex", flexDirection: "column", gap: 0.5 }}
                  >
                    <Typography
                      sx={{ fontSize: 11.5, color: "text.secondary" }}
                    >
                      {dict.password}
                    </Typography>
                    <InputBase
                      type="password"
                      value={proxyPass}
                      onChange={(e) => {
                        setProxyPass(e.target.value);
                        setProxyState("idle");
                      }}
                      sx={{
                        height: 34,
                        px: 1.25,
                        borderRadius: "7px",
                        border: "1px solid",
                        borderColor: "divider",
                        bgcolor: "background.default",
                      }}
                    />
                  </Box>
                </Box>

                <Box
                  sx={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    pt: 0.25,
                  }}
                >
                  <Typography
                    sx={{
                      fontSize: 11.5,
                      color:
                        proxyState === "error"
                          ? "error.main"
                          : proxyState === "saved"
                            ? "success.main"
                            : "transparent",
                    }}
                  >
                    {proxyState === "error"
                      ? proxyError || ""
                      : proxyState === "saved"
                        ? dict.saved
                        : " "}
                  </Typography>
                  <Button
                    variant="contained"
                    size="small"
                    onClick={() => void handleApplyProxy()}
                    startIcon={
                      proxyState === "saved" ? (
                        <CheckRounded sx={{ fontSize: "15px !important" }} />
                      ) : undefined
                    }
                    sx={{ height: 30, px: 2, fontSize: 12 }}
                  >
                    {proxyState === "saved" ? dict.saved : dict.apply}
                  </Button>
                </Box>
              </Stack>
            )}
          </Box>
        )}

        {tab === "appearance" && (
          <Box sx={{ maxWidth: 480 }}>
            <Row label={dict.theme}>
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
            </Row>
            <Divider />

            <Row label={dict.language}>
              <PillGroup
                value={settings.language}
                options={[
                  { value: "auto", label: dict.auto },
                  { value: "zh", label: "中文" },
                  { value: "en", label: "EN" },
                ]}
                onChange={(v) => patch("language", v as AppSettings["language"])}
              />
            </Row>
            <Divider />

            <Box sx={{ pt: 2 }}>
              <Typography
                sx={{ fontSize: 12.5, fontWeight: 500, mb: 1.25 }}
              >
                {dict.progressStyle}
              </Typography>
              <Box
                sx={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: 1.5,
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
          </Box>
        )}
      </Box>
    </Box>
  );
}

function CategoryRuleRow({
  rule,
  onFolderChange,
  onExtsChange,
  onCommit,
  onRemove,
}: {
  rule: CategoryRule;
  onFolderChange: (v: string) => void;
  onExtsChange: (v: string) => void;
  onCommit: () => void;
  onRemove: () => void;
}) {
  const [extsText, setExtsText] = useState(rule.extensions.join(", "));

  useEffect(() => {
    setExtsText(rule.extensions.join(", "));
  }, [rule.extensions]);

  return (
    <Box
      sx={{
        display: "grid",
        gridTemplateColumns: "128px 1fr 28px",
        alignItems: "center",
        gap: 1,
      }}
    >
      <InputBase
        value={rule.folder}
        onChange={(e) => onFolderChange(e.target.value)}
        onBlur={onCommit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            onCommit();
            (e.target as HTMLInputElement).blur();
          }
        }}
        sx={{
          height: 30,
          px: 1.1,
          borderRadius: "7px",
          border: "1px solid",
          borderColor: "divider",
          bgcolor: "background.default",
          fontSize: 12,
          fontWeight: 500,
        }}
      />
      <InputBase
        value={extsText}
        onChange={(e) => {
          setExtsText(e.target.value);
          onExtsChange(e.target.value);
        }}
        onBlur={onCommit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            onCommit();
            (e.target as HTMLInputElement).blur();
          }
        }}
        sx={{
          height: 30,
          px: 1.1,
          borderRadius: "7px",
          border: "1px solid",
          borderColor: "divider",
          bgcolor: "background.default",
          fontSize: 12,
        }}
      />
      <IconButton
        onClick={onRemove}
        sx={{ width: 28, height: 28, color: "text.secondary" }}
      >
        <CloseRounded sx={{ fontSize: 14 }} />
      </IconButton>
    </Box>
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
  const s0 = isDark ? "rgba(255,255,255,0.08)" : "#E8E8EC";
  const s1 = isDark ? "rgba(255,255,255,0.2)" : "#CFCFD5";
  const s2 = isDark ? "rgba(255,255,255,0.38)" : "#AEAEB5";
  const s3 = isDark ? "rgba(255,255,255,0.62)" : "#84848C";
  const frameBg = isDark ? "rgba(255,255,255,0.03)" : "#F8F8FA";
  const levels = [s0, s1, s2, s3];

  return (
    <Box
      component="button"
      type="button"
      onClick={onSelect}
      sx={{
        display: "flex",
        flexDirection: "column",
        gap: 1.1,
        p: 1.5,
        borderRadius: "10px",
        border: "1.5px solid",
        borderColor: selected ? "primary.main" : "divider",
        bgcolor: frameBg,
        cursor: "pointer",
        textAlign: "left",
        transition: "border-color 140ms ease",
        "&:hover": {
          borderColor: selected
            ? "primary.main"
            : isDark
              ? "rgba(255,255,255,0.2)"
              : "rgba(0,0,0,0.18)",
        },
      }}
    >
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

      {style === "bar" ? (
        <Box
          sx={{
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            height: 28,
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
            height: 28,
            alignContent: "center",
          }}
        >
          {SKELETON_GRID_LEVELS.map((lvl, idx) => (
            <Box
              key={idx}
              sx={{
                height: 6.5,
                borderRadius: "1.5px",
                bgcolor: levels[lvl],
              }}
            />
          ))}
        </Box>
      )}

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
            fontSize: 12,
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

function Row({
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
        height: 46,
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
        height: 42,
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
              px: 1.05,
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
              transition: "background-color 110ms ease, color 110ms ease",
              "&:hover": { color: "text.primary" },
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

import AddRounded from "@mui/icons-material/AddRounded";
import CheckRounded from "@mui/icons-material/CheckRounded";
import CloseRounded from "@mui/icons-material/CloseRounded";
import DarkModeRounded from "@mui/icons-material/DarkModeRounded";
import FolderOpenRounded from "@mui/icons-material/FolderOpenRounded";
import KeyboardArrowDownRounded from "@mui/icons-material/KeyboardArrowDownRounded";
import KeyboardArrowUpRounded from "@mui/icons-material/KeyboardArrowUpRounded";
import LaptopMacRounded from "@mui/icons-material/LaptopMacRounded";
import LightModeRounded from "@mui/icons-material/LightModeRounded";
import {
  Box,
  Button,
  Divider,
  IconButton,
  InputBase,
  Stack,
  Tooltip,
  Typography,
  useTheme,
} from "@mui/material";
import { useEffect, useState } from "react";
import type { Dict } from "../i18n";
import { api, onTaskUpdated } from "../lib/api";
import { formatBytes, formatDuration, formatSpeed } from "../lib/format";
import { AppleSwitch, subtleTrackBg } from "../theme";
import type {
  AppSettings,
  CategoryMethod,
  CategoryRule,
  FileConflictPolicy,
  GlobalStats,
  HeaderOverride,
  ProgressStyle,
  ProxyMode,
  UpdateChannel,
  UpdateInfo,
  VerifyEffect,
} from "../types";

interface SettingsViewProps {
  settings: AppSettings;
  dict: Dict;
  onChange: (next: AppSettings) => Promise<string | null>;
}

type SettingsTab = "general" | "categories" | "proxy" | "appearance" | "stats";

const MB = 1024 * 1024;

const SKELETON_GRID_LEVELS = [
  3, 3, 3, 3, 3, 3, 2, 1, 0, 0, 0, 0,
  3, 3, 3, 2, 1, 0, 0, 0, 0, 0, 0, 0,
  3, 3, 3, 3, 2, 0, 0, 0, 0, 0, 0, 0,
];

export function SettingsView({ settings, dict, onChange }: SettingsViewProps) {
  const theme = useTheme();
  const isDark = theme.palette.mode === "dark";
  const [tab, setTab] = useState<SettingsTab>("general");

  // Local draft for custom proxy & User-Agent fields
  const [proxyUrl, setProxyUrl] = useState(settings.proxyUrl);
  const [proxyUser, setProxyUser] = useState(settings.proxyUsername);
  const [proxyPass, setProxyPass] = useState(settings.proxyPassword);
  const [userAgentDraft, setUserAgentDraft] = useState(settings.userAgent);
  const [proxyState, setProxyState] = useState<"idle" | "saved" | "error">("idle");
  const [proxyError, setProxyError] = useState<string | null>(null);
  const [localCustomMode, setLocalCustomMode] = useState(
    settings.proxyMode === "custom"
  );

  useEffect(() => {
    setProxyUrl(settings.proxyUrl);
    setProxyUser(settings.proxyUsername);
    setProxyPass(settings.proxyPassword);
    setUserAgentDraft(settings.userAgent);
    if (settings.proxyMode === "custom") setLocalCustomMode(true);
  }, [
    settings.proxyMode,
    settings.proxyUrl,
    settings.proxyUsername,
    settings.proxyPassword,
    settings.userAgent,
  ]);

  // Local draft for category editing
  const [rulesDraft, setRulesDraft] = useState<CategoryRule[]>(
    settings.categoryRules
  );
  useEffect(() => {
    setRulesDraft(settings.categoryRules);
  }, [settings.categoryRules]);

  // Local draft for custom header overrides
  const [headersDraft, setHeadersDraft] = useState<HeaderOverride[]>(
    settings.headerOverrides ?? []
  );
  useEffect(() => {
    setHeadersDraft(settings.headerOverrides ?? []);
  }, [settings.headerOverrides]);

  // Lifetime statistics panel data
  const [globalStats, setGlobalStats] = useState<GlobalStats | null>(null);
  const [appVersion, setAppVersion] = useState("");
  const [buildSha, setBuildSha] = useState("");
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [updateError, setUpdateError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .getRuntimeStatus()
      .then((status) => {
        if (cancelled) return;
        setAppVersion(status.version);
        setBuildSha(status.buildSha);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const handleCheckUpdate = async () => {
    if (checkingUpdate) return;
    setCheckingUpdate(true);
    setUpdateError(false);
    try {
      const info = await api.checkForUpdates(settings.updateChannel);
      setUpdateInfo(info);
    } catch {
      setUpdateError(true);
    } finally {
      setCheckingUpdate(false);
    }
  };
  useEffect(() => {
    if (tab !== "stats") return;
    let cancelled = false;
    const load = () => {
      api
        .getGlobalStats()
        .then((s) => {
          if (!cancelled) setGlobalStats(s);
        })
        .catch(() => {});
    };
    load();
    let unlisten: (() => void) | undefined;
    onTaskUpdated((updated) => {
      if (updated.status === "completed") load();
    })
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [tab]);

  const patch = <K extends keyof AppSettings>(key: K, val: AppSettings[K]) => {
    void onChange({ ...settings, [key]: val });
  };

  const handleBrowse = async () => {
    const picked = await api.pickFolder(settings.downloadDir);
    if (picked) patch("downloadDir", picked);
  };

  const handleProxyMode = async (mode: ProxyMode) => {
    setProxyError(null);
    setProxyState("idle");
    if (mode === "custom" && !proxyUrl.trim()) {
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
    commitRules([...rulesDraft, next]);
  };

  const removeCategoryRule = (id: string) => {
    commitRules(rulesDraft.filter((r) => r.id !== id));
  };

  const commitHeaders = (nextHeaders: HeaderOverride[]) => {
    setHeadersDraft(nextHeaders);
    patch("headerOverrides", nextHeaders);
  };

  const addHeaderOverride = () => {
    const next: HeaderOverride = {
      id: `hdr-${Date.now()}`,
      name: "",
      value: "",
      enabled: true,
    };
    commitHeaders([...headersDraft, next]);
  };

  const updateHeaderOverride = (
    id: string,
    patchField: Partial<HeaderOverride>,
    commitNow = false
  ) => {
    const next = headersDraft.map((h) =>
      h.id === id ? { ...h, ...patchField } : h
    );
    setHeadersDraft(next);
    if (commitNow) patch("headerOverrides", next);
  };

  const removeHeaderOverride = (id: string) => {
    commitHeaders(headersDraft.filter((h) => h.id !== id));
  };

  const handleResetStats = async () => {
    try {
      const next = await api.resetGlobalStats();
      setGlobalStats(next);
    } catch {
      // ignore
    }
  };

  const tabs: { key: SettingsTab; label: string }[] = [
    { key: "general", label: dict.tabGeneral },
    { key: "categories", label: dict.tabCategories },
    { key: "proxy", label: dict.tabNetwork },
    { key: "appearance", label: dict.tabAppearance },
    { key: "stats", label: dict.tabStats },
  ];

  const priorityList: CategoryMethod[] =
    settings.categoryPriority?.length === 3
      ? settings.categoryPriority
      : ["extension", "mime", "signature"];

  const methodLabel = (m: CategoryMethod) =>
    m === "extension"
      ? dict.methodExtension
      : m === "mime"
        ? dict.methodMime
        : dict.methodSignature;

  const methodEnabled = (m: CategoryMethod) =>
    m === "extension"
      ? settings.classifyByExtension
      : m === "mime"
        ? settings.classifyByMime
        : settings.classifyBySignature;

  const toggleMethod = (m: CategoryMethod, checked: boolean) => {
    if (m === "extension") patch("classifyByExtension", checked);
    else if (m === "mime") patch("classifyByMime", checked);
    else patch("classifyBySignature", checked);
  };

  const moveMethod = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= priorityList.length) return;
    const copy = priorityList.slice();
    const tmp = copy[idx];
    copy[idx] = copy[target];
    copy[target] = tmp;
    patch("categoryPriority", copy);
  };

  const commitUserAgent = () => {
    const trimmed = userAgentDraft.trim();
    if (trimmed !== settings.userAgent) {
      patch("userAgent", trimmed);
    }
  };

  const speedLimitMb =
    settings.speedLimitBps > 0
      ? Number((settings.speedLimitBps / MB).toFixed(2))
      : 0;

  return (
    <Box
      sx={{
        flex: 1,
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
      }}
    >
      {/* Top tab strip aligned cleanly with HeaderBar */}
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

      {/* Full-width aligned settings canvas */}
      <Box sx={{ flex: 1, overflowY: "auto", px: 2.5, py: 1.5 }}>
        {tab === "general" && (
          <Box sx={{ width: "100%" }}>
            <Row label={dict.location}>
              <Box
                onClick={() => void handleBrowse()}
                sx={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 1,
                  width: 280,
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
              <NumberInput
                value={settings.segments}
                min={1}
                max={64}
                onCommit={(v) => patch("segments", v)}
              />
            </Row>
            <Divider />

            <Row label={dict.concurrent}>
              <NumberInput
                value={settings.maxConcurrent}
                min={1}
                max={16}
                onCommit={(v) => patch("maxConcurrent", v)}
              />
            </Row>
            <Divider />

            <Row label={dict.speedLimit}>
              <NumberInput
                value={speedLimitMb}
                min={0}
                max={1000}
                allowDecimal
                zeroAsEmpty
                placeholder={dict.unlimited}
                suffix="MB/s"
                onCommit={(v) => patch("speedLimitBps", Math.round(v * MB))}
              />
            </Row>
            <Divider />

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
            <Divider />
            <ToggleRow
              label={dict.useServerFilename}
              checked={settings.useServerFilename}
              onChange={(v) => patch("useServerFilename", v)}
            />
            <Divider />
            <ToggleRow
              label={dict.useServerMime}
              checked={settings.useServerMime}
              onChange={(v) => patch("useServerMime", v)}
            />
            <Divider />
            <Row label={dict.fileConflict}>
              <PillGroup
                value={settings.fileConflict}
                options={[
                  { value: "rename" as FileConflictPolicy, label: dict.conflictRename },
                  { value: "overwrite" as FileConflictPolicy, label: dict.conflictOverwrite },
                  { value: "skip" as FileConflictPolicy, label: dict.conflictSkip },
                ]}
                onChange={(v) => patch("fileConflict", v)}
              />
            </Row>
            <Divider />
            <ToggleRow
              label={dict.preallocateFile}
              checked={settings.preallocateFile}
              onChange={(v) => patch("preallocateFile", v)}
            />
            <Divider />
            <ToggleRow
              label={dict.keepServerTimestamp}
              checked={settings.keepServerTimestamp}
              onChange={(v) => patch("keepServerTimestamp", v)}
            />
            <Divider />
            <Row label={dict.updateChannel}>
              <PillGroup
                value={settings.updateChannel}
                options={[
                  { value: "stable" as UpdateChannel, label: dict.channelStable },
                  { value: "rolling" as UpdateChannel, label: dict.channelRolling },
                ]}
                onChange={(v) => {
                  setUpdateInfo(null);
                  setUpdateError(false);
                  patch("updateChannel", v);
                }}
              />
            </Row>
            <Divider />
            <Row label={dict.updates}>
              <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                <Typography
                  className="tabular"
                  sx={{ fontSize: 12, color: "text.secondary" }}
                >
                  {(() => {
                    const ver = updateInfo?.currentVersion || appVersion;
                    if (!ver) return "";
                    const sha = updateInfo?.buildSha || buildSha;
                    return settings.updateChannel === "rolling" && sha
                      ? `v${ver} (${sha})`
                      : `v${ver}`;
                  })()}
                </Typography>
                {updateError ? (
                  <Typography sx={{ fontSize: 11.5, color: "error.main" }}>
                    {dict.checkFailed}
                  </Typography>
                ) : updateInfo?.hasUpdate ? (
                  <Button
                    variant="contained"
                    size="small"
                    onClick={() =>
                      void api.openExternalUrl(
                        updateInfo.downloadUrl || updateInfo.releaseUrl
                      )
                    }
                    sx={{ height: 26, px: 1.25, fontSize: 11.5 }}
                  >
                    {updateInfo.channel === "rolling"
                      ? `${dict.updateAvailable} ${updateInfo.latestVersion}`
                      : `${dict.updateAvailable} v${updateInfo.latestVersion}`}
                  </Button>
                ) : updateInfo ? (
                  <Typography sx={{ fontSize: 11.5, color: "success.main" }}>
                    {dict.upToDate}
                  </Typography>
                ) : null}
                <Button
                  variant="outlined"
                  size="small"
                  disabled={checkingUpdate}
                  onClick={() => void handleCheckUpdate()}
                  sx={{ height: 26, px: 1.25, fontSize: 11.5 }}
                >
                  {dict.checkUpdate}
                </Button>
              </Box>
            </Row>
          </Box>
        )}

        {tab === "categories" && (
          <Box sx={{ width: "100%" }}>
            <Box
              sx={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                height: 44,
                mb: 0.75,
              }}
            >
              <Typography sx={{ fontSize: 12.5, fontWeight: 500 }}>
                {dict.organizeByCategory}
              </Typography>
              <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                {settings.organizeByCategory && (
                  <>
                    <Button
                      variant="outlined"
                      size="small"
                      onClick={() => void api.resetCategoryRules()}
                      sx={{ height: 26, px: 1.1, fontSize: 11.5 }}
                    >
                      {dict.reset}
                    </Button>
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
                  </>
                )}
                <AppleSwitch
                  checked={settings.organizeByCategory}
                  onChange={(_, v) => patch("organizeByCategory", v)}
                />
              </Box>
            </Box>

            <Divider sx={{ mb: 1.25 }} />

            <Box
              sx={{
                opacity: settings.organizeByCategory ? 1 : 0.42,
                pointerEvents: settings.organizeByCategory ? "auto" : "none",
                transition: "opacity 140ms ease",
              }}
            >
              {/* Priority order & toggles for extension / MIME / magic-byte signature */}
              <Box sx={{ mb: 1.75 }}>
                <Typography
                  sx={{ fontSize: 11, color: "text.secondary", mb: 0.75 }}
                >
                  {dict.detectOrder}
                </Typography>
                <Stack spacing={0.5}>
                  {priorityList.map((method, idx) => (
                    <Box
                      key={method}
                      sx={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        height: 36,
                        px: 1.25,
                        borderRadius: "8px",
                        bgcolor: subtleTrackBg(theme),
                      }}
                    >
                      <Box sx={{ display: "flex", alignItems: "center", gap: 1.25 }}>
                        <Typography
                          className="tabular"
                          sx={{
                            fontSize: 11,
                            fontWeight: 600,
                            color: "text.secondary",
                            width: 14,
                            textAlign: "center",
                          }}
                        >
                          {idx + 1}
                        </Typography>
                        <Typography
                          sx={{
                            fontSize: 12,
                            fontWeight: 500,
                            color: methodEnabled(method)
                              ? "text.primary"
                              : "text.secondary",
                          }}
                        >
                          {methodLabel(method)}
                        </Typography>
                      </Box>

                      <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
                        <Tooltip title={dict.moveUp}>
                          <span>
                            <IconButton
                              aria-label={dict.moveUp}
                              disabled={idx === 0}
                              onClick={() => moveMethod(idx, -1)}
                              sx={{
                                width: 24,
                                height: 24,
                                color: "text.secondary",
                              }}
                            >
                              <KeyboardArrowUpRounded sx={{ fontSize: 16 }} />
                            </IconButton>
                          </span>
                        </Tooltip>
                        <Tooltip title={dict.moveDown}>
                          <span>
                            <IconButton
                              aria-label={dict.moveDown}
                              disabled={idx === priorityList.length - 1}
                              onClick={() => moveMethod(idx, 1)}
                              sx={{
                                width: 24,
                                height: 24,
                                color: "text.secondary",
                              }}
                            >
                              <KeyboardArrowDownRounded sx={{ fontSize: 16 }} />
                            </IconButton>
                          </span>
                        </Tooltip>
                        <Box sx={{ pl: 0.5 }}>
                          <AppleSwitch
                            checked={methodEnabled(method)}
                            onChange={(_, v) => toggleMethod(method, v)}
                            inputProps={{ "aria-label": methodLabel(method) }}
                          />
                        </Box>
                      </Box>
                    </Box>
                  ))}
                </Stack>
              </Box>

              <Divider sx={{ mb: 1.25 }} />

              <Box
                sx={{
                  display: "grid",
                  gridTemplateColumns: "140px 1fr 28px",
                  gap: 1,
                  pb: 0.75,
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
          <Box sx={{ width: "100%" }}>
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
              <>
                <Divider />
                <Stack spacing={1.5} sx={{ pt: 2, pb: 1.5 }}>
                  <Box
                    sx={{ display: "flex", flexDirection: "column", gap: 0.5 }}
                  >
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
                      sx={{
                        display: "flex",
                        flexDirection: "column",
                        gap: 0.5,
                      }}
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
                      sx={{
                        display: "flex",
                        flexDirection: "column",
                        gap: 0.5,
                      }}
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
              </>
            )}

            <Divider />
            <ToggleRow
              label={dict.useBrowserHeaders}
              checked={settings.useBrowserHeaders}
              onChange={(v) => patch("useBrowserHeaders", v)}
            />
            <Divider />
            <Row label={dict.userAgent}>
              <Box
                sx={{
                  display: "flex",
                  alignItems: "center",
                  width: 320,
                  height: 30,
                  px: 1.1,
                  gap: 0.5,
                  borderRadius: "7px",
                  border: "1px solid",
                  borderColor: "divider",
                  bgcolor: "background.default",
                }}
              >
                <InputBase
                  value={userAgentDraft}
                  placeholder="Mozilla/5.0 ..."
                  onChange={(e) => setUserAgentDraft(e.target.value)}
                  onBlur={commitUserAgent}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      commitUserAgent();
                      (e.target as HTMLInputElement).blur();
                    }
                  }}
                  sx={{
                    flex: 1,
                    bgcolor: "transparent",
                    fontSize: 12,
                    "& input": { p: 0 },
                  }}
                />
                {userAgentDraft && (
                  <IconButton
                    aria-label={dict.reset}
                    onClick={() => {
                      setUserAgentDraft("");
                      patch("userAgent", "");
                    }}
                    sx={{ width: 20, height: 20, color: "text.secondary" }}
                  >
                    <CloseRounded sx={{ fontSize: 13 }} />
                  </IconButton>
                )}
              </Box>
            </Row>

            <Divider />
            <Row label={dict.maxRetries}>
              <NumberInput
                value={settings.maxRetries}
                min={0}
                max={10}
                onCommit={(v) => patch("maxRetries", v)}
              />
            </Row>
            <Divider />
            <Row label={dict.timeoutSecs}>
              <NumberInput
                value={settings.timeoutSecs}
                min={5}
                max={120}
                suffix="s"
                onCommit={(v) => patch("timeoutSecs", v)}
              />
            </Row>
            <Divider />
            <ToggleRow
              label={dict.ignoreTlsErrors}
              checked={settings.ignoreTlsErrors}
              onChange={(v) => patch("ignoreTlsErrors", v)}
            />

            <Divider />
            <Box
              sx={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                height: 44,
              }}
            >
              <Typography sx={{ fontSize: 12.5, fontWeight: 500 }}>
                {dict.headerOverrides}
              </Typography>
              <Button
                variant="outlined"
                size="small"
                onClick={addHeaderOverride}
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
            </Box>

            {headersDraft.length > 0 && (
              <Box sx={{ pb: 1.5 }}>
                <Box
                  sx={{
                    display: "grid",
                    gridTemplateColumns: "150px 1fr 34px 28px",
                    gap: 1,
                    pb: 0.75,
                  }}
                >
                  <Typography sx={{ fontSize: 11, color: "text.secondary" }}>
                    {dict.headerName}
                  </Typography>
                  <Typography sx={{ fontSize: 11, color: "text.secondary" }}>
                    {dict.headerValue}
                  </Typography>
                  <Box />
                  <Box />
                </Box>
                <Stack spacing={0.75}>
                  {headersDraft.map((rule) => (
                    <HeaderOverrideRow
                      key={rule.id}
                      rule={rule}
                      onChange={(p, commitNow) =>
                        updateHeaderOverride(rule.id, p, commitNow)
                      }
                      onCommit={() => commitHeaders(headersDraft)}
                      onRemove={() => removeHeaderOverride(rule.id)}
                    />
                  ))}
                </Stack>
              </Box>
            )}
          </Box>
        )}

        {tab === "appearance" && (
          <Box sx={{ width: "100%" }}>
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

            <Row label={dict.verifyEffect}>
              <PillGroup
                value={settings.verifyEffect}
                options={[
                  { value: "wave" as VerifyEffect, label: dict.effectWave },
                  {
                    value: "confetti" as VerifyEffect,
                    label: dict.effectConfetti,
                  },
                  { value: "none" as VerifyEffect, label: dict.effectNone },
                ]}
                onChange={(v) => patch("verifyEffect", v)}
              />
            </Row>
            <Divider />

            <Box sx={{ pt: 2 }}>
              <Typography sx={{ fontSize: 12.5, fontWeight: 500, mb: 1.25 }}>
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

        {tab === "stats" && (
          <Box sx={{ width: "100%", pt: 0.5 }}>
            <Box
              sx={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: 1.25,
              }}
            >
              <HeroStatCard
                label={dict.totalFiles}
                value={globalStats ? String(globalStats.totalFiles) : "0"}
                bg={subtleTrackBg(theme)}
              />
              <HeroStatCard
                label={dict.totalSize}
                value={
                  globalStats && globalStats.totalBytes > 0
                    ? formatBytes(globalStats.totalBytes)
                    : "—"
                }
                bg={subtleTrackBg(theme)}
              />
            </Box>

            <Box
              sx={{
                display: "grid",
                gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                gap: 1.25,
                mt: 1.25,
              }}
            >
              <RecordStatCard
                label={dict.largestFile}
                value={
                  globalStats && globalStats.largestFileBytes > 0
                    ? formatBytes(globalStats.largestFileBytes)
                    : "—"
                }
                file={globalStats?.largestFileName || ""}
                bg={subtleTrackBg(theme)}
              />
              <RecordStatCard
                label={dict.peakSpeed}
                value={
                  globalStats && globalStats.peakSpeedBps > 0
                    ? formatSpeed(globalStats.peakSpeedBps)
                    : "—"
                }
                file={globalStats?.peakSpeedFile || ""}
                accent="primary.main"
                bg={subtleTrackBg(theme)}
              />
              <RecordStatCard
                label={dict.longestDuration}
                value={
                  globalStats && globalStats.longestDurationMs > 0
                    ? formatDuration(globalStats.longestDurationMs)
                    : "—"
                }
                file={globalStats?.longestDurationFile || ""}
                bg={subtleTrackBg(theme)}
              />
            </Box>

            <Box
              sx={{
                display: "grid",
                gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                gap: 1.25,
                mt: 1.25,
              }}
            >
              <RecordStatCard
                label={dict.avgSpeed}
                value={
                  globalStats &&
                  globalStats.totalDurationMs > 0 &&
                  globalStats.totalBytes > 0
                    ? formatSpeed(
                        Math.round(
                          (globalStats.totalBytes * 1000) /
                            globalStats.totalDurationMs
                        )
                      )
                    : "—"
                }
                bg={subtleTrackBg(theme)}
              />
              <RecordStatCard
                label={dict.peakDisk}
                value={
                  globalStats && globalStats.peakDiskBps > 0
                    ? formatSpeed(globalStats.peakDiskBps)
                    : "—"
                }
                accent="success.main"
                bg={subtleTrackBg(theme)}
              />
              <RecordStatCard
                label={dict.totalDuration}
                value={
                  globalStats && globalStats.totalDurationMs > 0
                    ? formatDuration(globalStats.totalDurationMs)
                    : "—"
                }
                bg={subtleTrackBg(theme)}
              />
            </Box>

            <Box sx={{ display: "flex", justifyContent: "flex-end", mt: 1.75 }}>
              <Button
                variant="outlined"
                size="small"
                disabled={!globalStats || globalStats.totalFiles === 0}
                onClick={() => void handleResetStats()}
                sx={{ height: 28, px: 1.5, fontSize: 12 }}
              >
                {dict.reset}
              </Button>
            </Box>
          </Box>
        )}
      </Box>
    </Box>
  );
}

function HeroStatCard({
  label,
  value,
  bg,
}: {
  label: string;
  value: string;
  bg: string;
}) {
  return (
    <Box
      sx={{
        display: "flex",
        flexDirection: "column",
        gap: 0.65,
        p: 1.75,
        borderRadius: "10px",
        bgcolor: bg,
      }}
    >
      <Typography sx={{ fontSize: 11.5, color: "text.secondary", lineHeight: 1 }}>
        {label}
      </Typography>
      <Typography
        className="tabular"
        noWrap
        sx={{
          fontSize: 24,
          fontWeight: 600,
          letterSpacing: "-0.025em",
          color: "text.primary",
          lineHeight: 1.15,
        }}
      >
        {value}
      </Typography>
    </Box>
  );
}

function RecordStatCard({
  label,
  value,
  file,
  accent,
  bg,
}: {
  label: string;
  value: string;
  file?: string;
  accent?: string;
  bg: string;
}) {
  return (
    <Box
      sx={{
        display: "flex",
        flexDirection: "column",
        gap: 0.45,
        p: 1.5,
        borderRadius: "10px",
        bgcolor: bg,
        minWidth: 0,
      }}
    >
      <Typography sx={{ fontSize: 11, color: "text.secondary", lineHeight: 1 }}>
        {label}
      </Typography>
      <Typography
        className="tabular"
        noWrap
        sx={{
          fontSize: 16,
          fontWeight: 600,
          letterSpacing: "-0.015em",
          color: accent || "text.primary",
          lineHeight: 1.25,
        }}
      >
        {value}
      </Typography>
      {file !== undefined && (
        <Tooltip title={file}>
          <Typography
            noWrap
            sx={{
              fontSize: 11,
              color: "text.secondary",
              opacity: file ? 0.85 : 0,
              lineHeight: 1.2,
              minHeight: 13,
            }}
          >
            {file || " "}
          </Typography>
        </Tooltip>
      )}
    </Box>
  );
}

function HeaderOverrideRow({
  rule,
  onChange,
  onCommit,
  onRemove,
}: {
  rule: HeaderOverride;
  onChange: (patch: Partial<HeaderOverride>, commitNow?: boolean) => void;
  onCommit: () => void;
  onRemove: () => void;
}) {
  const theme = useTheme();
  return (
    <Box
      sx={{
        display: "grid",
        gridTemplateColumns: "150px 1fr 34px 28px",
        alignItems: "center",
        gap: 1,
        opacity: rule.enabled ? 1 : 0.55,
        transition: "opacity 120ms ease",
      }}
    >
      <InputBase
        value={rule.name}
        placeholder="Referer"
        inputProps={{ spellCheck: false }}
        onChange={(e) => onChange({ name: e.target.value })}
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
          fontFamily: "ui-monospace, Consolas, monospace",
          "& input::placeholder": { fontFamily: theme.typography.fontFamily },
        }}
      />
      <InputBase
        value={rule.value}
        placeholder="https://..."
        inputProps={{ spellCheck: false }}
        onChange={(e) => onChange({ value: e.target.value })}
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
          fontFamily: "ui-monospace, Consolas, monospace",
          "& input::placeholder": { fontFamily: theme.typography.fontFamily },
        }}
      />
      <AppleSwitch
        checked={rule.enabled}
        onChange={(_, v) => onChange({ enabled: v }, true)}
        inputProps={{ "aria-label": rule.name || "Header" }}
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
        gridTemplateColumns: "140px 1fr 28px",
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
            height: 30,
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
            height: 30,
            alignContent: "center",
          }}
        >
          {SKELETON_GRID_LEVELS.map((lvl, idx) => (
            <Box
              key={idx}
              sx={{
                height: 7,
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

function NumberInput({
  value,
  min,
  max,
  allowDecimal = false,
  zeroAsEmpty = false,
  placeholder,
  suffix,
  onCommit,
}: {
  value: number;
  min: number;
  max: number;
  allowDecimal?: boolean;
  zeroAsEmpty?: boolean;
  placeholder?: string;
  suffix?: string;
  onCommit: (next: number) => void;
}) {
  const format = (v: number) => (zeroAsEmpty && v === 0 ? "" : String(v));
  const [draft, setDraft] = useState(() => format(value));

  useEffect(() => {
    setDraft(format(value));
  }, [value, zeroAsEmpty]);

  const clampAndCommit = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) {
      if (zeroAsEmpty) {
        setDraft("");
        if (value !== 0) onCommit(0);
      } else {
        setDraft(format(value));
      }
      return;
    }
    const parsed = allowDecimal ? Number.parseFloat(trimmed) : Number.parseInt(trimmed, 10);
    if (!Number.isFinite(parsed)) {
      setDraft(format(value));
      return;
    }
    const clamped = Math.min(max, Math.max(min, allowDecimal ? Number(parsed.toFixed(2)) : Math.round(parsed)));
    setDraft(format(clamped));
    if (clamped !== value) onCommit(clamped);
  };

  return (
    <Box
      sx={{
        display: "flex",
        alignItems: "center",
        width: 120,
        height: 28,
        px: 1.1,
        gap: 0.5,
        borderRadius: "7px",
        border: "1px solid",
        borderColor: "divider",
        bgcolor: "background.default",
        "&:focus-within": { borderColor: "primary.main" },
      }}
    >
      <InputBase
        type="text"
        value={draft}
        placeholder={placeholder}
        inputProps={{
          inputMode: allowDecimal ? "decimal" : "numeric",
          className: "tabular",
        }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => clampAndCommit(draft)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            clampAndCommit(draft);
            (e.target as HTMLInputElement).blur();
          } else if (e.key === "Escape") {
            setDraft(format(value));
            (e.target as HTMLInputElement).blur();
          } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            const base = Number.parseFloat(draft);
            const curr = Number.isFinite(base) ? base : value;
            const delta = e.key === "ArrowUp" ? 1 : -1;
            const next = Math.min(max, Math.max(min, Math.round(curr + delta)));
            setDraft(format(next));
            if (next !== value) onCommit(next);
          }
        }}
        sx={{
          flex: 1,
          minWidth: 0,
          bgcolor: "transparent",
          fontSize: 12,
          "& input": { p: 0 },
        }}
      />
      {suffix && (
        <Typography
          sx={{ fontSize: 11, color: "text.secondary", flexShrink: 0 }}
        >
          {suffix}
        </Typography>
      )}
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
        minHeight: 44,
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

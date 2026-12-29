import { CssBaseline, ThemeProvider } from "@mui/material";
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { CaptureWindow } from "./components/CaptureWindow";
import { getDict, resolveLang } from "./i18n";
import { api, onSettingsUpdated } from "./lib/api";
import { createCarbonTheme } from "./theme";
import type { AppSettings } from "./types";

const MainShell = lazy(() => import("./components/MainShell"));

const DEFAULT_SETTINGS: AppSettings = {
  downloadDir: "",
  segments: 8,
  maxConcurrent: 3,
  speedLimitBps: 0,
  closeToTray: true,
  startMinimized: false,
  autoStart: false,
  confirmBrowserDownloads: false,
  theme: "system",
  language: "auto",
  progressStyle: "bar",
  proxyMode: "system",
  proxyUrl: "",
  proxyUsername: "",
  proxyPassword: "",
  userAgent: "",
  useBrowserHeaders: true,
  verifyEffect: "wave",
  organizeByCategory: true,
  classifyByExtension: true,
  classifyByMime: true,
  classifyBySignature: true,
  categoryPriority: ["extension", "mime", "signature"],
  categoryRules: [],
  headerOverrides: [],
  useServerFilename: true,
  useServerMime: true,
  fileConflict: "rename",
  preallocateFile: true,
  keepServerTimestamp: false,
  maxRetries: 3,
  timeoutSecs: 20,
  ignoreTlsErrors: false,
  updateChannel: "stable",
};

function parseRoute() {
  const params = new URLSearchParams(window.location.search);
  const view = params.get("view");
  return {
    isCapture: view === "capture",
    taskId: params.get("task") || undefined,
    confirmId: params.get("confirm") || undefined,
  };
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT" ||
    target.isContentEditable
  );
}

export default function App() {
  const route = useMemo(() => parseRoute(), []);
  const bootstrap = window.__CARBON_BOOTSTRAP__;

  const [settings, setSettings] = useState<AppSettings>(() =>
    bootstrap?.settings ? { ...DEFAULT_SETTINGS, ...bootstrap.settings } : DEFAULT_SETTINGS
  );
  const [systemDark, setSystemDark] = useState(() => {
    if (bootstrap?.resolvedMode) return bootstrap.resolvedMode === "dark";
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  });

  // Native desktop feel: suppress browser context menu, zoom, reload, and middle-click autoscroll
  useEffect(() => {
    const onContextMenu = (e: MouseEvent) => {
      if (!isEditableElement(e.target)) {
        e.preventDefault();
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (e.key === "F5" || e.key === "F3" || e.key === "F7") {
        e.preventDefault();
        return;
      }
      if (mod && ["r", "p", "s", "u", "g", "+", "-", "=", "0"].includes(key)) {
        e.preventDefault();
        return;
      }
      if (e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        e.preventDefault();
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
      }
    };

    const onMouseDown = (e: MouseEvent) => {
      if (e.button === 1) e.preventDefault();
    };

    const onAuxClick = (e: MouseEvent) => {
      if (e.button === 1) e.preventDefault();
    };

    document.addEventListener("contextmenu", onContextMenu);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("auxclick", onAuxClick);

    return () => {
      document.removeEventListener("contextmenu", onContextMenu);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("auxclick", onAuxClick);
    };
  }, []);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const listener = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener("change", listener);
    return () => mq.removeEventListener("change", listener);
  }, []);

  useEffect(() => {
    api
      .getSettings()
      .then((s) => setSettings({ ...DEFAULT_SETTINGS, ...s }))
      .catch(() => {});

    let unlisten: (() => void) | undefined;
    let cancelled = false;
    onSettingsUpdated((next) => setSettings({ ...DEFAULT_SETTINGS, ...next }))
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  const dict = useMemo(
    () => getDict(resolveLang(settings.language)),
    [settings.language]
  );

  const resolvedMode: "light" | "dark" =
    settings.theme === "system"
      ? systemDark
        ? "dark"
        : "light"
      : settings.theme;

  const muiTheme = useMemo(
    () => createCarbonTheme(resolvedMode),
    [resolvedMode]
  );

  const handleSettingsChange = useCallback(
    async (next: AppSettings): Promise<string | null> => {
      try {
        const saved = await api.updateSettings(next);
        setSettings({ ...DEFAULT_SETTINGS, ...saved });
        return null;
      } catch (err) {
        return err instanceof Error ? err.message : String(err);
      }
    },
    []
  );

  return (
    <ThemeProvider theme={muiTheme}>
      <CssBaseline />
      {route.isCapture ? (
        <CaptureWindow
          initialTaskId={route.taskId}
          confirmId={route.confirmId}
          settings={settings}
          dict={dict}
        />
      ) : (
        <Suspense fallback={null}>
          <MainShell
            settings={settings}
            dict={dict}
            onSettingsChange={handleSettingsChange}
          />
        </Suspense>
      )}
    </ThemeProvider>
  );
}

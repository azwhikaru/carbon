import { Folder } from "lucide-react";
import { useState } from "react";
import type { Dict } from "../i18n";
import { api } from "../lib/api";
import type { AppSettings } from "../types";

interface SettingsDialogProps {
  settings: AppSettings;
  dict: Dict;
  onClose: () => void;
  onSave: (next: AppSettings) => Promise<void>;
}

const SEGMENT_OPTIONS = [1, 4, 8, 16, 32];
const CONCURRENT_OPTIONS = [1, 2, 3, 5, 8];
const LIMIT_OPTIONS: { labelKey?: "unlimited"; label?: string; bps: number }[] = [
  { labelKey: "unlimited", bps: 0 },
  { label: "1 MB/s", bps: 1 * 1024 * 1024 },
  { label: "2 MB/s", bps: 2 * 1024 * 1024 },
  { label: "5 MB/s", bps: 5 * 1024 * 1024 },
  { label: "10 MB/s", bps: 10 * 1024 * 1024 },
  { label: "25 MB/s", bps: 25 * 1024 * 1024 },
];

export function SettingsDialog({
  settings,
  dict,
  onClose,
  onSave,
}: SettingsDialogProps) {
  const [draft, setDraft] = useState<AppSettings>({ ...settings });
  const [saving, setSaving] = useState(false);

  const patch = <K extends keyof AppSettings>(key: K, val: AppSettings[K]) => {
    setDraft((prev) => ({ ...prev, [key]: val }));
  };

  const handleBrowse = async () => {
    const picked = await api.pickFolder(draft.downloadDir);
    if (picked) patch("downloadDir", picked);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSave(draft);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: "var(--overlay)" }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-[440px] rounded-2xl border p-5"
        style={{
          background: "var(--surface)",
          borderColor: "var(--border)",
          boxShadow: "var(--shadow)",
        }}
      >
        <h2
          className="mb-4 text-[14px] font-semibold"
          style={{ color: "var(--text)" }}
        >
          {dict.settings}
        </h2>

        <div className="flex flex-col divide-y" style={{ borderColor: "var(--border)" }}>
          <Row label={dict.location}>
            <div className="flex min-w-0 items-center gap-1.5">
              <span
                className="max-w-[190px] truncate text-[12px]"
                title={draft.downloadDir}
                style={{ color: "var(--text-muted)" }}
              >
                {draft.downloadDir}
              </span>
              <button
                type="button"
                onClick={handleBrowse}
                title={dict.browse}
                aria-label={dict.browse}
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border transition-colors hover:bg-[var(--surface-hover)]"
                style={{
                  borderColor: "var(--border)",
                  color: "var(--text-muted)",
                }}
              >
                <Folder size={13} strokeWidth={1.8} />
              </button>
            </div>
          </Row>

          <Row label={dict.segments}>
            <Select
              value={String(draft.segments)}
              onChange={(v) => patch("segments", Number(v))}
              options={SEGMENT_OPTIONS.map((n) => ({
                value: String(n),
                label: String(n),
              }))}
            />
          </Row>

          <Row label={dict.concurrent}>
            <Select
              value={String(draft.maxConcurrent)}
              onChange={(v) => patch("maxConcurrent", Number(v))}
              options={CONCURRENT_OPTIONS.map((n) => ({
                value: String(n),
                label: String(n),
              }))}
            />
          </Row>

          <Row label={dict.speedLimit}>
            <Select
              value={String(draft.speedLimitBps)}
              onChange={(v) => patch("speedLimitBps", Number(v))}
              options={LIMIT_OPTIONS.map((o) => ({
                value: String(o.bps),
                label: o.labelKey ? dict[o.labelKey] : o.label!,
              }))}
            />
          </Row>

          <Row label={dict.browserCapture}>
            <Select
              value={draft.confirmBrowserDownloads ? "ask" : "auto"}
              onChange={(v) => patch("confirmBrowserDownloads", v === "ask")}
              options={[
                { value: "auto", label: dict.autoStartDownload },
                { value: "ask", label: dict.askFirst },
              ]}
            />
          </Row>

          <Row label={dict.launchAtLogin}>
            <Toggle
              checked={draft.autoStart}
              onChange={(v) => patch("autoStart", v)}
            />
          </Row>

          <Row label={dict.closeToTray}>
            <Toggle
              checked={draft.closeToTray}
              onChange={(v) => patch("closeToTray", v)}
            />
          </Row>

          <Row label={dict.startMinimized}>
            <Toggle
              checked={draft.startMinimized}
              onChange={(v) => patch("startMinimized", v)}
            />
          </Row>

          <Row label={dict.theme}>
            <Select
              value={draft.theme}
              onChange={(v) => patch("theme", v as AppSettings["theme"])}
              options={[
                { value: "system", label: dict.system },
                { value: "light", label: dict.light },
                { value: "dark", label: dict.dark },
              ]}
            />
          </Row>

          <Row label={dict.language}>
            <Select
              value={draft.language}
              onChange={(v) => patch("language", v as AppSettings["language"])}
              options={[
                { value: "auto", label: dict.auto },
                { value: "zh", label: "中文" },
                { value: "en", label: "English" },
              ]}
            />
          </Row>
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-8 cursor-pointer rounded-lg border px-3.5 text-[12.5px] font-medium transition-colors hover:bg-[var(--surface-hover)]"
            style={{
              borderColor: "var(--border)",
              color: "var(--text)",
            }}
          >
            {dict.cancel}
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="h-8 cursor-pointer rounded-lg px-4 text-[12.5px] font-medium transition-opacity disabled:opacity-50"
            style={{
              background: "var(--accent)",
              color: "var(--accent-fg)",
            }}
          >
            {dict.save}
          </button>
        </div>
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div
      className="flex h-10 items-center justify-between gap-4"
      style={{ borderColor: "var(--border)" }}
    >
      <span className="text-[12.5px]" style={{ color: "var(--text)" }}>
        {label}
      </span>
      {children}
    </div>
  );
}

function Select({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="tabular h-7 cursor-pointer rounded-md border px-2 text-[12px] outline-none"
      style={{
        background: "var(--bg)",
        borderColor: "var(--border)",
        color: "var(--text)",
      }}
    >
      {options.map((opt) => (
        <option key={opt.value} value={opt.value}>
          {opt.label}
        </option>
      ))}
    </select>
  );
}

function Toggle({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="relative h-5 w-9 shrink-0 cursor-pointer rounded-full transition-colors"
      style={{
        background: checked ? "var(--accent)" : "var(--border-strong)",
      }}
    >
      <span
        className="block h-3.5 w-3.5 rounded-full transition-transform"
        style={{
          background: checked ? "var(--accent-fg)" : "var(--surface)",
          transform: checked ? "translateX(19px)" : "translateX(3px)",
        }}
      />
    </button>
  );
}

import { Folder, Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Dict } from "../i18n";
import { api } from "../lib/api";
import { formatBytes, isHttpUrl } from "../lib/format";
import type { AddTaskRequest } from "../types";

interface NewTaskDialogProps {
  initialUrl?: string;
  initialFilename?: string;
  initialHeaders?: Record<string, string>;
  defaultDir: string;
  dict: Dict;
  onClose: () => void;
  onSubmit: (req: AddTaskRequest) => Promise<void>;
}

export function NewTaskDialog({
  initialUrl = "",
  initialFilename = "",
  initialHeaders,
  defaultDir,
  dict,
  onClose,
  onSubmit,
}: NewTaskDialogProps) {
  const [url, setUrl] = useState(initialUrl);
  const [filename, setFilename] = useState(initialFilename);
  const [saveDir, setSaveDir] = useState(defaultDir);
  const [size, setSize] = useState<number | null>(null);
  const [probing, setProbing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const urlRef = useRef<HTMLInputElement>(null);
  const filenameEdited = useRef(Boolean(initialFilename));

  useEffect(() => {
    urlRef.current?.focus();
    if (!initialUrl) {
      navigator.clipboard
        .readText()
        .then((text) => {
          if (text && isHttpUrl(text)) {
            setUrl((prev) => prev || text.trim());
          }
        })
        .catch(() => {});
    }
  }, [initialUrl]);

  useEffect(() => {
    const trimmed = url.trim();
    if (!isHttpUrl(trimmed)) {
      setSize(null);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setProbing(true);
      setError(null);
      try {
        const res = await api.probeUrl(trimmed, initialHeaders);
        if (cancelled) return;
        setSize(res.totalSize);
        if (!filenameEdited.current && res.filename) {
          setFilename(res.filename);
        }
      } catch {
        if (!cancelled) setSize(null);
      } finally {
        if (!cancelled) setProbing(false);
      }
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [url, initialHeaders]);

  const handleBrowse = async () => {
    const picked = await api.pickFolder(saveDir);
    if (picked) setSaveDir(picked);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = url.trim();
    if (!isHttpUrl(trimmed) || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit({
        url: trimmed,
        filename: filename.trim() || undefined,
        saveDir: saveDir.trim() || undefined,
        headers: initialHeaders,
        autoStart: true,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSubmitting(false);
    }
  };

  const valid = isHttpUrl(url);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: "var(--overlay)" }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-[440px] rounded-2xl border p-5"
        style={{
          background: "var(--surface)",
          borderColor: "var(--border)",
          boxShadow: "var(--shadow)",
        }}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-[14px] font-semibold" style={{ color: "var(--text)" }}>
            {dict.newTask}
          </h2>
          {probing ? (
            <Loader2
              size={14}
              className="animate-spin"
              style={{ color: "var(--text-faint)" }}
            />
          ) : (
            size !== null && (
              <span
                className="tabular text-[12px]"
                style={{ color: "var(--text-muted)" }}
              >
                {formatBytes(size)}
              </span>
            )
          )}
        </div>

        <div className="flex flex-col gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-[11.5px] font-medium" style={{ color: "var(--text-muted)" }}>
              {dict.url}
            </span>
            <input
              ref={urlRef}
              type="text"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://"
              className="h-9 rounded-lg border px-2.5 text-[12.5px] outline-none"
              style={{
                background: "var(--bg)",
                borderColor: "var(--border)",
              }}
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[11.5px] font-medium" style={{ color: "var(--text-muted)" }}>
              {dict.filename}
            </span>
            <input
              type="text"
              value={filename}
              onChange={(e) => {
                filenameEdited.current = true;
                setFilename(e.target.value);
              }}
              className="h-9 rounded-lg border px-2.5 text-[12.5px] outline-none"
              style={{
                background: "var(--bg)",
                borderColor: "var(--border)",
              }}
            />
          </label>

          <div className="flex flex-col gap-1">
            <span className="text-[11.5px] font-medium" style={{ color: "var(--text-muted)" }}>
              {dict.saveTo}
            </span>
            <div className="flex gap-2">
              <input
                type="text"
                value={saveDir}
                onChange={(e) => setSaveDir(e.target.value)}
                className="h-9 min-w-0 flex-1 rounded-lg border px-2.5 text-[12px] outline-none"
                style={{
                  background: "var(--bg)",
                  borderColor: "var(--border)",
                }}
              />
              <button
                type="button"
                onClick={handleBrowse}
                title={dict.browse}
                aria-label={dict.browse}
                className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border transition-colors hover:bg-[var(--surface-hover)]"
                style={{
                  borderColor: "var(--border)",
                  color: "var(--text-muted)",
                }}
              >
                <Folder size={15} strokeWidth={1.75} />
              </button>
            </div>
          </div>

          {error && (
            <p className="text-[12px]" style={{ color: "var(--danger)" }}>
              {error}
            </p>
          )}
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
            type="submit"
            disabled={!valid || submitting}
            className="flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-4 text-[12.5px] font-medium transition-opacity disabled:cursor-not-allowed disabled:opacity-45"
            style={{
              background: "var(--accent)",
              color: "var(--accent-fg)",
            }}
          >
            {submitting && <Loader2 size={13} className="animate-spin" />}
            <span>{dict.download}</span>
          </button>
        </div>
      </form>
    </div>
  );
}

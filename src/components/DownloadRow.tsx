import {
  AppWindow,
  File,
  FileArchive,
  FileAudio,
  FileCode2,
  FileImage,
  FileText,
  FileVideo,
  FolderOpen,
  Pause,
  Play,
  RotateCcw,
  Trash2,
} from "lucide-react";
import type { Dict } from "../i18n";
import {
  formatBytes,
  formatEta,
  formatShortTime,
  formatSpeed,
  getFileCategory,
  pathBasename,
  type FileCategory,
} from "../lib/format";
import type { DownloadTask } from "../types";

function CategoryIcon({ category }: { category: FileCategory }) {
  const props = { size: 17, strokeWidth: 1.75 };
  switch (category) {
    case "video":
      return <FileVideo {...props} />;
    case "audio":
      return <FileAudio {...props} />;
    case "image":
      return <FileImage {...props} />;
    case "archive":
      return <FileArchive {...props} />;
    case "doc":
      return <FileText {...props} />;
    case "app":
      return <AppWindow {...props} />;
    case "code":
      return <FileCode2 {...props} />;
    default:
      return <File {...props} />;
  }
}

interface DownloadRowProps {
  task: DownloadTask;
  selected: boolean;
  dict: Dict;
  onSelect: () => void;
  onContextMenu: (e: React.MouseEvent) => void;
  onPause: () => void;
  onResume: () => void;
  onRetry: () => void;
  onOpen: () => void;
  onReveal: () => void;
  onRemove: () => void;
}

export function DownloadRow({
  task,
  selected,
  dict,
  onSelect,
  onContextMenu,
  onPause,
  onResume,
  onRetry,
  onOpen,
  onReveal,
  onRemove,
}: DownloadRowProps) {
  const category = getFileCategory(task.filename, task.mime);
  const isDownloading = task.status === "downloading";
  const isPaused = task.status === "paused";
  const isQueued = task.status === "queued";
  const isCompleted = task.status === "completed";
  const isError = task.status === "error";

  const hasTotal = task.totalSize !== null && task.totalSize > 0;
  const pct = hasTotal
    ? Math.min(100, Math.round((task.downloaded / (task.totalSize as number)) * 100))
    : 0;

  let rightMetric = "";
  let rightColor = "var(--text-muted)";
  if (isDownloading) {
    const etaStr = formatEta(task.eta);
    rightMetric = etaStr
      ? `${formatSpeed(task.speed)} · ${etaStr}`
      : formatSpeed(task.speed);
    rightColor = "var(--text)";
  } else if (isQueued) {
    rightMetric = dict.queued;
  } else if (isPaused) {
    rightMetric = dict.paused;
  } else if (isError) {
    rightMetric = dict.failed;
    rightColor = "var(--danger)";
  } else if (isCompleted) {
    rightMetric = formatBytes(task.totalSize ?? task.downloaded);
  }

  return (
    <div
      role="option"
      aria-selected={selected}
      onClick={onSelect}
      onDoubleClick={() => {
        if (isCompleted) onOpen();
      }}
      onContextMenu={onContextMenu}
      className="group flex h-16 cursor-default items-center gap-3 border-b px-3.5 transition-colors"
      style={{
        borderColor: "var(--border)",
        background: selected ? "var(--surface-hover)" : "transparent",
      }}
    >
      <div
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
        style={{
          background: "var(--surface-subtle)",
          color: isError ? "var(--danger)" : "var(--text-muted)",
        }}
      >
        <CategoryIcon category={category} />
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex items-center justify-between gap-3">
          <span
            className="truncate text-[13px] font-medium"
            title={task.filename}
            style={{ color: "var(--text)" }}
          >
            {task.filename}
          </span>
          <span
            className="tabular shrink-0 text-[11.5px] font-medium"
            style={{ color: rightColor }}
          >
            {rightMetric}
          </span>
        </div>

        {isCompleted ? (
          <div
            className="flex items-center gap-2 text-[11.5px]"
            style={{ color: "var(--text-faint)" }}
          >
            <span className="truncate">{pathBasename(task.saveDir)}</span>
            <span>·</span>
            <span className="tabular shrink-0">
              {formatShortTime(task.completedAt)}
            </span>
          </div>
        ) : (
          <div className="flex items-center gap-2.5">
            <div
              className="relative h-[3px] flex-1 overflow-hidden rounded-full"
              style={{ background: "var(--track)" }}
            >
              {isDownloading && !hasTotal ? (
                <div className="indeterminate-bar" />
              ) : hasTotal && task.segments.length > 0 ? (
                task.segments.map((seg) => {
                  const total = task.totalSize as number;
                  const leftPct = (seg.start / total) * 100;
                  const widthPct = (seg.downloaded / total) * 100;
                  if (widthPct <= 0) return null;
                  return (
                    <div
                      key={seg.id}
                      className="absolute top-0 bottom-0"
                      style={{
                        left: `${leftPct}%`,
                        width: `${widthPct}%`,
                        background: isError
                          ? "var(--danger)"
                          : isPaused
                            ? "var(--bar-paused)"
                            : "var(--bar)",
                      }}
                    />
                  );
                })
              ) : (
                <div
                  className="h-full rounded-full transition-[width] duration-150"
                  style={{
                    width: `${pct}%`,
                    background: isError
                      ? "var(--danger)"
                      : isPaused
                        ? "var(--bar-paused)"
                        : "var(--bar)",
                  }}
                />
              )}
            </div>

            <span
              className="tabular shrink-0 text-[11px]"
              style={{ color: "var(--text-faint)" }}
            >
              {hasTotal
                ? `${formatBytes(task.downloaded)} / ${formatBytes(task.totalSize)} · ${pct}%`
                : formatBytes(task.downloaded)}
            </span>
          </div>
        )}
      </div>

      <div
        className={`flex shrink-0 items-center gap-0.5 transition-opacity ${
          isDownloading || isQueued || isError || selected
            ? "opacity-100"
            : "opacity-0 group-hover:opacity-100 focus-within:opacity-100"
        }`}
      >
        {(isDownloading || isQueued) && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onPause();
            }}
            title={dict.pause}
            aria-label={dict.pause}
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-[var(--surface-subtle)]"
            style={{ color: "var(--text-muted)" }}
          >
            <Pause size={14} strokeWidth={1.9} />
          </button>
        )}

        {isPaused && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onResume();
            }}
            title={dict.resume}
            aria-label={dict.resume}
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-[var(--surface-subtle)]"
            style={{ color: "var(--text-muted)" }}
          >
            <Play size={14} strokeWidth={1.9} />
          </button>
        )}

        {isError && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onRetry();
            }}
            title={dict.retry}
            aria-label={dict.retry}
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-[var(--surface-subtle)]"
            style={{ color: "var(--text-muted)" }}
          >
            <RotateCcw size={14} strokeWidth={1.9} />
          </button>
        )}

        {isCompleted && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onReveal();
            }}
            title={dict.showInFolder}
            aria-label={dict.showInFolder}
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-[var(--surface-subtle)]"
            style={{ color: "var(--text-muted)" }}
          >
            <FolderOpen size={14} strokeWidth={1.85} />
          </button>
        )}

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          title={dict.remove}
          aria-label={dict.remove}
          className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-[var(--danger-bg)] hover:text-[var(--danger)]"
          style={{ color: "var(--text-muted)" }}
        >
          <Trash2 size={14} strokeWidth={1.8} />
        </button>
      </div>
    </div>
  );
}

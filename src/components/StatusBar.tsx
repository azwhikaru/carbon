import { ArrowDown, Pause, Play, Trash2 } from "lucide-react";
import type { Dict } from "../i18n";
import { formatSpeed } from "../lib/format";

interface StatusBarProps {
  totalSpeed: number;
  activeCount: number;
  pausedCount: number;
  completedCount: number;
  speedLimitBps: number;
  browserConnected: boolean;
  dict: Dict;
  onPauseAll: () => void;
  onResumeAll: () => void;
  onClearCompleted: () => void;
  onCycleSpeedLimit: () => void;
}

export function StatusBar({
  totalSpeed,
  activeCount,
  pausedCount,
  completedCount,
  speedLimitBps,
  browserConnected,
  dict,
  onPauseAll,
  onResumeAll,
  onClearCompleted,
  onCycleSpeedLimit,
}: StatusBarProps) {
  const limitLabel =
    speedLimitBps > 0 ? formatSpeed(speedLimitBps) : dict.unlimited;

  return (
    <footer
      className="chrome flex h-[30px] shrink-0 items-center justify-between border-t px-3.5 text-[11.5px]"
      style={{
        borderColor: "var(--border)",
        background: "var(--surface)",
        color: "var(--text-muted)",
      }}
    >
      <div className="flex items-center gap-2">
        {activeCount > 0 ? (
          <span
            className="tabular flex items-center gap-1 font-medium"
            style={{ color: "var(--text)" }}
          >
            <ArrowDown size={11} strokeWidth={2.2} />
            {formatSpeed(totalSpeed)}
          </span>
        ) : (
          <span className="flex items-center gap-1.5">
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{ background: "var(--text-faint)" }}
            />
            {dict.idle}
          </span>
        )}
      </div>

      <div className="flex items-center gap-2">
        {activeCount > 0 && (
          <button
            type="button"
            onClick={onPauseAll}
            title={dict.pauseAll}
            aria-label={dict.pauseAll}
            className="flex h-5 w-5 cursor-pointer items-center justify-center rounded transition-colors hover:bg-[var(--surface-hover)]"
            style={{ color: "var(--text-muted)" }}
          >
            <Pause size={11} strokeWidth={2} />
          </button>
        )}

        {pausedCount > 0 && (
          <button
            type="button"
            onClick={onResumeAll}
            title={dict.resumeAll}
            aria-label={dict.resumeAll}
            className="flex h-5 w-5 cursor-pointer items-center justify-center rounded transition-colors hover:bg-[var(--surface-hover)]"
            style={{ color: "var(--text-muted)" }}
          >
            <Play size={11} strokeWidth={2} />
          </button>
        )}

        {completedCount > 0 && (
          <button
            type="button"
            onClick={onClearCompleted}
            title={dict.clearCompleted}
            aria-label={dict.clearCompleted}
            className="flex h-5 w-5 cursor-pointer items-center justify-center rounded transition-colors hover:bg-[var(--surface-hover)]"
            style={{ color: "var(--text-muted)" }}
          >
            <Trash2 size={11} strokeWidth={1.9} />
          </button>
        )}

        <button
          type="button"
          onClick={onCycleSpeedLimit}
          title={dict.speedLimit}
          className="tabular cursor-pointer rounded px-1.5 py-0.5 text-[11px] transition-colors hover:bg-[var(--surface-hover)]"
          style={{
            color: speedLimitBps > 0 ? "var(--text)" : "var(--text-muted)",
          }}
        >
          {limitLabel}
        </button>

        <span
          className="flex items-center gap-1.5 pl-1"
          style={{ color: "var(--text-muted)" }}
        >
          <span
            className="h-1.5 w-1.5 rounded-full"
            style={{
              background: browserConnected
                ? "var(--success)"
                : "var(--text-faint)",
            }}
          />
          <span className="text-[11px]">{dict.browser}</span>
        </span>
      </div>
    </footer>
  );
}

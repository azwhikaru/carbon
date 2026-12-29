import {
  ArrowDown,
  Copy,
  FolderOpen,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { useEffect, useState } from "react";
import type { Dict } from "../i18n";
import type { DownloadTask } from "../types";
import { DownloadRow } from "./DownloadRow";

interface DownloadListProps {
  tasks: DownloadTask[];
  selectedId: string | null;
  dict: Dict;
  onSelect: (id: string | null) => void;
  onOpenNew: () => void;
  onPause: (id: string) => void;
  onResume: (id: string) => void;
  onRetry: (id: string) => void;
  onOpen: (id: string) => void;
  onReveal: (id: string) => void;
  onDelete: (id: string, deleteFile: boolean) => void;
}

interface MenuState {
  task: DownloadTask;
  x: number;
  y: number;
}

export function DownloadList({
  tasks,
  selectedId,
  dict,
  onSelect,
  onOpenNew,
  onPause,
  onResume,
  onRetry,
  onOpen,
  onReveal,
  onDelete,
}: DownloadListProps) {
  const [menu, setMenu] = useState<MenuState | null>(null);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener("click", close);
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("blur", close);
    };
  }, [menu]);

  const handleContextMenu = (task: DownloadTask, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    onSelect(task.id);
    const maxW = window.innerWidth - 180;
    const maxH = window.innerHeight - 200;
    setMenu({
      task,
      x: Math.min(e.clientX, Math.max(8, maxW)),
      y: Math.min(e.clientY, Math.max(8, maxH)),
    });
  };

  if (tasks.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4">
        <div
          className="flex h-12 w-12 items-center justify-center rounded-2xl"
          style={{
            background: "var(--surface-subtle)",
            color: "var(--text-faint)",
          }}
        >
          <ArrowDown size={20} strokeWidth={1.75} />
        </div>
        <button
          type="button"
          onClick={onOpenNew}
          className="flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-3.5 text-[12.5px] font-medium transition-colors"
          style={{ background: "var(--accent)", color: "var(--accent-fg)" }}
        >
          <Plus size={14} strokeWidth={2.2} />
          <span>{dict.newTask}</span>
        </button>
      </div>
    );
  }

  return (
    <div
      className="relative flex-1 overflow-y-auto"
      role="listbox"
      onClick={(e) => {
        if (e.target === e.currentTarget) onSelect(null);
      }}
    >
      {tasks.map((task) => (
        <DownloadRow
          key={task.id}
          task={task}
          selected={selectedId === task.id}
          dict={dict}
          onSelect={() => onSelect(task.id)}
          onContextMenu={(e) => handleContextMenu(task, e)}
          onPause={() => onPause(task.id)}
          onResume={() => onResume(task.id)}
          onRetry={() => onRetry(task.id)}
          onOpen={() => onOpen(task.id)}
          onReveal={() => onReveal(task.id)}
          onRemove={() => onDelete(task.id, false)}
        />
      ))}

      {menu && (
        <div
          role="menu"
          onClick={(e) => e.stopPropagation()}
          className="chrome fixed z-50 min-w-[164px] rounded-xl border p-1"
          style={{
            left: menu.x,
            top: menu.y,
            background: "var(--surface)",
            borderColor: "var(--border)",
            boxShadow: "var(--shadow)",
          }}
        >
          {menu.task.status === "completed" && (
            <>
              <MenuItem
                icon={<ArrowDown size={13} />}
                label={dict.open}
                onClick={() => {
                  onOpen(menu.task.id);
                  setMenu(null);
                }}
              />
              <MenuItem
                icon={<FolderOpen size={13} />}
                label={dict.showInFolder}
                onClick={() => {
                  onReveal(menu.task.id);
                  setMenu(null);
                }}
              />
            </>
          )}

          {(menu.task.status === "downloading" ||
            menu.task.status === "queued") && (
            <MenuItem
              icon={<Pause size={13} />}
              label={dict.pause}
              onClick={() => {
                onPause(menu.task.id);
                setMenu(null);
              }}
            />
          )}

          {menu.task.status === "paused" && (
            <MenuItem
              icon={<Play size={13} />}
              label={dict.resume}
              onClick={() => {
                onResume(menu.task.id);
                setMenu(null);
              }}
            />
          )}

          {menu.task.status === "error" && (
            <MenuItem
              icon={<RotateCcw size={13} />}
              label={dict.retry}
              onClick={() => {
                onRetry(menu.task.id);
                setMenu(null);
              }}
            />
          )}

          <MenuItem
            icon={<Copy size={13} />}
            label={dict.copyLink}
            onClick={() => {
              void navigator.clipboard.writeText(menu.task.url);
              setMenu(null);
            }}
          />

          <div
            className="my-1 h-px"
            style={{ background: "var(--border)" }}
          />

          <MenuItem
            icon={<Trash2 size={13} />}
            label={dict.remove}
            onClick={() => {
              onDelete(menu.task.id, false);
              setMenu(null);
            }}
          />

          {menu.task.status === "completed" && (
            <MenuItem
              icon={<Trash2 size={13} />}
              label={dict.deleteFile}
              danger
              onClick={() => {
                onDelete(menu.task.id, true);
                setMenu(null);
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}

function MenuItem({
  icon,
  label,
  danger,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className="flex h-7 w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 text-left text-[12px] transition-colors hover:bg-[var(--surface-hover)]"
      style={{ color: danger ? "var(--danger)" : "var(--text)" }}
    >
      <span style={{ color: danger ? "var(--danger)" : "var(--text-muted)" }}>
        {icon}
      </span>
      <span>{label}</span>
    </button>
  );
}

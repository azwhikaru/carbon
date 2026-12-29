import { Plus, Search, Settings, X } from "lucide-react";
import { useEffect, useRef } from "react";
import type { Dict } from "../i18n";
import type { FilterTab } from "../types";

interface TopBarProps {
  tab: FilterTab;
  onTabChange: (tab: FilterTab) => void;
  counts: { all: number; active: number; completed: number };
  search: string;
  searchOpen: boolean;
  onSearchOpen: (open: boolean) => void;
  onSearchChange: (value: string) => void;
  onOpenNew: () => void;
  onOpenSettings: () => void;
  dict: Dict;
}

export function TopBar({
  tab,
  onTabChange,
  counts,
  search,
  searchOpen,
  onSearchOpen,
  onSearchChange,
  onOpenNew,
  onOpenSettings,
  dict,
}: TopBarProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (searchOpen) {
      inputRef.current?.focus();
    }
  }, [searchOpen]);

  const tabs: { key: FilterTab; label: string; count: number }[] = [
    { key: "all", label: dict.all, count: counts.all },
    { key: "active", label: dict.active, count: counts.active },
    { key: "completed", label: dict.completed, count: counts.completed },
  ];

  return (
    <div
      className="chrome flex h-12 shrink-0 items-center justify-between gap-3 border-b px-3.5"
      style={{ borderColor: "var(--border)", background: "var(--bg)" }}
    >
      <div
        className="flex items-center rounded-lg p-0.5"
        style={{ background: "var(--surface-subtle)" }}
        role="tablist"
      >
        {tabs.map((item) => {
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onTabChange(item.key)}
              className="flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-[12px] font-medium transition-all"
              style={{
                background: active ? "var(--surface)" : "transparent",
                color: active ? "var(--text)" : "var(--text-muted)",
                boxShadow: active ? "0 1px 2px rgba(0,0,0,0.06)" : "none",
              }}
            >
              <span>{item.label}</span>
              {item.count > 0 && (
                <span
                  className="tabular text-[11px]"
                  style={{ color: active ? "var(--text-muted)" : "var(--text-faint)" }}
                >
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-1.5">
        {searchOpen ? (
          <div
            className="flex h-8 w-44 items-center gap-1.5 rounded-lg border px-2"
            style={{
              background: "var(--surface)",
              borderColor: "var(--border-strong)",
            }}
          >
            <Search size={13} style={{ color: "var(--text-faint)" }} className="shrink-0" />
            <input
              ref={inputRef}
              type="text"
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  onSearchChange("");
                  onSearchOpen(false);
                }
              }}
              placeholder={dict.search}
              className="w-full bg-transparent text-[12px] outline-none"
            />
            <button
              type="button"
              onClick={() => {
                onSearchChange("");
                onSearchOpen(false);
              }}
              aria-label={dict.cancel}
              className="cursor-pointer rounded p-0.5 hover:bg-[var(--surface-hover)]"
              style={{ color: "var(--text-faint)" }}
            >
              <X size={12} />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => onSearchOpen(true)}
            title={dict.search}
            aria-label={dict.search}
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-[var(--surface-hover)]"
            style={{ color: "var(--text-muted)" }}
          >
            <Search size={15} strokeWidth={1.75} />
          </button>
        )}

        <button
          type="button"
          onClick={onOpenSettings}
          title={dict.settings}
          aria-label={dict.settings}
          className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-[var(--surface-hover)]"
          style={{ color: "var(--text-muted)" }}
        >
          <Settings size={15} strokeWidth={1.75} />
        </button>

        <button
          type="button"
          onClick={onOpenNew}
          title={dict.newTask}
          aria-label={dict.newTask}
          className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg transition-colors"
          style={{
            background: "var(--accent)",
            color: "var(--accent-fg)",
          }}
        >
          <Plus size={16} strokeWidth={2.2} />
        </button>
      </div>
    </div>
  );
}

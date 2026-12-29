import { Minus, X } from "lucide-react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { CarbonLogo } from "./CarbonLogo";
import type { Dict } from "../i18n";

interface TitleBarProps {
  platform: string;
  dict: Dict;
  onHide: () => void;
}

export function TitleBar({ platform, dict, onHide }: TitleBarProps) {
  const isMac = platform === "macos";

  const handleMinimize = () => {
    void getCurrentWindow().minimize();
  };

  return (
    <header
      className="chrome flex h-9 shrink-0 items-center justify-between border-b"
      style={{ borderColor: "var(--border)", background: "var(--surface)" }}
    >
      <div
        data-tauri-drag-region
        className={`flex h-full flex-1 items-center gap-2 ${isMac ? "pl-20" : "pl-3.5"}`}
      >
        <CarbonLogo size={16} />
        <span
          data-tauri-drag-region
          className="text-[12.5px] font-semibold tracking-tight"
          style={{ color: "var(--text)" }}
        >
          Carbon
        </span>
      </div>

      {!isMac && (
        <div className="flex h-full items-center">
          <button
            type="button"
            onClick={handleMinimize}
            title={dict.minimize}
            aria-label={dict.minimize}
            className="flex h-full w-10 cursor-pointer items-center justify-center transition-colors hover:bg-[var(--surface-hover)]"
            style={{ color: "var(--text-muted)" }}
          >
            <Minus size={14} strokeWidth={1.75} />
          </button>
          <button
            type="button"
            onClick={onHide}
            title={dict.hide}
            aria-label={dict.hide}
            className="flex h-full w-10 cursor-pointer items-center justify-center transition-colors hover:bg-[var(--danger)] hover:text-white"
            style={{ color: "var(--text-muted)" }}
          >
            <X size={14} strokeWidth={1.75} />
          </button>
        </div>
      )}
    </header>
  );
}

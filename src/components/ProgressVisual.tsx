import { alpha, Box, LinearProgress, useTheme } from "@mui/material";
import { useMemo } from "react";
import type { ProgressStyle, SegmentState, TaskStatus } from "../types";

interface ProgressVisualProps {
  style: ProgressStyle;
  variant: "row" | "window";
  status: TaskStatus;
  downloaded: number;
  totalSize: number | null;
  segments: SegmentState[];
}

function computeCellFills(
  cellCount: number,
  totalSize: number,
  downloaded: number,
  segments: SegmentState[]
): number[] {
  const fills = new Array<number>(cellCount).fill(0);
  if (totalSize <= 0) return fills;
  const cellBytes = totalSize / cellCount;

  if (segments.length > 0) {
    for (const seg of segments) {
      if (seg.downloaded <= 0) continue;
      const sStart = seg.start;
      const sEnd = seg.start + seg.downloaded;
      const first = Math.max(0, Math.floor(sStart / cellBytes));
      const last = Math.min(cellCount - 1, Math.floor((sEnd - 0.001) / cellBytes));
      for (let i = first; i <= last; i++) {
        const bStart = i * cellBytes;
        const bEnd = (i + 1) * cellBytes;
        const overlap = Math.max(0, Math.min(sEnd, bEnd) - Math.max(sStart, bStart));
        fills[i] = Math.min(1, fills[i] + overlap / cellBytes);
      }
    }
    return fills;
  }

  // Single-stream fallback
  if (downloaded > 0) {
    const first = 0;
    const last = Math.min(cellCount - 1, Math.floor((downloaded - 0.001) / cellBytes));
    for (let i = first; i <= last; i++) {
      const bStart = i * cellBytes;
      const bEnd = (i + 1) * cellBytes;
      const overlap = Math.max(0, Math.min(downloaded, bEnd) - Math.max(0, bStart));
      fills[i] = Math.min(1, overlap / cellBytes);
    }
  }
  return fills;
}

export function ProgressVisual({
  style,
  variant,
  status,
  downloaded,
  totalSize,
  segments,
}: ProgressVisualProps) {
  const theme = useTheme();
  const isDark = theme.palette.mode === "dark";
  const isDownloading = status === "downloading";
  const isPaused = status === "paused";
  const isQueued = status === "queued";
  const isCompleted = status === "completed";
  const isError = status === "error";

  const hasTotal = totalSize !== null && totalSize > 0;
  const accentColor = isError
    ? theme.palette.error.main
    : isCompleted
      ? theme.palette.success.main
      : isPaused
        ? isDark
          ? "rgba(152,152,157,0.62)"
          : "rgba(110,110,115,0.58)"
        : theme.palette.primary.main;

  const trackColor = isDark
    ? "rgba(255,255,255,0.08)"
    : "rgba(0,0,0,0.065)";

  const cols = variant === "window" ? 28 : 32;
  const rows = variant === "window" ? 4 : 1;
  const cellCount = cols * rows;

  const cellFills = useMemo(() => {
    if (style !== "grid" || !hasTotal) return [];
    if (isCompleted) return new Array<number>(cellCount).fill(1);
    return computeCellFills(cellCount, totalSize as number, downloaded, segments);
  }, [style, hasTotal, isCompleted, cellCount, totalSize, downloaded, segments]);

  if (style === "grid") {
    const gap = variant === "window" ? "3px" : "2px";
    const cellHeight = variant === "window" ? 10 : 6;
    const cellRadius = variant === "window" ? "2.5px" : "1.5px";
    const indeterminate = isQueued || (isDownloading && !hasTotal);

    return (
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
          gap,
          flex: 1,
          width: "100%",
        }}
      >
        {indeterminate
          ? Array.from({ length: cellCount }, (_, idx) => (
              <Box
                key={idx}
                className="anim-cell-wave"
                sx={{
                  height: cellHeight,
                  borderRadius: cellRadius,
                  bgcolor: alpha(accentColor, 0.55),
                  animationDelay: `${(idx % cols) * 45}ms`,
                }}
              />
            ))
          : Array.from({ length: cellCount }, (_, idx) => {
              const fill = cellFills[idx] ?? 0;
              const isPartial = fill > 0.001 && fill < 0.999;
              const bg =
                fill <= 0.001
                  ? trackColor
                  : fill < 0.5
                    ? alpha(accentColor, 0.36)
                    : fill < 0.999
                      ? alpha(accentColor, 0.7)
                      : accentColor;
              return (
                <Box
                  key={idx}
                  className={isDownloading && isPartial ? "anim-cell-pulse" : undefined}
                  sx={{
                    height: cellHeight,
                    borderRadius: cellRadius,
                    bgcolor: bg,
                    transition: "background-color 180ms ease",
                  }}
                />
              );
            })}
      </Box>
    );
  }

  // Bar mode (IDM/NDM segmented progress bar)
  const height = variant === "window" ? 7 : 4;
  if (isQueued || (isDownloading && !hasTotal)) {
    return (
      <LinearProgress
        sx={{
          flex: 1,
          width: "100%",
          height,
          borderRadius: 999,
          bgcolor: trackColor,
          "& .MuiLinearProgress-bar": {
            borderRadius: 999,
            bgcolor: accentColor,
          },
        }}
      />
    );
  }

  const pct = hasTotal
    ? Math.min(100, (downloaded / (totalSize as number)) * 100)
    : isCompleted
      ? 100
      : 0;

  return (
    <Box
      sx={{
        position: "relative",
        flex: 1,
        width: "100%",
        height,
        borderRadius: 999,
        overflow: "hidden",
        bgcolor: trackColor,
      }}
    >
      {hasTotal && segments.length > 0 && !isCompleted ? (
        segments.map((seg) => {
          const total = totalSize as number;
          const leftPct = (seg.start / total) * 100;
          const widthPct = (seg.downloaded / total) * 100;
          if (widthPct <= 0) return null;
          return (
            <Box
              key={seg.id}
              className={isDownloading ? "anim-shimmer" : undefined}
              sx={{
                position: "absolute",
                top: 0,
                bottom: 0,
                left: `${leftPct}%`,
                width: `${widthPct}%`,
                bgcolor: accentColor,
                transition: "width 140ms linear",
              }}
            />
          );
        })
      ) : (
        <Box
          className={isDownloading ? "anim-shimmer" : undefined}
          sx={{
            height: "100%",
            width: `${pct}%`,
            borderRadius: 999,
            bgcolor: accentColor,
            transition: "width 140ms linear",
          }}
        />
      )}
    </Box>
  );
}

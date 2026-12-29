import { alpha, Box, Typography, useTheme } from "@mui/material";
import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { formatSpeed } from "../lib/format";
import type { SpeedSample } from "../types";

interface SpeedChartProps {
  samples: SpeedSample[];
  live?: boolean;
  height?: number;
  fill?: boolean;
  netLabel: string;
  diskLabel: string;
}

const LIVE_SLOTS = 60;

function niceScale(maxBps: number): number {
  if (maxBps <= 0) return 1024 * 1024;
  const units = [
    256 * 1024,
    512 * 1024,
    1024 * 1024,
    2 * 1024 * 1024,
    5 * 1024 * 1024,
    10 * 1024 * 1024,
    20 * 1024 * 1024,
    50 * 1024 * 1024,
    100 * 1024 * 1024,
    200 * 1024 * 1024,
    500 * 1024 * 1024,
    1024 * 1024 * 1024,
  ];
  for (const u of units) {
    if (maxBps <= u) return u;
  }
  return Math.ceil(maxBps / (256 * 1024 * 1024)) * 256 * 1024 * 1024;
}

export function SpeedChart({
  samples,
  live = false,
  height = 88,
  fill = false,
  netLabel,
  diskLabel,
}: SpeedChartProps) {
  const theme = useTheme();
  const isDark = theme.palette.mode === "dark";
  const gradId = useId();
  const diskGradId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 444, height });
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const nextW = Math.round(el.clientWidth);
      const nextH = fill ? Math.round(el.clientHeight) : height;
      setSize((prev) => {
        const w = nextW > 40 ? nextW : prev.width;
        const h = nextH > 40 ? nextH : prev.height;
        if (prev.width === w && prev.height === h) return prev;
        return { width: w, height: h };
      });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [fill, height]);

  const width = size.width;
  const chartHeight = fill ? size.height : height;
  const padTop = 18;
  const padBottom = 4;
  const plotH = Math.max(24, chartHeight - padTop - padBottom);

  const { slots, maxScale, barWidth, barGap, startOffset } = useMemo(() => {
    const count = live ? LIVE_SLOTS : Math.max(samples.length, 1);
    const trimmed = live ? samples.slice(-LIVE_SLOTS) : samples;
    let peak = 0;
    for (const s of trimmed) {
      if (s.netBps > peak) peak = s.netBps;
      if (s.diskBps > peak) peak = s.diskBps;
    }
    const scale = niceScale(peak);
    const gap = count > 40 ? 1.5 : 2;
    const bw = Math.max(2, (width - gap * (count - 1)) / count);
    const offset = live ? Math.max(0, LIVE_SLOTS - trimmed.length) : 0;
    return {
      slots: trimmed,
      maxScale: scale,
      barWidth: bw,
      barGap: gap,
      startOffset: offset,
    };
  }, [samples, live, width]);

  const points = useMemo(() => {
    return slots.map((s, idx) => {
      const slotIndex = startOffset + idx;
      const x = slotIndex * (barWidth + barGap);
      const cx = x + barWidth / 2;
      const netH = s.netBps > 0 ? Math.max(2, (s.netBps / maxScale) * plotH) : 0;
      const diskY = padTop + plotH - (s.diskBps / maxScale) * plotH;
      return { x, cx, netH, netY: padTop + plotH - netH, diskY, s };
    });
  }, [slots, startOffset, barWidth, barGap, maxScale, plotH]);

  const { linePath, areaPath } = useMemo(() => {
    if (points.length === 0) return { linePath: "", areaPath: "" };
    if (points.length === 1) {
      const p = points[0];
      const x0 = Math.max(0, p.x);
      const x1 = Math.min(width, p.x + barWidth);
      const base = padTop + plotH;
      return {
        linePath: `M ${x0} ${p.diskY} L ${x1} ${p.diskY}`,
        areaPath: `M ${x0} ${base} L ${x0} ${p.diskY} L ${x1} ${p.diskY} L ${x1} ${base} Z`,
      };
    }
    let d = `M ${points[0].cx.toFixed(1)} ${points[0].diskY.toFixed(1)}`;
    for (let i = 1; i < points.length; i++) {
      const prev = points[i - 1];
      const curr = points[i];
      const midX = ((prev.cx + curr.cx) / 2).toFixed(1);
      d += ` Q ${prev.cx.toFixed(1)} ${prev.diskY.toFixed(1)}, ${midX} ${((prev.diskY + curr.diskY) / 2).toFixed(1)}`;
    }
    const last = points[points.length - 1];
    d += ` L ${last.cx.toFixed(1)} ${last.diskY.toFixed(1)}`;
    const base = (padTop + plotH).toFixed(1);
    const area = `${d} L ${last.cx.toFixed(1)} ${base} L ${points[0].cx.toFixed(1)} ${base} Z`;
    return { linePath: d, areaPath: area };
  }, [points, barWidth, plotH, width]);

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (points.length === 0) {
      setHoverIdx(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    let nearest = 0;
    let bestDist = Infinity;
    for (let i = 0; i < points.length; i++) {
      const dist = Math.abs(points[i].cx - mx);
      if (dist < bestDist) {
        bestDist = dist;
        nearest = i;
      }
    }
    setHoverIdx(bestDist <= Math.max(24, barWidth * 2) ? nearest : null);
  };

  const gridColor = isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.07)";
  const hovered = hoverIdx !== null ? points[hoverIdx] : null;
  const primary = theme.palette.primary.main;
  const success = theme.palette.success.main;

  return (
    <Box
      ref={containerRef}
      sx={{
        position: "relative",
        width: "100%",
        height: fill ? "100%" : height,
        minHeight: fill ? 72 : undefined,
        flex: fill ? 1 : undefined,
        overflow: "hidden",
      }}
    >
      {/* Top-left inline legend or hover readout */}
      <Box
        sx={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          pointerEvents: "none",
          zIndex: 1,
        }}
      >
        <Box sx={{ display: "flex", alignItems: "center", gap: 1.25 }}>
          <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
            <Box
              sx={{
                width: 6,
                height: 6,
                borderRadius: "2px",
                bgcolor: primary,
              }}
            />
            <Typography
              className="tabular"
              sx={{ fontSize: 10.5, color: "text.secondary", lineHeight: 1 }}
            >
              {hovered ? `${netLabel} ${formatSpeed(hovered.s.netBps)}` : netLabel}
            </Typography>
          </Box>
          <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
            <Box
              sx={{
                width: 8,
                height: 2,
                borderRadius: 1,
                bgcolor: success,
              }}
            />
            <Typography
              className="tabular"
              sx={{ fontSize: 10.5, color: "text.secondary", lineHeight: 1 }}
            >
              {hovered ? `${diskLabel} ${formatSpeed(hovered.s.diskBps)}` : diskLabel}
            </Typography>
          </Box>
        </Box>

        <Typography
          className="tabular"
          sx={{
            fontSize: 10,
            color: "text.secondary",
            opacity: 0.72,
            lineHeight: 1,
          }}
        >
          {formatSpeed(maxScale)}
        </Typography>
      </Box>

      <svg
        width={width}
        height={chartHeight}
        style={{ display: "block", overflow: "visible" }}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHoverIdx(null)}
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={primary} stopOpacity={isDark ? 0.9 : 0.85} />
            <stop offset="100%" stopColor={primary} stopOpacity={isDark ? 0.35 : 0.42} />
          </linearGradient>
          <linearGradient id={diskGradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={success} stopOpacity={0.18} />
            <stop offset="100%" stopColor={success} stopOpacity={0.01} />
          </linearGradient>
        </defs>

        {/* Horizontal gridlines */}
        <line
          x1={0}
          y1={padTop}
          x2={width}
          y2={padTop}
          stroke={gridColor}
          strokeWidth={1}
          strokeDasharray="2 3"
        />
        <line
          x1={0}
          y1={padTop + plotH / 2}
          x2={width}
          y2={padTop + plotH / 2}
          stroke={gridColor}
          strokeWidth={1}
          strokeDasharray="2 3"
        />
        <line
          x1={0}
          y1={padTop + plotH}
          x2={width}
          y2={padTop + plotH}
          stroke={gridColor}
          strokeWidth={1}
        />

        {/* Steam-style network speed vertical bars */}
        {points.map((p, idx) =>
          p.netH > 0 ? (
            <rect
              key={idx}
              x={p.x}
              y={p.netY}
              width={barWidth}
              height={p.netH}
              rx={Math.min(1.5, barWidth / 2)}
              fill={
                hoverIdx === idx ? primary : `url(#${gradId})`
              }
              opacity={hoverIdx !== null && hoverIdx !== idx ? 0.55 : 1}
            />
          ) : null
        )}

        {/* Disk write speed smooth area + line */}
        {areaPath && <path d={areaPath} fill={`url(#${diskGradId})`} />}
        {linePath && (
          <path
            d={linePath}
            fill="none"
            stroke={success}
            strokeWidth={1.65}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {/* Hover hairline + marker dots */}
        {hovered && (
          <g pointerEvents="none">
            <line
              x1={hovered.cx}
              y1={padTop}
              x2={hovered.cx}
              y2={padTop + plotH}
              stroke={alpha(theme.palette.text.primary, 0.25)}
              strokeWidth={1}
            />
            <circle
              cx={hovered.cx}
              cy={hovered.diskY}
              r={2.8}
              fill={success}
              stroke={isDark ? "#19191C" : "#FFFFFF"}
              strokeWidth={1.25}
            />
          </g>
        )}
      </svg>
    </Box>
  );
}

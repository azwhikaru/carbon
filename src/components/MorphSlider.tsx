import { Box, Tooltip, Typography, useTheme } from "@mui/material";
import { useEffect, useRef, useState } from "react";

export interface MorphPreset {
  value: number;
  label: string;
}

interface MorphSliderProps {
  value: number;
  presets: MorphPreset[];
  customLabel: string;
  presetsTooltip: string;
  min: number;
  max: number;
  step?: number;
  formatValue: (v: number) => string;
  onChange: (value: number) => void;
  onCommit?: (value: number) => void;
}

/**
 * Precision macOS-style stepped slider whose final stop ("Custom") seamlessly
 * morphs the rail into a continuous stepless range slider (min..max) with zero layout shift.
 */
export function MorphSlider({
  value,
  presets,
  customLabel,
  presetsTooltip,
  min,
  max,
  step = 1,
  formatValue,
  onChange,
  onCommit,
}: MorphSliderProps) {
  const theme = useTheme();
  const isDark = theme.palette.mode === "dark";
  const trackRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);

  const isPresetValue = presets.some((p) => p.value === value);
  const [continuous, setContinuous] = useState(!isPresetValue);
  const [previewVal, setPreviewVal] = useState(value);
  const [dragging, setDragging] = useState(false);

  const presetsKey = presets.map((p) => p.value).join(",");
  useEffect(() => {
    if (!draggingRef.current) {
      setPreviewVal(value);
      if (!presets.some((p) => p.value === value)) {
        setContinuous(true);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, presetsKey]);

  const stopCount = presets.length + 1;
  const customStopIndex = presets.length;

  const clampStep = (raw: number): number => {
    const clamped = Math.max(min, Math.min(max, raw));
    const snapped = Math.round((clamped - min) / step) * step + min;
    return Math.max(min, Math.min(max, snapped));
  };

  const ratioFromClientX = (clientX: number): number => {
    const el = trackRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  };

  const applyPointer = (clientX: number): number => {
    const ratio = ratioFromClientX(clientX);
    if (!continuous) {
      const idx = Math.round(ratio * (stopCount - 1));
      if (idx >= customStopIndex) {
        // Seamless morph to continuous mode anchored at max (right under pointer)
        setContinuous(true);
        const mapped = clampStep(max);
        setPreviewVal(mapped);
        onChange(mapped);
        return mapped;
      }
      const next = presets[idx].value;
      setPreviewVal(next);
      onChange(next);
      return next;
    }

    const mapped = clampStep(min + ratio * (max - min));
    setPreviewVal(mapped);
    onChange(mapped);
    return mapped;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    draggingRef.current = true;
    setDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
    applyPointer(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    applyPointer(e.clientX);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    setDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const finalVal = applyPointer(e.clientX);
    onCommit?.(finalVal);
  };

  const handleLabelClick = (idx: number) => {
    if (idx >= customStopIndex) {
      setContinuous(true);
      return;
    }
    const next = presets[idx].value;
    setPreviewVal(next);
    onChange(next);
    onCommit?.(next);
  };

  const handleReturnPresets = () => {
    if (!continuous) return;
    let nearest = presets[0].value;
    let bestDiff = Math.abs(previewVal - nearest);
    for (const p of presets) {
      const diff = Math.abs(previewVal - p.value);
      if (diff < bestDiff) {
        bestDiff = diff;
        nearest = p.value;
      }
    }
    setContinuous(false);
    setPreviewVal(nearest);
    onChange(nearest);
    onCommit?.(nearest);
  };

  const activePresetIdx = presets.findIndex((p) => p.value === previewVal);
  const thumbRatio = continuous
    ? Math.max(0, Math.min(1, (previewVal - min) / Math.max(1, max - min)))
    : activePresetIdx >= 0
      ? activePresetIdx / (stopCount - 1)
      : 1;

  const railBg = isDark ? "rgba(255,255,255,0.12)" : "rgba(0,0,0,0.09)";
  const notchColor = isDark ? "rgba(255,255,255,0.2)" : "rgba(0,0,0,0.16)";
  const pillBg =
    continuous || dragging
      ? isDark
        ? "rgba(10,132,255,0.16)"
        : "rgba(0,122,255,0.09)"
      : isDark
        ? "rgba(255,255,255,0.06)"
        : "rgba(0,0,0,0.04)";

  return (
    <Box
      sx={{
        display: "flex",
        alignItems: "center",
        gap: 1.5,
        width: 280,
        flexShrink: 0,
      }}
    >
      {/* Slider column — constant width across both modes */}
      <Box sx={{ flex: 1, minWidth: 0, pt: 0.25 }}>
        <Box
          ref={trackRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          sx={{
            position: "relative",
            height: 20,
            display: "flex",
            alignItems: "center",
            cursor: dragging ? "grabbing" : "pointer",
            touchAction: "none",
          }}
        >
          {/* Recessed rail */}
          <Box
            sx={{
              position: "relative",
              width: "100%",
              height: 4,
              borderRadius: 99,
              bgcolor: railBg,
              overflow: "hidden",
            }}
          >
            <Box
              sx={{
                position: "absolute",
                left: 0,
                top: 0,
                bottom: 0,
                width: `${thumbRatio * 100}%`,
                borderRadius: 99,
                bgcolor: "primary.main",
                transition: dragging ? "none" : "width 140ms cubic-bezier(0.22, 1, 0.36, 1)",
              }}
            />
          </Box>

          {/* Precision macOS vertical capsule thumb */}
          <Box
            sx={{
              position: "absolute",
              left: `${thumbRatio * 100}%`,
              top: "50%",
              width: 10,
              height: 16,
              borderRadius: "5px",
              transform: dragging
                ? "translate(-50%, -50%) scale(1.06)"
                : "translate(-50%, -50%)",
              bgcolor: "#FFFFFF",
              border: isDark
                ? "0.5px solid rgba(255,255,255,0.28)"
                : "0.5px solid rgba(0,0,0,0.16)",
              boxShadow: dragging
                ? "0 2px 6px rgba(0,0,0,0.28), 0 0.5px 1px rgba(0,0,0,0.14)"
                : "0 1px 4px rgba(0,0,0,0.2), 0 0.5px 1px rgba(0,0,0,0.12)",
              transition: dragging
                ? "transform 100ms ease, box-shadow 100ms ease"
                : "left 140ms cubic-bezier(0.22, 1, 0.36, 1), transform 100ms ease, box-shadow 100ms ease",
            }}
          />
        </Box>

        {/* Subtle tick marks + stop labels */}
        <Box sx={{ position: "relative", height: 15, mt: -0.1, userSelect: "none" }}>
          {continuous ? (
            <Box
              className="tabular"
              sx={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: 10,
                lineHeight: 1.2,
                color: "text.secondary",
                pt: 0.25,
              }}
            >
              <span>{min}</span>
              <span>{max}</span>
            </Box>
          ) : (
            Array.from({ length: stopCount }, (_, idx) => {
              const pos = (idx / (stopCount - 1)) * 100;
              const isLast = idx === customStopIndex;
              const text = isLast ? customLabel : presets[idx].label;
              const selected = !isLast && activePresetIdx === idx;
              return (
                <Box
                  key={idx}
                  onClick={() => handleLabelClick(idx)}
                  sx={{
                    position: "absolute",
                    left: `${pos}%`,
                    top: 0,
                    display: "flex",
                    flexDirection: "column",
                    alignItems:
                      idx === 0
                        ? "flex-start"
                        : isLast
                          ? "flex-end"
                          : "center",
                    transform:
                      idx === 0
                        ? "translateX(0%)"
                        : isLast
                          ? "translateX(-100%)"
                          : "translateX(-50%)",
                    cursor: "pointer",
                  }}
                >
                  <Box
                    sx={{
                      width: "1.5px",
                      height: 3.5,
                      mb: 0.3,
                      borderRadius: 99,
                      bgcolor: selected ? "primary.main" : notchColor,
                      mx: idx === 0 ? "4px" : isLast ? "4px" : 0,
                    }}
                  />
                  <Typography
                    component="span"
                    className="tabular"
                    sx={{
                      fontSize: 10,
                      lineHeight: 1,
                      fontWeight: selected ? 600 : 400,
                      color: selected ? "text.primary" : "text.secondary",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {text}
                  </Typography>
                </Box>
              );
            })
          )}
        </Box>
      </Box>

      {/* Fixed-width right readout pill (click in Continuous mode to snap back to presets) */}
      <Tooltip title={continuous ? presetsTooltip : ""}>
        <Box
          component={continuous ? "button" : "div"}
          type={continuous ? "button" : undefined}
          onClick={continuous ? handleReturnPresets : undefined}
          className="tabular"
          sx={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: 56,
            height: 24,
            flexShrink: 0,
            border: "none",
            borderRadius: "6px",
            bgcolor: pillBg,
            color: continuous || dragging ? "primary.main" : "text.primary",
            fontSize: 11.5,
            fontWeight: 600,
            cursor: continuous ? "pointer" : "default",
            transition: "background-color 140ms ease, color 140ms ease",
            "&:hover": continuous
              ? {
                  bgcolor: isDark
                    ? "rgba(10,132,255,0.24)"
                    : "rgba(0,122,255,0.14)",
                }
              : undefined,
          }}
        >
          {formatValue(previewVal)}
        </Box>
      </Tooltip>
    </Box>
  );
}

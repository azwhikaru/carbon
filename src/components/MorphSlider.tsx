import TuneRounded from "@mui/icons-material/TuneRounded";
import { Box, IconButton, Tooltip, Typography, useTheme } from "@mui/material";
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
 * Mouse-first stepped slider whose final stop ("Custom") seamlessly morphs
 * the entire track into a continuous stepless range slider (min..max).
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

  const stopCount = presets.length + 1; // presets + Custom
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

  const applyPointer = (
    clientX: number,
    modeOverride?: boolean
  ): { val: number; isCont: boolean } => {
    const ratio = ratioFromClientX(clientX);
    const useCont = modeOverride ?? continuous;

    if (!useCont) {
      const idx = Math.round(ratio * (stopCount - 1));
      if (idx >= customStopIndex) {
        // Dragging onto or clicking the last stop morphs seamlessly into continuous mode at max
        setContinuous(true);
        const mapped = clampStep(max);
        setPreviewVal(mapped);
        onChange(mapped);
        return { val: mapped, isCont: true };
      }
      const next = presets[idx].value;
      setPreviewVal(next);
      onChange(next);
      return { val: next, isCont: false };
    }

    const mapped = clampStep(min + ratio * (max - min));
    setPreviewVal(mapped);
    onChange(mapped);
    return { val: mapped, isCont: true };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    draggingRef.current = true;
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
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const { val } = applyPointer(e.clientX);
    onCommit?.(val);
  };

  const handleResetPresets = () => {
    // Snap cleanly to the nearest preset value and switch back to stepped mode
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

  const trackBg = isDark ? "rgba(255,255,255,0.12)" : "rgba(0,0,0,0.09)";
  const tickColor = isDark ? "rgba(255,255,255,0.28)" : "rgba(0,0,0,0.22)";

  return (
    <Box
      sx={{
        display: "flex",
        alignItems: "center",
        gap: 1.5,
        width: 248,
        flexShrink: 0,
      }}
    >
      <Box sx={{ flex: 1, minWidth: 0, py: 0.25 }}>
        {/* Interactive track */}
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
            cursor: "pointer",
            touchAction: "none",
          }}
        >
          {/* Base rail */}
          <Box
            sx={{
              position: "relative",
              width: "100%",
              height: 4,
              borderRadius: 99,
              bgcolor: trackBg,
            }}
          >
            {/* Filled rail */}
            <Box
              sx={{
                position: "absolute",
                left: 0,
                top: 0,
                bottom: 0,
                width: `${thumbRatio * 100}%`,
                borderRadius: 99,
                bgcolor: "primary.main",
                transition: draggingRef.current ? "none" : "width 120ms ease",
              }}
            />

            {/* Stepped mode ticks */}
            {!continuous &&
              Array.from({ length: stopCount }, (_, idx) => {
                const pos = (idx / (stopCount - 1)) * 100;
                const filled = idx <= (activePresetIdx >= 0 ? activePresetIdx : customStopIndex);
                return (
                  <Box
                    key={idx}
                    sx={{
                      position: "absolute",
                      top: "50%",
                      left: `${pos}%`,
                      width: 6,
                      height: 6,
                      borderRadius: "50%",
                      transform: "translate(-50%, -50%)",
                      bgcolor: filled ? "primary.main" : tickColor,
                      transition: "background-color 120ms ease",
                    }}
                  />
                );
              })}
          </Box>

          {/* Crisp desktop thumb */}
          <Box
            sx={{
              position: "absolute",
              left: `${thumbRatio * 100}%`,
              top: "50%",
              width: 14,
              height: 14,
              borderRadius: "50%",
              transform: "translate(-50%, -50%)",
              bgcolor: "#FFFFFF",
              border: "2px solid",
              borderColor: "primary.main",
              boxShadow: "0 1px 4px rgba(0,0,0,0.22)",
              transition: draggingRef.current
                ? "none"
                : "left 120ms ease, transform 100ms ease",
              "&:hover": {
                transform: "translate(-50%, -50%) scale(1.1)",
              },
            }}
          />
        </Box>

        {/* Bottom stop labels */}
        <Box
          sx={{
            position: "relative",
            height: 14,
            mt: -0.15,
            userSelect: "none",
          }}
        >
          {continuous ? (
            <Box
              className="tabular"
              sx={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: 10,
                color: "text.secondary",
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
                <Typography
                  key={idx}
                  component="span"
                  className="tabular"
                  sx={{
                    position: "absolute",
                    left: `${pos}%`,
                    transform:
                      idx === 0
                        ? "translateX(0%)"
                        : isLast
                          ? "translateX(-100%)"
                          : "translateX(-50%)",
                    fontSize: 10,
                    lineHeight: 1,
                    fontWeight: selected ? 600 : 400,
                    color: selected ? "text.primary" : "text.secondary",
                    whiteSpace: "nowrap",
                    pointerEvents: "none",
                  }}
                >
                  {text}
                </Typography>
              );
            })
          )}
        </Box>
      </Box>

      {/* Right-aligned live value & optional return-to-presets button */}
      {continuous && (
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            gap: 0.4,
            flexShrink: 0,
          }}
        >
          <Typography
            className="tabular"
            sx={{
              fontSize: 11.5,
              fontWeight: 600,
              color: "primary.main",
              minWidth: 38,
              textAlign: "right",
            }}
          >
            {formatValue(previewVal)}
          </Typography>
          <Tooltip title={presetsTooltip}>
            <IconButton
              aria-label={presetsTooltip}
              onClick={handleResetPresets}
              sx={{ width: 22, height: 22, color: "text.secondary" }}
            >
              <TuneRounded sx={{ fontSize: 13 }} />
            </IconButton>
          </Tooltip>
        </Box>
      )}
    </Box>
  );
}

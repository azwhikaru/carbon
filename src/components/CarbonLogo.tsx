import { useTheme } from "@mui/material";

const R = 5.64;
const R_OUT = 9.96;

const VERTS = Array.from({ length: 6 }, (_, i) => {
  const a = -Math.PI / 2 + (i * Math.PI) / 3;
  return [
    +(12 + Math.cos(a) * R).toFixed(3),
    +(12 + Math.sin(a) * R).toFixed(3),
  ] as [number, number];
});

const TIPS = Array.from({ length: 6 }, (_, i) => {
  const a = -Math.PI / 2 + (i * Math.PI) / 3;
  return [
    +(12 + Math.cos(a) * R_OUT).toFixed(3),
    +(12 + Math.sin(a) * R_OUT).toFixed(3),
  ] as [number, number];
});

const HEX_POINTS = VERTS.map(([x, y]) => `${x},${y}`).join(" ");

export function CarbonLogo({ size = 20 }: { size?: number }) {
  const theme = useTheme();
  const color = theme.palette.text.primary;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      style={{ flexShrink: 0, display: "block", color }}
    >
      <polygon
        points={HEX_POINTS}
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinejoin="round"
      />
      {VERTS.map(([vx, vy], i) => (
        <line
          key={`b-${i}`}
          x1={vx}
          y1={vy}
          x2={TIPS[i][0]}
          y2={TIPS[i][1]}
          stroke="currentColor"
          strokeWidth="1.1"
          strokeLinecap="round"
        />
      ))}
      {VERTS.map(([vx, vy], i) => (
        <circle key={`v-${i}`} cx={vx} cy={vy} r="1.45" fill="currentColor" />
      ))}
      {TIPS.map(([ox, oy], i) => (
        <circle key={`t-${i}`} cx={ox} cy={oy} r="1.05" fill="currentColor" />
      ))}
    </svg>
  );
}

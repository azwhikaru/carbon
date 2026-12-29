import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";

interface ConfettiBurstProps {
  onDone?: () => void;
}

const COLORS = [
  "#007AFF",
  "#22C55E",
  "#FF9F0A",
  "#FF453A",
  "#AF52DE",
  "#5AC8FA",
  "#FFD60A",
];

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  rot: number;
  vrot: number;
  color: string;
  wobble: number;
  wobbleSpeed: number;
  gravity: number;
  drag: number;
  delay: number;
}

export function ConfettiBurst({ onDone }: ConfettiBurstProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = window.innerWidth;
    const height = window.innerHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const makeCannon = (ox: number, oy: number, baseAngle: number, count: number): Particle[] =>
      Array.from({ length: count }, (_, i) => {
        const angle = baseAngle + (Math.random() - 0.5) * 0.85;
        const speed = 5.5 + Math.random() * 6.8;
        return {
          x: ox + (Math.random() - 0.5) * 20,
          y: oy,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          w: 5.5 + Math.random() * 5,
          h: 3 + Math.random() * 3,
          rot: Math.random() * Math.PI * 2,
          vrot: (Math.random() - 0.5) * 0.28,
          color: COLORS[i % COLORS.length],
          wobble: Math.random() * Math.PI * 2,
          wobbleSpeed: 0.08 + Math.random() * 0.09,
          gravity: 0.16 + Math.random() * 0.05,
          drag: 0.985,
          delay: Math.random() * 140,
        };
      });

    const shower: Particle[] = Array.from({ length: 44 }, (_, i) => ({
      x: Math.random() * width,
      y: -12 - Math.random() * height * 0.2,
      vx: (Math.random() - 0.5) * 2.4,
      vy: 1.6 + Math.random() * 2.6,
      w: 5 + Math.random() * 5,
      h: 3 + Math.random() * 2.8,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 0.22,
      color: COLORS[(i + 3) % COLORS.length],
      wobble: Math.random() * Math.PI * 2,
      wobbleSpeed: 0.07 + Math.random() * 0.08,
      gravity: 0.06 + Math.random() * 0.04,
      drag: 0.992,
      delay: Math.random() * 480,
    }));

    const particles: Particle[] = [
      ...makeCannon(width * 0.06, height * 0.94, -Math.PI * 0.36, 33),
      ...makeCannon(width * 0.94, height * 0.94, -Math.PI * 0.64, 33),
      ...shower,
    ];

    const start = performance.now();
    const duration = 2200;
    let raf = 0;

    const frame = (now: number) => {
      const elapsed = now - start;
      const progress = Math.min(1, elapsed / duration);
      ctx.clearRect(0, 0, width, height);

      const alpha = progress > 0.72 ? 1 - (progress - 0.72) / 0.28 : 1;
      ctx.globalAlpha = Math.max(0, alpha);

      for (const p of particles) {
        if (elapsed < p.delay) continue;
        p.vy += p.gravity;
        p.vx *= p.drag;
        p.x += p.vx + Math.sin(p.wobble) * 0.75;
        p.y += p.vy;
        p.rot += p.vrot;
        p.wobble += p.wobbleSpeed;

        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.scale(1, Math.cos(p.wobble));
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }

      if (progress < 1) {
        raf = requestAnimationFrame(frame);
      } else {
        ctx.clearRect(0, 0, width, height);
        onDone?.();
      }
    };

    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [onDone]);

  return createPortal(
    <canvas
      ref={canvasRef}
      style={{
        position: "fixed",
        inset: 0,
        width: "100vw",
        height: "100vh",
        pointerEvents: "none",
        zIndex: 9999,
      }}
    />,
    document.body
  );
}

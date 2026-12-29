import { useEffect, useRef } from "react";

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

    const originX = width * 0.5;
    const originY = height * 0.72;
    const particles: Particle[] = Array.from({ length: 56 }, (_, i) => {
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.45;
      const speed = 4.2 + Math.random() * 5.8;
      return {
        x: originX + (Math.random() - 0.5) * 40,
        y: originY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 1.5,
        w: 5 + Math.random() * 5,
        h: 3 + Math.random() * 3,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 0.25,
        color: COLORS[i % COLORS.length],
        wobble: Math.random() * Math.PI * 2,
        wobbleSpeed: 0.08 + Math.random() * 0.08,
      };
    });

    const start = performance.now();
    const duration = 1700;
    let raf = 0;

    const frame = (now: number) => {
      const elapsed = now - start;
      const progress = Math.min(1, elapsed / duration);
      ctx.clearRect(0, 0, width, height);

      const alpha = progress > 0.65 ? 1 - (progress - 0.65) / 0.35 : 1;
      ctx.globalAlpha = Math.max(0, alpha);

      for (const p of particles) {
        p.vy += 0.19;
        p.vx *= 0.985;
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

  return (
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
    />
  );
}

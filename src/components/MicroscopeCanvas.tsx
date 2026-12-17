import React, { useEffect, useRef } from 'react';
import { DiscoverySite } from '../game/types';

interface MicroscopeCanvasProps {
  pattern: DiscoverySite['microscopePattern'];
  size?: number;
}

export const MicroscopeCanvas: React.FC<MicroscopeCanvasProps> = ({ pattern, size = 240 }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const start = performance.now();

    const draw = (now: number) => {
      const t = (now - start) / 1000;
      const w = canvas.width;
      const h = canvas.height;
      const cx = w / 2;
      const cy = h / 2;
      const r = w * 0.46;

      ctx.clearRect(0, 0, w, h);

      // Circular optical lens mask
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.clip();

      // Illuminated slide background
      const bg = ctx.createRadialGradient(cx, cy, 8, cx, cy, r);
      if (pattern === 'living_microbe' || pattern === 'biofilm_colony' || pattern === 'ice_brine') {
        bg.addColorStop(0, '#0f2933');
        bg.addColorStop(1, '#07131a');
      } else {
        bg.addColorStop(0, '#2a1d19');
        bg.addColorStop(1, '#120c0a');
      }
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Subtle micron scale grid
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
      ctx.lineWidth = 1;
      for (let g = 24; g < w; g += 24) {
        ctx.beginPath();
        ctx.moveTo(g, 0);
        ctx.lineTo(g, h);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, g);
        ctx.lineTo(w, g);
        ctx.stroke();
      }

      if (pattern === 'basalt_crystal' || pattern === 'clay_phyllosilicate') {
        // Crystalline mineral grains or layered clay sheets
        for (let i = 0; i < 24; i++) {
          const px = ((Math.sin(i * 12.7) * 0.5 + 0.5) * 0.72 + 0.14) * w;
          const py = ((Math.cos(i * 19.3) * 0.5 + 0.5) * 0.72 + 0.14) * h;
          const rad = 8 + (i % 6) * 4;
          ctx.fillStyle =
            pattern === 'clay_phyllosilicate'
              ? i % 2 === 0
                ? 'rgba(210, 164, 124, 0.55)'
                : 'rgba(166, 124, 82, 0.5)'
              : i % 3 === 0
                ? 'rgba(148, 163, 184, 0.45)'
                : 'rgba(180, 83, 52, 0.48)';
          ctx.beginPath();
          for (let k = 0; k < 5; k++) {
            const a = (k / 5) * Math.PI * 2 + i;
            const vx = px + Math.cos(a) * rad;
            const vy = py + Math.sin(a) * rad * (pattern === 'clay_phyllosilicate' ? 0.55 : 0.9);
            if (k === 0) ctx.moveTo(vx, vy);
            else ctx.lineTo(vx, vy);
          }
          ctx.closePath();
          ctx.fill();
        }
      } else if (pattern === 'organic_kerogen' || pattern === 'micro_filament') {
        // Segmented wavy filaments & dark organic chains
        ctx.lineWidth = 2.4;
        for (let f = 0; f < 9; f++) {
          const baseY = 38 + f * 19;
          ctx.strokeStyle = f % 2 === 0 ? 'rgba(245, 158, 11, 0.78)' : 'rgba(217, 119, 6, 0.62)';
          ctx.beginPath();
          for (let x = 26; x < w - 26; x += 6) {
            const wave = Math.sin(x * 0.08 + f * 1.4) * 7 + Math.cos(x * 0.04 - f) * 4;
            if (x === 26) ctx.moveTo(x, baseY + wave);
            else ctx.lineTo(x, baseY + wave);
          }
          ctx.stroke();

          if (pattern === 'micro_filament') {
            for (let x = 34; x < w - 34; x += 14) {
              const wave = Math.sin(x * 0.08 + f * 1.4) * 7 + Math.cos(x * 0.04 - f) * 4;
              ctx.fillStyle = 'rgba(253, 224, 71, 0.8)';
              ctx.beginPath();
              ctx.arc(x, baseY + wave, 2.1, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
      } else if (pattern === 'ice_brine' || pattern === 'biofilm_colony') {
        // Brine droplets & clustered mineral-sheathed coccoid colonies
        for (let i = 0; i < 18; i++) {
          const px = cx + Math.cos(i * 1.9) * (18 + (i % 5) * 16);
          const py = cy + Math.sin(i * 2.3) * (18 + (i % 4) * 17);
          const rad = pattern === 'biofilm_colony' ? 6 + (i % 3) * 3 : 10 + (i % 4) * 5;
          ctx.fillStyle =
            pattern === 'biofilm_colony' ? 'rgba(45, 212, 191, 0.35)' : 'rgba(125, 211, 252, 0.25)';
          ctx.strokeStyle =
            pattern === 'biofilm_colony' ? 'rgba(94, 234, 212, 0.85)' : 'rgba(186, 230, 253, 0.7)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(px, py, rad, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      } else if (pattern === 'living_microbe') {
        // Actively motile, dividing Martian extremophiles!
        for (let m = 0; m < 11; m++) {
          const orbitR = 26 + (m % 4) * 18;
          const speed = 0.55 + (m % 3) * 0.24;
          const angle = t * speed + m * 1.3;
          const mx = cx + Math.cos(angle) * orbitR + Math.sin(t * 1.7 + m) * 8;
          const my = cy + Math.sin(angle * 0.85) * (orbitR * 0.78) + Math.cos(t * 1.4 + m) * 7;
          const heading = angle + Math.PI / 2;

          ctx.save();
          ctx.translate(mx, my);
          ctx.rotate(heading);

          // Wiggling flagellum
          ctx.strokeStyle = 'rgba(153, 246, 228, 0.7)';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(-7, 0);
          ctx.quadraticCurveTo(-13, Math.sin(t * 12 + m) * 5, -19, Math.cos(t * 10 + m) * 4);
          ctx.stroke();

          // Cell membrane & glowing nucleus
          ctx.fillStyle = 'rgba(20, 184, 166, 0.42)';
          ctx.strokeStyle = '#5eead4';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.ellipse(0, 0, 8, 4.2, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = '#ccfbf1';
          ctx.beginPath();
          ctx.arc(2.2, 0, 1.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      ctx.restore();

      // Optical eyepiece ring & 10-micron calibration bar
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(cx - 26, h - 22, 52, 2);
      ctx.font = '10px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('10 µm', cx, h - 9);

      if (pattern === 'living_microbe') {
        rafId = requestAnimationFrame(draw);
      }
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [pattern]);

  return (
    <canvas
      ref={canvasRef}
      width={size}
      height={size}
      className="mx-auto block rounded-full bg-slate-950"
      aria-label={`Microscopic slide showing ${pattern.replace(/_/g, ' ')}`}
    />
  );
};

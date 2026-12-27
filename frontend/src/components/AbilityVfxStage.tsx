"use client";

import { useEffect, useRef } from "react";

export type StageAbilityTrigger = {
  id: number;
  slot: "Q" | "E" | "X" | "3D";
  label: string;
  accent: string;
  agentName: string;
} | null;

interface AbilityVfxStageProps {
  trigger: StageAbilityTrigger;
  inspect3D: boolean;
  accent: string;
}

export default function AbilityVfxStage({ trigger, inspect3D, accent }: AbilityVfxStageProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    const startMs = performance.now();
    const activeSlot = trigger?.slot ?? null;
    const activeColor = trigger?.accent || accent || "#00D8FF";

    // Build deterministic particle burst tailored to Q / E / X / 3D
    const particles = Array.from({ length: activeSlot === "X" ? 72 : 42 }, (_, i) => {
      const ang = (i / (activeSlot === "X" ? 72 : 42)) * Math.PI * 2 + (i % 5) * 0.13;
      return {
        ang,
        speed: activeSlot === "X" ? 180 + (i % 9) * 42 : 120 + (i % 7) * 32,
        size: activeSlot === "X" ? 3 + (i % 4) * 1.8 : 2 + (i % 3) * 1.5,
        phase: i * 0.27,
        xOff: ((i * 37) % 100) / 100,
      };
    });

    const render = (now: number) => {
      const rect = canvas.getBoundingClientRect();
      if (canvas.width !== Math.floor(rect.width) || canvas.height !== Math.floor(rect.height)) {
        canvas.width = Math.max(1, Math.floor(rect.width));
        canvas.height = Math.max(1, Math.floor(rect.height));
      }
      const w = canvas.width;
      const h = canvas.height;
      const cx = w * 0.5;
      const cy = h * 0.52;
      const dt = (now - startMs) / 1000;

      ctx.clearRect(0, 0, w, h);

      // Mode 1: 360° Holographic 3D Wireframe Rings when 3D INSPECT is toggled ON
      if (inspect3D) {
        ctx.save();
        for (let r = 0; r < 3; r += 1) {
          const radX = Math.min(w, h) * (0.26 + r * 0.085);
          const radY = radX * (0.28 + Math.sin(dt * 1.1 + r) * 0.06);
          ctx.beginPath();
          ctx.ellipse(cx, cy + (r - 1) * 78, radX, radY, Math.sin(dt * 0.7 + r) * 0.18, 0, Math.PI * 2);
          ctx.strokeStyle = r === 1 ? "#00D8FF" : activeColor;
          ctx.globalAlpha = 0.42 - r * 0.08;
          ctx.lineWidth = r === 1 ? 2 : 1.2;
          ctx.setLineDash([12, 8]);
          ctx.lineDashOffset = -dt * (45 + r * 25);
          ctx.stroke();
        }
        // Vertical holographic scan beam
        const scanY = ((dt * 140) % (h * 0.78)) + h * 0.1;
        const grad = ctx.createLinearGradient(0, scanY - 18, 0, scanY + 18);
        grad.addColorStop(0, "rgba(0, 216, 255, 0)");
        grad.addColorStop(0.5, "rgba(0, 216, 255, 0.35)");
        grad.addColorStop(1, "rgba(0, 216, 255, 0)");
        ctx.fillStyle = grad;
        ctx.globalAlpha = 1;
        ctx.fillRect(cx - 170, scanY - 18, 340, 36);
        ctx.restore();
      }

      // Mode 2: Timed Ability Cinema Burst (Q / E / X) — 2.2s duration
      if (activeSlot && activeSlot !== "3D" && dt <= 2.3) {
        const prog = dt / 2.3;
        const fade = Math.max(0, 1 - Math.pow(prog, 1.5));

        ctx.save();
        if (activeSlot === "Q") {
          // Q (UPDRAFT / KINETIC SURGE): High-velocity vertical wind & energy pillars sweeping upward!
          for (const p of particles) {
            const px = cx + (p.xOff - 0.5) * 340;
            const py = h - ((dt * p.speed * 2.4 + p.phase * 110) % (h * 1.1));
            ctx.beginPath();
            ctx.moveTo(px, py);
            ctx.lineTo(px, py + 44 + p.size * 6);
            ctx.strokeStyle = activeColor;
            ctx.globalAlpha = fade * 0.85;
            ctx.lineWidth = p.size * 0.9;
            ctx.stroke();
          }
          // Expanding base shock-ring
          ctx.beginPath();
          ctx.ellipse(cx, cy + 125, 40 + prog * 260, 16 + prog * 70, 0, 0, Math.PI * 2);
          ctx.strokeStyle = "#FFFFFF";
          ctx.globalAlpha = fade * 0.8;
          ctx.lineWidth = 3;
          ctx.stroke();
        } else if (activeSlot === "E") {
          // E (TAILWIND / SIGNATURE SONAR): Horizontal speed-lines + dual expanding tactical radar rings!
          for (const p of particles) {
            const py = cy + (p.xOff - 0.5) * 320;
            const px = ((dt * p.speed * 3.8 + p.phase * 150) % (w + 180)) - 90;
            ctx.beginPath();
            ctx.moveTo(px, py);
            ctx.lineTo(px - 75 - p.size * 8, py);
            ctx.strokeStyle = activeColor;
            ctx.globalAlpha = fade * 0.88;
            ctx.lineWidth = p.size;
            ctx.stroke();
          }
          for (let ring = 0; ring < 2; ring += 1) {
            const rp = Math.max(0, prog - ring * 0.16);
            ctx.beginPath();
            ctx.arc(cx, cy, 24 + rp * 310, 0, Math.PI * 2);
            ctx.strokeStyle = ring === 0 ? activeColor : "#FFFFFF";
            ctx.globalAlpha = Math.max(0, (1 - rp) * 0.78);
            ctx.lineWidth = 3.5 - ring;
            ctx.stroke();
          }
        } else if (activeSlot === "X") {
          // X (ULTIMATE SHOWSTOPPER): Radial supernova flash + 5 orbiting glowing kunai/energy shards + diagonal slash!
          const radGrad = ctx.createRadialGradient(cx, cy, 12, cx, cy, 340);
          radGrad.addColorStop(0, `${activeColor}88`);
          radGrad.addColorStop(0.45, `${activeColor}28`);
          radGrad.addColorStop(1, "rgba(0,0,0,0)");
          ctx.fillStyle = radGrad;
          ctx.globalAlpha = fade;
          ctx.fillRect(0, 0, w, h);

          // Dramatic diagonal VALORANT Ultimate slash
          ctx.beginPath();
          ctx.moveTo(cx - 320, cy + 160);
          ctx.lineTo(cx + 320, cy - 160);
          ctx.strokeStyle = "#FFFFFF";
          ctx.globalAlpha = Math.max(0, 1 - dt * 2.2);
          ctx.lineWidth = 8;
          ctx.stroke();

          // 5 Orbiting Glowing Ultimate Energy Shards (Kunai / Orbs)
          for (let k = 0; k < 5; k += 1) {
            const kAng = dt * 4.8 + (k / 5) * Math.PI * 2;
            const kx = cx + Math.cos(kAng) * (125 + Math.sin(dt * 6) * 18);
            const ky = cy - 20 + Math.sin(kAng) * 58;
            ctx.save();
            ctx.translate(kx, ky);
            ctx.rotate(kAng + Math.PI / 2);
            ctx.beginPath();
            ctx.moveTo(0, -24);
            ctx.lineTo(8, 0);
            ctx.lineTo(0, 18);
            ctx.lineTo(-8, 0);
            ctx.closePath();
            ctx.fillStyle = "#FFFFFF";
            ctx.shadowColor = activeColor;
            ctx.shadowBlur = 18;
            ctx.globalAlpha = fade;
            ctx.fill();
            ctx.restore();
          }

          // Explosive radial spark burst
          for (const p of particles) {
            const dist = dt * p.speed * 1.45;
            const px = cx + Math.cos(p.ang) * dist;
            const py = cy + Math.sin(p.ang) * dist;
            ctx.beginPath();
            ctx.arc(px, py, p.size, 0, Math.PI * 2);
            ctx.fillStyle = p.phase % 2 > 1 ? "#FFFFFF" : activeColor;
            ctx.globalAlpha = fade * 0.9;
            ctx.fill();
          }
        }
        ctx.restore();
      }

      if (inspect3D || (activeSlot && activeSlot !== "3D" && dt <= 2.35)) {
        raf = window.requestAnimationFrame(render);
      }
    };

    raf = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(raf);
  }, [trigger, inspect3D, accent]);

  return (
    <canvas
      aria-hidden="true"
      className="champ-vfx-canvas"
      ref={canvasRef}
      style={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        pointerEvents: "none",
        zIndex: 12,
      }}
    />
  );
}
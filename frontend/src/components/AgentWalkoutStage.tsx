"use client";
/* eslint-disable @next/next/no-img-element */

import { useEffect, useRef, useState } from "react";
import type { AgentAsset } from "@/lib/api";
import { playSfx } from "@/lib/sfx";

interface AgentWalkoutStageProps {
  playerName: string;
  teamName: string;
  agent: AgentAsset | null;
  primaryAgentName: string;
  kdRatio?: number | null;
  openingKills?: number | null;
}

type ShowcaseAction = "entrance" | "idle" | "jump" | "showoff" | "spin";

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  life: number;
  maxLife: number;
  kind: "ember" | "wind" | "spark" | "ring";
}

function getAgentVfxTheme(agentName: string): {
  primary: string;
  secondary: string;
  roleStyle: "duelist" | "controller" | "initiator" | "sentinel";
  actionLabel: string;
} {
  const n = agentName.toLowerCase();
  if (/jett/.test(n)) return { primary: "#38BDF8", secondary: "#E0F2FE", roleStyle: "duelist", actionLabel: "UPDRAFT LEAP" };
  if (/neon/.test(n)) return { primary: "#00D8FF", secondary: "#FACC15", roleStyle: "duelist", actionLabel: "OVERDRIVE DASH" };
  if (/raze|phoenix/.test(n)) return { primary: "#F97316", secondary: "#FDE047", roleStyle: "duelist", actionLabel: "SATCHEL JUMP" };
  if (/yoru|iso|reyna|waylay/.test(n)) return { primary: "#818CF8", secondary: "#38BDF8", roleStyle: "duelist", actionLabel: "RIFT FLASH" };
  if (/omen|clove|astra/.test(n)) return { primary: "#A855F7", secondary: "#38BDF8", roleStyle: "controller", actionLabel: "SHADOW STEP" };
  if (/viper|harbor|brimstone/.test(n)) return { primary: "#10B981", secondary: "#6EE7B7", roleStyle: "controller", actionLabel: "TOXIC SURGE" };
  if (/sova|fade|breach|skye|gekko|kayo|kay\/o|tejo/.test(n)) return { primary: "#0EA5E9", secondary: "#FBBF24", roleStyle: "initiator", actionLabel: "SONAR DROP" };
  return { primary: "#F43F5E", secondary: "#38BDF8", roleStyle: "sentinel", actionLabel: "LOCK-IN POSE" };
}

export default function AgentWalkoutStage({
  playerName,
  teamName,
  agent,
  primaryAgentName,
  kdRatio,
  openingKills,
}: AgentWalkoutStageProps) {
  const [action, setAction] = useState<ShowcaseAction>("entrance");
  const [animKey, setAnimKey] = useState(0);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 });
  const fxCanvasRef = useRef<HTMLCanvasElement>(null);
  const burstRef = useRef(0);

  const agentLabel = agent?.name || primaryAgentName || "Agent";
  const theme = getAgentVfxTheme(agentLabel);

  // Return to living kinetic combat idle after entrance / jump / showoff finishes
  useEffect(() => {
    if (action === "idle" || action === "spin") return;
    const ms = action === "jump" ? 1150 : action === "showoff" ? 1250 : 1050;
    const timer = window.setTimeout(() => setAction("idle"), ms);
    return () => window.clearTimeout(timer);
  }, [action, animKey]);

  // 60fps Role-Specific Character Stage VFX (Wind ribbons, Neon lightning arcs, Void embers & Landing shockwaves)
  useEffect(() => {
    const canvas = fxCanvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    let raf = 0;
    let w = 0;
    let h = 0;
    let dpr = 1;
    const particles: Particle[] = [];

    const spawnBurst = (count: number) => {
      const footY = h * 0.84;
      for (let i = 0; i < count; i += 1) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 1.1 + Math.random() * 3.8;
        particles.push({
          x: w * 0.5 + (Math.random() - 0.5) * 44,
          y: footY + (Math.random() - 0.5) * 14,
          vx: Math.cos(ang) * spd,
          vy: -Math.abs(Math.sin(ang) * spd * 1.45) - 0.9,
          size: 2 + Math.random() * 3.5,
          alpha: 0.95,
          life: 0,
          maxLife: 0.7 + Math.random() * 0.65,
          kind: theme.roleStyle === "duelist" ? "wind" : "spark",
        });
      }
      particles.push({
        x: w * 0.5,
        y: footY,
        vx: 0,
        vy: 0,
        size: 16,
        alpha: 0.95,
        life: 0,
        maxLife: 0.72,
        kind: "ring",
      });
    };

    const resize = () => {
      w = Math.max(1, canvas.clientWidth);
      h = Math.max(1, canvas.clientHeight);
      dpr = Math.max(1, window.devicePixelRatio || 1);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const obs = new ResizeObserver(resize);
    obs.observe(canvas);
    resize();
    spawnBurst(26);

    let lastBurstSeen = burstRef.current;
    let prev = performance.now();

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - prev) / 1000);
      prev = now;

      if (burstRef.current !== lastBurstSeen) {
        lastBurstSeen = burstRef.current;
        spawnBurst(30);
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      // Ambient rising radiant embers around the Agent silhouette
      if (particles.length < 48 && Math.random() < 0.42) {
        particles.push({
          x: w * (0.2 + Math.random() * 0.6),
          y: h * (0.78 + Math.random() * 0.14),
          vx: (Math.random() - 0.5) * 0.6,
          vy: -(0.7 + Math.random() * 1.6),
          size: 1.5 + Math.random() * 2.4,
          alpha: 0.75,
          life: 0,
          maxLife: 1.5 + Math.random() * 1.4,
          kind: "ember",
        });
      }

      // Subtle animated vertical energy ribbons behind Duelists / Controllers
      const t = now * 0.0018;
      ctx.save();
      ctx.strokeStyle = theme.primary;
      ctx.globalAlpha = 0.22;
      ctx.lineWidth = 1.6;
      for (let r = 0; r < 2; r += 1) {
        ctx.beginPath();
        const cx = w * 0.5;
        for (let y = h * 0.16; y <= h * 0.84; y += 16) {
          const p = (y - h * 0.16) / (h * 0.68);
          const x = cx + Math.sin(p * 6 + t * 2.2 + r * Math.PI) * (54 + p * 34);
          if (y === h * 0.16) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.restore();

      for (let i = particles.length - 1; i >= 0; i -= 1) {
        const pt = particles[i];
        pt.life += dt;
        if (pt.life >= pt.maxLife) {
          particles.splice(i, 1);
          continue;
        }
        const prog = pt.life / pt.maxLife;
        const fade = 1 - prog;

        ctx.save();
        if (pt.kind === "ring") {
          const rx = 24 + prog * (w * 0.4);
          const ry = rx * 0.24;
          ctx.strokeStyle = theme.primary;
          ctx.globalAlpha = fade * 0.88;
          ctx.lineWidth = 2.6 * fade;
          ctx.beginPath();
          ctx.ellipse(pt.x, pt.y, rx, ry, 0, 0, Math.PI * 2);
          ctx.stroke();
        } else if (pt.kind === "wind") {
          pt.x += pt.vx;
          pt.y += pt.vy;
          ctx.strokeStyle = theme.secondary;
          ctx.globalAlpha = fade * 0.82;
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(pt.x, pt.y);
          ctx.lineTo(pt.x - pt.vx * 4.5, pt.y - pt.vy * 4.5);
          ctx.stroke();
        } else {
          pt.x += pt.vx;
          pt.y += pt.vy;
          ctx.fillStyle = pt.kind === "spark" ? theme.secondary : theme.primary;
          ctx.globalAlpha = fade * pt.alpha;
          ctx.shadowColor = theme.primary;
          ctx.shadowBlur = 10;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      raf = window.requestAnimationFrame(frame);
    };

    raf = window.requestAnimationFrame(frame);
    return () => {
      obs.disconnect();
      window.cancelAnimationFrame(raf);
    };
  }, [theme.primary, theme.secondary, theme.roleStyle]);

  function triggerAction(next: ShowcaseAction) {
    if (next === "spin" && action === "spin") {
      setAction("idle");
      playSfx("tick");
      return;
    }
    burstRef.current += 1;
    setAction(next);
    setAnimKey((k) => k + 1);
    playSfx(next === "jump" ? "sonar" : next === "showoff" ? "ai" : "radar");
  }

  const portraitUrl = agent?.full_portrait || agent?.bust_portrait || agent?.display_icon || "";

  return (
    <aside
      aria-label={`${playerName} Full-Body Agent Walkout Stage`}
      className="walkout-stage-panel"
      onMouseLeave={() => setTilt({ rx: 0, ry: 0 })}
      onMouseMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        const nx = (e.clientX - r.left) / Math.max(1, r.width) - 0.5;
        const ny = (e.clientY - r.top) / Math.max(1, r.height) - 0.5;
        setTilt({ rx: -ny * 8, ry: nx * 12 });
      }}
      style={
        {
          "--agent-glow": theme.primary,
          "--agent-accent": theme.secondary,
        } as React.CSSProperties
      }
    >
      {/* Top Broadcast Agent Header */}
      <div className="walkout-stage-header">
        <div>
          <div className="eyebrow" style={{ color: theme.primary }}>
            AGENT LOCK-IN // {agent?.role?.toUpperCase() || theme.roleStyle.toUpperCase()}
          </div>
          <h3 className="walkout-agent-title">{agentLabel.toUpperCase()}</h3>
        </div>
        <span className="walkout-kd-pill">
          {(typeof kdRatio === "number" && Number.isFinite(kdRatio) ? kdRatio : 0).toFixed(2)} K/D &middot; {typeof openingKills === "number" ? openingKills : 0} FK
        </span>
      </div>

      {/* Backlit Volumetric Vertical Spotlight & Giant Watermark */}
      <div aria-hidden="true" className="walkout-bg-watermark">
        {agentLabel.toUpperCase()}
      </div>
      <div aria-hidden="true" className="walkout-spotlight" />

      {/* 60fps Particle & Shockwave Canvas */}
      <canvas aria-hidden="true" className="walkout-fx-canvas" ref={fxCanvasRef} />

      {/* Full-Body Head-to-Toe Character Stage (100% Boots Visible!) */}
      <div
        className="walkout-rig-perspective"
        style={{
          transform: `perspective(1000px) rotateX(${tilt.rx.toFixed(1)}deg) rotateY(${tilt.ry.toFixed(1)}deg)`,
        }}
      >
        <div className={`walkout-figure-rig anim-${action}`} key={`${playerName}-${action}-${animKey}`}>
          {portraitUrl ? (
            <img
              alt={`${playerName} playing ${agentLabel}`}
              className="walkout-fullbody-img"
              src={portraitUrl}
            />
          ) : (
            <div className="walkout-placeholder">{agentLabel.slice(0, 3).toUpperCase()}</div>
          )}
        </div>

        {/* Dynamic Cast Boot Shadow on Holographic Stage Floor */}
        <div className={`walkout-boot-shadow anim-${action}`} />

        {/* Illuminated 3D Perspective Holographic Pedestal Disc */}
        <div className="walkout-pedestal">
          <div className="walkout-pedestal-ring outer" />
          <div className="walkout-pedestal-ring inner" />
          <div className="walkout-pedestal-core" />
        </div>
      </div>

      {/* Interactive Game-Style Character Action Deck */}
      <div className="walkout-action-deck">
        <div className="walkout-player-tag">
          <strong>{playerName.toUpperCase()}</strong>
          <span>{teamName.toUpperCase()} &middot; LIVE SHOWCASE</span>
        </div>
        <div className="walkout-action-buttons">
          <button
            className={`walkout-act-btn${action === "jump" ? " active" : ""}`}
            onClick={() => triggerAction("jump")}
            title="Trigger signature jump / updraft entrance physics"
            type="button"
          >
            &#9889; {theme.actionLabel}
          </button>
          <button
            className={`walkout-act-btn${action === "showoff" ? " active" : ""}`}
            onClick={() => triggerAction("showoff")}
            title="Trigger Agent combat show-off flex"
            type="button"
          >
            &#10022; SHOWOFF
          </button>
          <button
            className={`walkout-act-btn${action === "spin" ? " active" : ""}`}
            onClick={() => triggerAction("spin")}
            title="Toggle 3D holographic pedestal turntable"
            type="button"
          >
            &#8635; 3D SPIN
          </button>
        </div>
      </div>
    </aside>
  );
}
"use client";

import { useEffect, useState } from "react";
import { playSfx } from "@/lib/sfx";

interface AegisBootIntroProps {
  forceOpenToken?: number;
  killVectorCount?: number | null;
  abilityCastCount?: number | null;
}

export default function AegisBootIntro({
  forceOpenToken = 0,
  killVectorCount = null,
  abilityCastCount = null,
}: AegisBootIntroProps) {
  const [phase, setPhase] = useState<"active" | "wipe" | "done">("done");

  useEffect(() => {
    try {
      if (window.sessionStorage.getItem("aegis9_boot_seen")) return;
    } catch {
      // ignore storage errors
    }
    const raf = window.requestAnimationFrame(() => setPhase("active"));
    return () => window.cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    if (forceOpenToken > 0) {
      const raf = window.requestAnimationFrame(() => setPhase("active"));
      return () => window.cancelAnimationFrame(raf);
    }
  }, [forceOpenToken]);

  useEffect(() => {
    if (phase !== "active") return;
    try {
      window.sessionStorage.setItem("aegis9_boot_seen", "1");
    } catch {
      // ignore storage errors
    }
    const t1 = window.setTimeout(() => setPhase("wipe"), 1650);
    const t2 = window.setTimeout(() => setPhase("done"), 2250);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === " " || e.key === "Enter") {
        setPhase("done");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.removeEventListener("keydown", onKey);
    };
  }, [phase]);

  if (phase === "done") return null;

  return (
    <div
      aria-label="AEGIS-9 Tactical OS Boot Sequence"
      className={`aegis-boot-overlay phase-${phase}`}
      onClick={() => {
        playSfx("radar");
        setPhase("done");
      }}
      role="button"
      tabIndex={0}
    >
      <div className="aegis-boot-grid" />
      <div className="aegis-boot-scanline" />

      <div className="aegis-boot-core">
        <svg className="aegis-boot-emblem" viewBox="0 0 120 120">
          <polygon
            className="boot-hex-outer"
            fill="none"
            points="60,6 108,33 108,87 60,114 12,87 12,33"
            stroke="#00D8FF"
            strokeWidth="2.5"
          />
          <polygon
            className="boot-hex-inner"
            fill="rgba(0,216,255,0.08)"
            points="60,20 94,40 94,80 60,100 26,80 26,40"
            stroke="#FF4655"
            strokeWidth="1.8"
          />
          <path
            className="boot-chevron"
            d="M42 74 L60 36 L78 74 M48 64 L72 64"
            fill="none"
            stroke="#F8FAFC"
            strokeLinecap="square"
            strokeWidth="4.2"
          />
        </svg>

        <div className="aegis-boot-brand">AEGIS-9</div>
        <div className="aegis-boot-sub">CLOUD9 VCT TACTICAL OPERATING SYSTEM // PBR 3D ENGINE</div>

        <div className="aegis-boot-bar">
          <div className="aegis-boot-fill" />
        </div>

        <div className="aegis-boot-telemetry">
          <span>GRID VCT AMERICAS VERIFIED</span>
          <span>&middot;</span>
          <span>{killVectorCount?.toLocaleString("en-US") ?? "—"} KILL VECTORS</span>
          <span>&middot;</span>
          <span>{abilityCastCount?.toLocaleString("en-US") ?? "—"} ABILITY CASTS</span>
          <span>&middot;</span>
          <span style={{ color: "#34D399" }}>0.0% HALLUCINATION</span>
        </div>

        <div className="aegis-boot-skip">CLICK ANYWHERE OR PRESS [ESC] TO ENTER WAR ROOM</div>
      </div>
    </div>
  );
}
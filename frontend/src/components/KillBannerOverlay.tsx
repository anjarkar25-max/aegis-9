"use client";

import { useEffect, useMemo, useRef } from "react";
import type { RoundReplay } from "@/lib/api";
import { playKillChime } from "@/lib/sfx";

interface KillBannerOverlayProps {
  replay: RoundReplay | null;
  playhead: number;
}

interface ActiveKillBanner {
  id: string;
  killer: string;
  victim: string;
  weapon: string;
  streak: number;
  isFirstBlood: boolean;
  isSniper: boolean;
  tierColor: string;
  tierGlow: string;
  tierLabel: string;
}

function getStreakTier(streak: number): { color: string; glow: string; label: string } {
  if (streak >= 5) return { color: "#FBBF24", glow: "rgba(251, 191, 36, 0.78)", label: "5K ACE" };
  if (streak === 4) return { color: "#FF4655", glow: "rgba(255, 70, 85, 0.74)", label: "QUAD KILL" };
  if (streak === 3) return { color: "#C084FC", glow: "rgba(192, 132, 252, 0.7)", label: "TRIPLE KILL" };
  if (streak === 2) return { color: "#38BDF8", glow: "rgba(56, 189, 248, 0.68)", label: "DOUBLE KILL" };
  return { color: "#00D8FF", glow: "rgba(0, 216, 255, 0.65)", label: "ELIMINATION" };
}

export default function KillBannerOverlay({ replay, playhead }: KillBannerOverlayProps) {
  const lastSoundIdRef = useRef<string>("");

  const activeBanner: ActiveKillBanner | null = useMemo(() => {
    if (!replay || !replay.timeline || replay.timeline.length === 0) return null;

    const rawKills = replay.timeline.filter((e) => e.type === "kill");
    if (rawKills.length === 0) return null;

    // Normalize kill timestamps smoothly against replay duration & playhead
    const orderedKills = rawKills.map((k, idx) => {
      const rec = k as unknown as Record<string, unknown>;
      const rawSec =
        typeof k.clock_seconds === "number"
          ? k.clock_seconds
          : typeof rec.t === "number"
            ? rec.t
            : typeof rec.elapsed_seconds === "number"
              ? rec.elapsed_seconds
              : idx * 4.5 + 3.0;
      return { ev: k, t: rawSec };
    });

    // If timestamps are sorted descending (Valorant 100s countdown clock), invert to elapsed playhead
    const isCountdown =
      orderedKills.length >= 2 && orderedKills[0].t > orderedKills[orderedKills.length - 1].t + 1.5;
    const maxClock = Math.max(100, ...orderedKills.map((x) => x.t));
    const normalized = orderedKills
      .map((x) => ({ ev: x.ev, t: isCountdown ? Math.max(0, maxClock - x.t) : x.t }))
      .sort((a, b) => a.t - b.t);

    let latestIdx = -1;
    for (let i = 0; i < normalized.length; i += 1) {
      const dt = playhead - normalized[i].t;
      if (dt >= -0.15 && dt <= 2.9) {
        latestIdx = i;
      }
    }
    if (latestIdx < 0) return null;

    const ev = normalized[latestIdx].ev;
    if (ev.type !== "kill") return null;

    const killerKey = (ev.killer || "PLAYER").toLowerCase();
    let streak = 0;
    for (let i = 0; i <= latestIdx; i += 1) {
      const k = normalized[i].ev;
      if (k.type === "kill" && (k.killer || "").toLowerCase() === killerKey) {
        streak += 1;
      }
    }

    const weapon = (ev.weapon_name || "RIFLE").toUpperCase();
    const isSniper = Boolean(ev.is_sniper || /operator|marshal|outlaw/i.test(weapon));
    const tier = getStreakTier(streak);

    return {
      id: `${replay.series_id}-${replay.round_number}-${latestIdx}-${normalized[latestIdx].t.toFixed(1)}`,
      killer: (ev.killer || "AGENT").toUpperCase(),
      victim: (ev.victim || "TARGET").toUpperCase(),
      weapon,
      streak,
      isFirstBlood: latestIdx === 0,
      isSniper,
      tierColor: tier.color,
      tierGlow: tier.glow,
      tierLabel: tier.label,
    };
  }, [replay, playhead]);

  useEffect(() => {
    if (!activeBanner) return;
    if (lastSoundIdRef.current !== activeBanner.id) {
      lastSoundIdRef.current = activeBanner.id;
      playKillChime(activeBanner.streak);
    }
  }, [activeBanner]);

  if (!activeBanner) return null;

  return (
    <div
      aria-live="polite"
      className={`val-kill-banner streak-${Math.min(5, activeBanner.streak)}`}
      key={activeBanner.id}
      style={
        {
          "--kb-color": activeBanner.tierColor,
          "--kb-glow": activeBanner.tierGlow,
        } as React.CSSProperties
      }
    >
      <div className="val-kb-emblem-wrap">
        <div className="val-kb-shockwave" />
        <svg className="val-kb-svg" viewBox="0 0 180 96">
          <polygon
            fill="rgba(7, 13, 25, 0.92)"
            points="90,10 156,48 90,86 24,48"
            stroke={activeBanner.tierColor}
            strokeWidth="2.2"
          />
          <polygon
            fill={`${activeBanner.tierColor}2a`}
            points="90,19 138,48 90,77 42,48"
            stroke={activeBanner.tierColor}
            strokeWidth="1.6"
          />
          <path
            d="M12 48 L36 36 L30 48 L36 60 Z M168 48 L144 36 L150 48 L144 60 Z"
            fill={activeBanner.tierColor}
          />
          {Array.from({ length: Math.min(5, activeBanner.streak) }, (_, i) => {
            const count = Math.min(5, activeBanner.streak);
            const x = 90 + (i - (count - 1) / 2) * 14;
            return (
              <polygon
                fill="#FFFFFF"
                key={i}
                points={`${x},39 ${x + 4.5},48 ${x},57 ${x - 4.5},48`}
              />
            );
          })}
        </svg>
      </div>

      <div className="val-kb-strip">
        <span className="val-kb-tier">{activeBanner.tierLabel}</span>
        <strong className="val-kb-killer">{activeBanner.killer}</strong>
        <span className={`val-kb-weapon${activeBanner.isSniper ? " sniper" : ""}`}>
          [{activeBanner.weapon}]
        </span>
        <span className="val-kb-arrow">&#9656;</span>
        <span className="val-kb-victim">{activeBanner.victim}</span>
        {activeBanner.isFirstBlood && <span className="val-kb-fb">FIRST BLOOD</span>}
      </div>
    </div>
  );
}
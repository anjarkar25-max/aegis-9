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
  callout: string | null;
  opacity: number;
}

function getStreakTier(streak: number): { color: string; glow: string; label: string } {
  if (streak >= 5) return { color: "#FBBF24", glow: "rgba(251, 191, 36, 0.85)", label: "5K ACE" };
  if (streak === 4) return { color: "#FF4655", glow: "rgba(255, 70, 85, 0.8)", label: "QUAD KILL" };
  if (streak === 3) return { color: "#C084FC", glow: "rgba(192, 132, 252, 0.78)", label: "TRIPLE KILL" };
  if (streak === 2) return { color: "#38BDF8", glow: "rgba(56, 189, 248, 0.75)", label: "DOUBLE KILL" };
  return { color: "#00D8FF", glow: "rgba(0, 216, 255, 0.72)", label: "ELIMINATION" };
}

export default function KillBannerOverlay({ replay, playhead }: KillBannerOverlayProps) {
  const lastSoundIdRef = useRef<string>("");

  const activeBanner: ActiveKillBanner | null = useMemo(() => {
    if (!replay || !replay.timeline || replay.timeline.length === 0) return null;

    const kills = replay.timeline
      .filter((e) => e.type === "kill" && typeof e.clock_seconds === "number" && Number.isFinite(e.clock_seconds))
      .map((ev) => ({ ev, t: ev.clock_seconds as number }))
      .sort((a, b) => a.t - b.t);

    if (kills.length === 0) return null;

    // Keep the callout bound to the recorded event for a short replay-clock window.
    let latestIdx = -1;
    for (let i = 0; i < kills.length; i += 1) {
      const dt = playhead - kills[i].t;
      if (dt >= 0 && dt <= 2.2) {
        latestIdx = i;
      }
    }
    if (latestIdx < 0) return null;

    const ev = kills[latestIdx].ev;
    if (ev.type !== "kill") return null;

    const killerKey = (ev.killer || "PLAYER").toLowerCase();
    let streak = 0;
    for (let i = 0; i <= latestIdx; i += 1) {
      const k = kills[i].ev;
      if (k.type === "kill" && (k.killer || "").toLowerCase() === killerKey) {
        streak += 1;
      }
    }

    const weapon = (ev.weapon_name || "WEAPON UNRECORDED").toUpperCase();
    const isSniper = Boolean(ev.is_sniper || /operator|marshal|outlaw/i.test(weapon));
    const tier = getStreakTier(streak);

    return {
      id: `${replay.series_id}-${replay.round_number}-${latestIdx}-${kills[latestIdx].t.toFixed(1)}`,
      killer: (ev.killer || "AGENT").toUpperCase(),
      victim: (ev.victim || "TARGET").toUpperCase(),
      weapon,
      streak,
      isFirstBlood: Boolean(ev.is_opening_duel || ev.kill_index === 1),
      isSniper,
      tierColor: tier.color,
      tierGlow: tier.glow,
      tierLabel: tier.label,
      callout: ev.callout?.trim() || null,
      opacity: Math.min(1, Math.max(0, (2.2 - (playhead - kills[latestIdx].t)) / 0.38)),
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
          "--kb-opacity": activeBanner.opacity,
        } as React.CSSProperties
      }
    >
      <div className="val-kb-emblem-wrap">
        <div className="val-kb-shockwave" />
        <svg className="val-kb-svg" viewBox="0 0 180 96">
          <polygon
            fill="rgba(7, 13, 25, 0.94)"
            points="90,10 156,48 90,86 24,48"
            stroke={activeBanner.tierColor}
            strokeWidth="2.4"
          />
          <polygon
            fill={`${activeBanner.tierColor}30`}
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
        {activeBanner.callout && <span className="val-kb-callout">{activeBanner.callout.toUpperCase()}</span>}
      </div>
    </div>
  );
}
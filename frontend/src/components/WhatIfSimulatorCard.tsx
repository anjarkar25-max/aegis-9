"use client";

import { useEffect, useState } from "react";
import { playSfx } from "@/lib/sfx";

interface WhatIfSimulatorCardProps {
  mapName?: string;
  teamName?: string;
  baseWinPct?: number;
  onLaunchPlaybook?: () => void;
}

interface LeverDef {
  id: string;
  label: string;
  delta: number;
  proof: string;
}

const LEVERS: LeverDef[] = [
  {
    id: "first_blood",
    label: "WIN OPENING DUEL (5v4)",
    delta: 27.7,
    proof: "Verified GRID VCT Americas opening-kill conversion swing (+27.7%)",
  },
  {
    id: "smoke_op",
    label: "NEUTRALIZE ENEMY OPERATOR",
    delta: 14.2,
    proof: "Blocks primary sniper sightlines before 00:18 (+14.2%)",
  },
  {
    id: "full_buy",
    label: "FULL-BUY DISCIPLINE",
    delta: 11.4,
    proof: "Avoids sub-3,900 credit force-buy conversion drop (+11.4%)",
  },
  {
    id: "save_util",
    label: "PRESERVE POST-PLANT UTIL",
    delta: 8.6,
    proof: "Retains 1 smoke + 1 flash for retake denial (+8.6%)",
  },
];

export default function WhatIfSimulatorCard({
  mapName = "ASCENT",
  teamName = "Cloud9",
  baseWinPct = 42.0,
  onLaunchPlaybook,
}: WhatIfSimulatorCardProps) {
  const [expanded, setExpanded] = useState(false);
  const [syncedContext, setSyncedContext] = useState<{
    baseMapName: string;
    baseTeamName: string;
    mapName: string;
    teamName: string;
  } | null>(null);
  const [active, setActive] = useState<Record<string, boolean>>({
    first_blood: true,
    smoke_op: false,
    full_buy: false,
    save_util: false,
  });

  const currentContext =
    syncedContext?.baseMapName === mapName && syncedContext.baseTeamName === teamName
      ? syncedContext
      : null;
  const liveMap = currentContext?.mapName ?? mapName;
  const liveTeam = currentContext?.teamName ?? teamName;

  useEffect(() => {
    const onSync = (ev: Event) => {
      const d = (ev as CustomEvent<{ mapName?: string; teamName?: string }>).detail;
      if (!d?.mapName && !d?.teamName) return;
      setSyncedContext((previous) => {
        const sameBase = previous?.baseMapName === mapName && previous.baseTeamName === teamName;
        return {
          baseMapName: mapName,
          baseTeamName: teamName,
          mapName: d.mapName || (sameBase ? previous.mapName : mapName),
          teamName: d.teamName || (sameBase ? previous.teamName : teamName),
        };
      });
    };
    window.addEventListener("aegis-context-sync", onSync);
    return () => window.removeEventListener("aegis-context-sync", onSync);
  }, [mapName, teamName]);

  const deltaSum = LEVERS.reduce((acc, lv) => acc + (active[lv.id] ? lv.delta : 0), 0);
  const projected = Math.max(8, Math.min(94, Number((baseWinPct + deltaSum).toFixed(1))));

  const radius = 32;
  const circ = 2 * Math.PI * radius;
  const offset = circ * (1 - projected / 100);
  const ringColor = projected >= 70 ? "#10B981" : projected >= 52 ? "#00D8FF" : "#FF4655";

  const activeLevers = LEVERS.filter((l) => active[l.id]);
  const callout =
    activeLevers.length === 0
      ? `Baseline ${liveTeam} dry-peek posture on ${liveMap.toUpperCase()} (${projected.toFixed(0)}%).`
      : `Modeled ${activeLevers.length} lever${activeLevers.length > 1 ? "s" : ""}: +${deltaSum.toFixed(1)}% projected win swing on ${liveMap.toUpperCase()}.`;

  return (
    <section
      aria-label="AEGIS-9 What-If Counterfactual Win Simulator"
      className={`whatif-card${expanded ? " expanded" : " collapsed"}`}
    >
      <button
        aria-expanded={expanded}
        className="whatif-toggle-head"
        onClick={() => {
          playSfx("tick");
          setExpanded((v) => !v);
        }}
        type="button"
      >
        <div className="whatif-toggle-left">
          <span className="whatif-mini-dot" style={{ background: ringColor }} />
          <strong>WHAT-IF SIMULATOR</strong>
        </div>
        <div className="whatif-toggle-right">
          <span className="whatif-delta" style={{ color: ringColor, borderColor: ringColor }}>
            {Math.round(projected)}% ({deltaSum > 0 ? `+${deltaSum.toFixed(1)}%` : "BASE"})
          </span>
          <span className="whatif-chevron">{expanded ? "\u25b4" : "\u25be"}</span>
        </div>
      </button>

      {expanded && (
        <div className="whatif-body">
          <div className="whatif-gauge-row">
            <div className="whatif-ring-wrap">
              <svg className="whatif-svg" viewBox="0 0 80 80">
                <circle cx="40" cy="40" fill="none" r={radius} stroke="rgba(148,163,184,0.18)" strokeWidth="6" />
                <circle
                  cx="40"
                  cy="40"
                  fill="none"
                  r={radius}
                  stroke={ringColor}
                  strokeDasharray={circ}
                  strokeDashoffset={offset}
                  strokeLinecap="butt"
                  strokeWidth="6"
                  style={{ transition: "stroke-dashoffset 320ms ease, stroke 240ms ease" }}
                  transform="rotate(-90 40 40)"
                />
              </svg>
              <div className="whatif-ring-val" style={{ color: ringColor }}>
                {Math.round(projected)}%
              </div>
            </div>
            <p className="whatif-callout">{callout}</p>
          </div>

          <div className="whatif-levers">
            {LEVERS.map((lv) => {
              const on = Boolean(active[lv.id]);
              return (
                <button
                  aria-pressed={on}
                  className={`whatif-lever-btn${on ? " active" : ""}`}
                  key={lv.id}
                  onClick={() => {
                    playSfx(on ? "tick" : "radar");
                    setActive((prev) => ({ ...prev, [lv.id]: !prev[lv.id] }));
                  }}
                  title={lv.proof}
                  type="button"
                >
                  <span className="whatif-dot" />
                  <span className="whatif-lbl">{lv.label}</span>
                  <strong>+{lv.delta.toFixed(1)}%</strong>
                </button>
              );
            })}
          </div>

          {onLaunchPlaybook && (
            <button
              className="whatif-cta"
              onClick={() => {
                playSfx("ai");
                onLaunchPlaybook();
              }}
              type="button"
            >
              &#9889; TEST COUNTER-STRAT IN 3D PLAYBOOK
            </button>
          )}
        </div>
      )}
    </section>
  );
}
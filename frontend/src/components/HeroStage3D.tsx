"use client";
/* eslint-disable @next/next/no-img-element */

import { useMemo, useState } from "react";
import { resolveAgentStageKit, type AgentKitAbility } from "@/lib/agentKits";

export interface HeroStage3DProps {
  agentName: string;
  playerName: string;
  teamName: string;
  kdRatio: number;
  openingKills: number;
  roundsPlayed: number;
  primaryWeapon: string;
  weaponIcon?: string | null;
  topAbilityNote?: string;
}

export default function HeroStage3D({
  agentName,
  playerName,
  teamName,
  kdRatio,
  openingKills,
  roundsPlayed,
  primaryWeapon,
  weaponIcon,
  topAbilityNote,
}: HeroStage3DProps) {
  const kit = useMemo(() => resolveAgentStageKit(agentName), [agentName]);
  const [inspectMode, setInspectMode] = useState(false);
  const [gridOverlay, setGridOverlay] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState<"Q" | "E" | "X" | null>(null);
  const [pulseKey, setPulseKey] = useState(0);

  const selectedAbility: AgentKitAbility | null = useMemo(() => {
    if (!selectedSlot) return null;
    return kit.abilities.find((a) => a.key === selectedSlot) ?? null;
  }, [kit.abilities, selectedSlot]);

  function handleAbilityClick(ab: AgentKitAbility) {
    // Mutually exclusive with TACTICAL INSPECT so cards NEVER collide!
    setInspectMode(false);
    if (selectedSlot === ab.key) {
      setSelectedSlot(null);
      return;
    }
    setSelectedSlot(ab.key);
    setPulseKey((n) => n + 1);
  }

  function handleToggleInspect() {
    setInspectMode((prev) => {
      const next = !prev;
      if (next) setSelectedSlot(null);
      return next;
    });
  }

  const counterTip =
    kit.archetype === "wind"
      ? "Bait dash / vertical peek with early recon before committing rifles."
      : kit.archetype === "seismic"
        ? "Play anti-flash off-angles and hold default after initial stun wave fades."
        : kit.archetype === "shadow"
          ? "Exploit the 12-15s smoke cooldown lull between re-smokes."
          : "Break recon utility immediately and deny passive early-round info.";

  const fkPerRound = roundsPlayed > 0 ? Math.round((openingKills / roundsPlayed) * 100) : 14;

  return (
    <div
      className={`broadcast-hero-stage${inspectMode ? " is-inspect" : ""}${gridOverlay ? " is-grid" : ""}`}
      style={{ "--stage-accent": kit.accent, "--stage-accent-2": kit.secondaryAccent } as React.CSSProperties}
    >
      <div aria-hidden="true" className="bhs-backdrop">
        <div className="bhs-spotlight" />
        <img
          alt=""
          className="bhs-emblem"
          key={`bg-${kit.agentKey}`}
          referrerPolicy="no-referrer"
          src={kit.backgroundUrl}
        />
        <div className="bhs-horizon-line" />
        {selectedAbility && <div className="bhs-ability-aura" key={`aura-${pulseKey}`} />}
      </div>

      <div className="bhs-top-bar">
        <div className="bhs-identity-pill">
          <span className="bhs-team">{teamName.toUpperCase()}</span>
          <span className="bhs-sep">//</span>
          <strong className="bhs-player">{playerName.toUpperCase()}</strong>
          <span className="bhs-role" style={{ color: kit.accent }}>
            {kit.agentName.toUpperCase()} &middot; {kit.role.toUpperCase()}
          </span>
        </div>

        <div className="bhs-top-controls">
          {inspectMode && (
            <button
              className={`bhs-mini-btn${gridOverlay ? " active" : ""}`}
              onClick={() => setGridOverlay((v) => !v)}
              type="button"
            >
              BLUEPRINT GRID
            </button>
          )}
          <button
            className={`bhs-mini-btn${inspectMode ? " active" : ""}`}
            onClick={handleToggleInspect}
            type="button"
          >
            {inspectMode ? "EXIT INSPECT" : "ANTI-STRAT INSPECT"}
          </button>
        </div>
      </div>

      {selectedAbility && !inspectMode && (
        <div className="bhs-callout-strip" key={`call-${kit.agentKey}-${selectedAbility.key}`}>
          <span className="bhs-callout-badge" style={{ background: kit.accent }}>
            {selectedAbility.key === "X" ? "ULTIMATE" : `SLOT ${selectedAbility.key}`}
          </span>
          <strong>
            {selectedAbility.key === "X"
              ? `${selectedAbility.name.toUpperCase()} — "${kit.ultCallout}"`
              : selectedAbility.name.toUpperCase()}
          </strong>
        </div>
      )}

      <div className="bhs-portrait-frame">
        <img
          alt={`${playerName} as ${kit.agentName}`}
          className="bhs-portrait-img"
          key={`hero-${kit.agentKey}`}
          onError={(e) => {
            const img = e.currentTarget as HTMLImageElement;
            if (img.src !== kit.faceCard) img.src = kit.faceCard;
          }}
          referrerPolicy="no-referrer"
          src={kit.fullPortrait}
        />
      </div>

      {inspectMode && !selectedAbility && (
        <div aria-label="Anti-Strat Tactical Inspection" className="bhs-dossier-grid">
          <div className="bhs-stat-card pos-tl" style={{ borderLeftColor: kit.accent }}>
            <span>OPENING DUEL PRESSURE</span>
            <strong>{openingKills} OPENING KILLS</strong>
            <small>{fkPerRound}% first-contact share &middot; {roundsPlayed}R</small>
          </div>
          <div className="bhs-stat-card pos-tr" style={{ borderLeftColor: "#10B981" }}>
            <span>COACH ANTI-STRAT NOTE</span>
            <strong>COUNTER {kit.agentName.toUpperCase()}</strong>
            <small>{counterTip}</small>
          </div>
          <div className="bhs-stat-card pos-bl" style={{ borderLeftColor: "#FBBF24" }}>
            <span>BUY-ROUND THREAT ({kdRatio.toFixed(2)} K/D)</span>
            <div className="bhs-weapon-row">
              {weaponIcon && <img alt={primaryWeapon} referrerPolicy="no-referrer" src={weaponIcon} />}
              <strong>{(primaryWeapon || "VANDAL").toUpperCase()}</strong>
            </div>
          </div>
          <div className="bhs-stat-card pos-br" style={{ borderLeftColor: "#38BDF8" }}>
            <span>SIGNATURE UTILITY TIMING</span>
            <strong>{kit.abilities[1].name.toUpperCase()}</strong>
            <small>{topAbilityNote || kit.abilities[1].tacticalNote}</small>
          </div>
        </div>
      )}

      {selectedAbility && !inspectMode && (
        <div className="bhs-kit-card" style={{ borderTopColor: kit.accent }}>
          <img alt={selectedAbility.name} className="bhs-kit-icon" referrerPolicy="no-referrer" src={selectedAbility.icon} />
          <div className="bhs-kit-copy">
            <div className="bhs-kit-head">
              <span className="bhs-kit-key" style={{ background: kit.accent }}>{selectedAbility.key}</span>
              <strong>{selectedAbility.name.toUpperCase()}</strong>
              <span className="bhs-kit-pips">
                {Array.from({ length: Math.min(4, selectedAbility.charges) }, (_, idx) => (
                  <i key={idx} style={{ background: kit.accent }} />
                ))}
              </span>
            </div>
            <p>{selectedAbility.desc}</p>
            <small style={{ color: kit.accent }}>PRO USAGE: {selectedAbility.tacticalNote}</small>
          </div>
          <button
            aria-label="Close ability details"
            className="bhs-kit-close"
            onClick={() => setSelectedSlot(null)}
            type="button"
          >
            &#10005;
          </button>
        </div>
      )}

      <div className="bhs-dock">
        {kit.abilities.map((ab) => {
          const active = selectedSlot === ab.key;
          return (
            <button
              className={`bhs-dock-btn${ab.key === "X" ? " is-ult" : ""}${active ? " active" : ""}`}
              key={`${kit.agentKey}-${ab.key}`}
              onClick={() => handleAbilityClick(ab)}
              style={active ? { borderColor: kit.accent } : undefined}
              type="button"
            >
              <div className="bhs-dock-top">
                <span className="bhs-dock-key" style={{ color: ab.key === "X" ? "#FBBF24" : kit.accent }}>
                  {ab.key}
                </span>
                <img alt={ab.name} className="bhs-dock-icon" referrerPolicy="no-referrer" src={ab.icon} />
              </div>
              <span className="bhs-dock-name">{ab.name.toUpperCase()}</span>
            </button>
          );
        })}

        <button
          className={`bhs-dock-btn is-inspect${inspectMode ? " active" : ""}`}
          onClick={handleToggleInspect}
          type="button"
        >
          <span className="bhs-dock-key">INFO</span>
          <span className="bhs-dock-name">{inspectMode ? "HIDE" : "ANTI-STRAT"}</span>
        </button>
      </div>
    </div>
  );
}
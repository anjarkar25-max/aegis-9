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
    if (selectedSlot === ab.key) {
      setSelectedSlot(null);
      return;
    }
    setSelectedSlot(ab.key);
    setPulseKey((n) => n + 1);
  }

  return (
    <div
      className={`broadcast-hero-stage${inspectMode ? " is-inspect" : ""}${gridOverlay ? " is-grid" : ""}`}
      style={{ "--stage-accent": kit.accent, "--stage-accent-2": kit.secondaryAccent } as React.CSSProperties}
    >
      {/* Subtle Riot Official Emblem Backdrop (Zero Duplicate Typography) */}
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

      {/* Top Broadcast Header Ribbon */}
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
            onClick={() => setInspectMode((v) => !v)}
            type="button"
          >
            {inspectMode ? "EXIT INSPECT" : "TACTICAL INSPECT"}
          </button>
        </div>
      </div>

      {/* Subtle VCT Broadcast Callout Strip on Selected Ability */}
      {selectedAbility && (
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

      {/* Full-Scale Razor-Sharp HD Riot Portrait (Matching 1V1 Face-Off Sharpness) */}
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

      {/* Clean Palantir/VCT Tactical Dossier Overlay (When TACTICAL INSPECT is ON) */}
      {inspectMode && (
        <div aria-label="Tactical Dossier Telemetry" className="bhs-dossier-grid">
          <div className="bhs-stat-card pos-tl" style={{ borderLeftColor: kit.accent }}>
            <span>OPENING IMPACT</span>
            <strong>{openingKills} FIRST BLOODS</strong>
            <small>{roundsPlayed} INDEXED GRID ROUNDS</small>
          </div>
          <div className="bhs-stat-card pos-tr" style={{ borderLeftColor: "#10B981" }}>
            <span>COMBAT EFFICIENCY</span>
            <strong>{kdRatio.toFixed(2)} K/D</strong>
            <small>{kit.agentName.toUpperCase()} // {kit.role.toUpperCase()}</small>
          </div>
          <div className="bhs-stat-card pos-bl" style={{ borderLeftColor: "#FBBF24" }}>
            <span>PRIMARY WEAPON</span>
            <div className="bhs-weapon-row">
              {weaponIcon && <img alt={primaryWeapon} referrerPolicy="no-referrer" src={weaponIcon} />}
              <strong>{(primaryWeapon || "VANDAL").toUpperCase()}</strong>
            </div>
          </div>
          <div className="bhs-stat-card pos-br" style={{ borderLeftColor: "#38BDF8" }}>
            <span>SIGNATURE UTILITY</span>
            <strong>{kit.abilities[1].name.toUpperCase()}</strong>
            <small>{topAbilityNote || kit.abilities[1].tacticalNote}</small>
          </div>
        </div>
      )}

      {/* Sleek Riot Tactical Kit Detail Card */}
      {selectedAbility && (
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

      {/* Authentic 28-Agent Bottom Riot Dock */}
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
          onClick={() => setInspectMode((v) => !v)}
          type="button"
        >
          <span className="bhs-dock-key">INFO</span>
          <span className="bhs-dock-name">{inspectMode ? "HIDE STATS" : "INSPECT"}</span>
        </button>
      </div>
    </div>
  );
}
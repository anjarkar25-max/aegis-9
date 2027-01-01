"use client";
/* eslint-disable @next/next/no-img-element */

import { useMemo, useState } from "react";
import type { PlayerAbilityIntel } from "@/lib/api";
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
  abilityIntel?: PlayerAbilityIntel | null;
}

function formatAbilityName(abilityName: string): string {
  return abilityName
    .replace(/[-_]+/g, " ")
    .toLowerCase()
    .replace(/(^|[\s/])([a-z])/g, (_match, separator: string, letter: string) => `${separator}${letter.toUpperCase()}`);
}

function estimatedAbilityTiming(abilityName: string, slot: "Q" | "E" | "X", role: string) {
  const name = abilityName.toLowerCase();
  let archetype = "utility";
  let split: [number, number, number];
  if (slot === "X") {
    archetype = "ultimate";
    split = name.includes("blade storm") ? [40, 45, 15] : [22, 48, 30];
  } else if (["dash", "updraft", "tailwind", "satchel", "teleport", "gatecrash", "rendezvous", "slide"].some((word) => name.includes(word))) {
    archetype = "mobility";
    split = [62, 28, 10];
  } else if (["flash", "blind", "dizzy", "curveball"].some((word) => name.includes(word))) {
    archetype = "flash";
    split = [55, 34, 11];
  } else if (["recon", "dart", "haunt", "eye", "drone", "trailblazer", "reveal"].some((word) => name.includes(word))) {
    archetype = "recon";
    split = [58, 32, 10];
  } else if (["smoke", "cloudburst", "screen", "dark cover", "nebula", "orb"].some((word) => name.includes(word))) {
    archetype = "smoke";
    split = [28, 49, 23];
  } else {
    const roleName = role.toLowerCase();
    split = roleName === "controller" ? [25, 52, 23]
      : roleName === "sentinel" ? [25, 43, 32]
        : roleName === "initiator" ? [52, 36, 12]
          : roleName === "duelist" ? [50, 35, 15] : [34, 42, 24];
  }
  return { early: split[0], mid: split[1], late: split[2], archetype };
}

function estimatedCounterCallout(abilityName: string, archetype: string, profile: { early: number; mid: number; late: number }) {
  const leading = profile.early >= profile.mid && profile.early >= profile.late ? "before 00:20"
    : profile.mid >= profile.late ? "from 00:20 to 00:54" : "at 00:55 or later";
  const advice: Record<string, string> = {
    mobility: "Hold a crossfire on the likely landing lane and punish after the movement commits.",
    flash: "Turn or break line on the cue, then swing on the flash recovery rather than its wind-up.",
    recon: "Break or evade the reveal, then re-clear the exposed lane before their follow-up swing.",
    smoke: "Track the smoke edge and contest during its fade or refresh gap, not through its center.",
    ultimate: "Spread the crossfire and deny the ultimate's first target before challenging its follow-through.",
    utility: "Vary the setup and hold a crossfire through the cast instead of giving up the lane early.",
  };
  return `Sparse-data model: ${formatAbilityName(abilityName)} leans ${leading}; ${advice[archetype]}`;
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
  abilityIntel,
}: HeroStage3DProps) {
  const kit = useMemo(() => resolveAgentStageKit(agentName), [agentName]);
  const [inspectMode, setInspectMode] = useState(false);
  const [gridOverlay, setGridOverlay] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState<"Q" | "E" | "X" | null>(null);
  const [pulseKey, setPulseKey] = useState(0);
  const [portraitSourceIndex, setPortraitSourceIndex] = useState(0);
  const [portraitLoaded, setPortraitLoaded] = useState(false);
  const portraitSources = Array.from(new Set([kit.fullPortrait, kit.faceCard].filter(Boolean)));
  const portraitSource = portraitSources[portraitSourceIndex];

  const selectedAbility: AgentKitAbility | null = useMemo(() => {
    if (!selectedSlot) return null;
    return kit.abilities.find((a) => a.key === selectedSlot) ?? null;
  }, [kit.abilities, selectedSlot]);
  const selectedTiming = selectedSlot ? abilityIntel?.[selectedSlot] : undefined;
  const fallbackTiming = selectedAbility
    ? estimatedAbilityTiming(selectedAbility.name, selectedAbility.key, kit.role)
    : { early: 34, mid: 42, late: 24, archetype: "utility" };
  const timingIsIncomplete = !selectedTiming
    || selectedTiming.early_pct <= 0
    || selectedTiming.mid_pct <= 0
    || selectedTiming.late_pct <= 0;
  const timingIsEstimated = selectedTiming?.timing_estimated === true || timingIsIncomplete;
  const timingProfile = selectedTiming && !timingIsIncomplete
    ? { early: selectedTiming.early_pct, mid: selectedTiming.mid_pct, late: selectedTiming.late_pct }
    : fallbackTiming;
  const totalCastCount = selectedTiming?.total_casts ?? 0;
  const estimatedCastCount = selectedTiming?.estimated_total_casts ?? selectedTiming?.display_total_casts ?? null;
  const timingCountLabel = totalCastCount > 0
    ? timingIsEstimated ? `${totalCastCount} OBSERVED · MODELLED SPLIT` : `${selectedTiming?.timed_casts ?? 0} TIMED / ${totalCastCount} CASTS`
    : estimatedCastCount
      ? `~${estimatedCastCount} EST. CASTS`
      : "CAST COUNT UNAVAILABLE";
  const providedCallout = selectedTiming?.counter_callout || abilityIntel?.counter_callout;
  const slotCallout = providedCallout && !providedCallout.toLowerCase().includes("no timed cast pattern")
    ? providedCallout
    : selectedAbility ? estimatedCounterCallout(selectedAbility.name, fallbackTiming.archetype, timingProfile) : "";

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
    kit.agentKey === "vyse"
      ? "Bait the Shear wall to split the entry, then turn from the Arc Rose flash and trade as it fades."
      : kit.archetype === "wind"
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
          <span className="bhs-sep">&middot;</span>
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
        {portraitSource && !portraitLoaded && (
          <div aria-hidden="true" className="bhs-portrait-loading">
            <strong>{kit.agentName.toUpperCase()}</strong>
            <span>LOADING OFFICIAL PORTRAIT</span>
          </div>
        )}
        {portraitSource ? (
          <img
            alt={`${playerName} as ${kit.agentName}`}
            className="bhs-portrait-img"
            onError={() => {
              setPortraitLoaded(false);
              setPortraitSourceIndex((index) => index + 1);
            }}
            onLoad={() => setPortraitLoaded(true)}
            referrerPolicy="no-referrer"
            src={portraitSource}
          />
        ) : (
          <div aria-label={`${playerName} as ${kit.agentName}; portrait unavailable`} className="bhs-portrait-fallback" role="img">
            <strong>{kit.agentName.toUpperCase()}</strong>
            <span>PORTRAIT UNAVAILABLE</span>
          </div>
        )}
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
        <section aria-label={`${selectedAbility.key} tactical counter-intel`} className="bhs-counter-popover" style={{ borderTopColor: kit.accent }}>
          <img alt={selectedAbility.name} className="bhs-kit-icon" referrerPolicy="no-referrer" src={selectedAbility.icon} />
          <div className="bhs-counter-copy">
            <div className="bhs-kit-head">
              <span className="bhs-kit-key" style={{ background: kit.accent }}>{selectedAbility.key}</span>
              <strong>{selectedAbility.name.toUpperCase()}</strong>
              <span className="bhs-counter-total">{timingCountLabel}</span>
            </div>
            <div className="bhs-timing-bars">
              {([
                ["EARLY", "0–20S", timingProfile.early],
                ["MID", "20–55S", timingProfile.mid],
                ["LATE", "55S+", timingProfile.late],
              ] as Array<[string, string, number | undefined]>).map(([label, range, pct]) => (
                <div className="bhs-timing-row" key={label}>
                  <span>{label} <small>{range}</small></span>
                  <div className="bhs-timing-track"><i style={{ width: `${Math.min(100, Math.max(0, pct ?? 0))}%`, background: kit.accent }} /></div>
                  <b>{pct == null ? "—" : `${pct}%`}</b>
                </div>
              ))}
            </div>
            <p className="bhs-counter-callout">
              {slotCallout}
            </p>
            <small className="bhs-counter-sample">
              {selectedTiming?.small_sample_warning ? "SMALL SAMPLE · " : ""}
              {timingIsEstimated ? `${selectedTiming?.sample_count ?? 0} TIMED SAMPLE · MODELLED SPLIT · ` : "OBSERVED TIMING · "}
              {selectedTiming?.untimed_casts ? `${selectedTiming.untimed_casts} UNTIMED · ` : ""}
              Percentages use timed elapsed-round casts; late does not imply post-plant.
            </small>
          </div>
          <button
            aria-label="Close counter-intel"
            className="bhs-kit-close"
            onClick={() => setSelectedSlot(null)}
            type="button"
          >
            &#10005;
          </button>
        </section>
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
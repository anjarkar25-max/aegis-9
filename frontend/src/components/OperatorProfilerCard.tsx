"use client";
/* eslint-disable @next/next/no-img-element */

import { useMemo, useState } from "react";
import type { OperatorProfile } from "@/lib/api";
import { playSfx } from "@/lib/sfx";

interface OperatorProfilerCardProps {
  operatorData: OperatorProfile | null;
  mapName?: string;
  teamName?: string;
}

const OP_WEAPON_ICON = "https://media.valorant-api.com/weapons/a03b24d3-4319-996d-0f8c-94bbfba1dfc7/displayicon.png";

export default function OperatorProfilerCard({
  operatorData,
  mapName = "Ascent",
  teamName = "Cloud9",
}: OperatorProfilerCardProps) {
  const [smokeDeployed, setSmokeDeployed] = useState(false);

  const intel = useMemo(() => {
    const vectors = operatorData?.sightline_vectors ?? [];
    const zones = operatorData?.danger_zones ?? [];
    const mapLow = (mapName || "").toLowerCase();

    const mapVectors = mapLow && mapLow !== "all"
      ? vectors.filter((v) => (v.map_name || "").toLowerCase() === mapLow)
      : vectors;
    const pool = mapVectors.length > 0 ? mapVectors : vectors;

    const sniperVecs = pool.filter(
      (v) => v.is_sniper || /operator|marshal|outlaw/i.test(v.weapon_name || ""),
    );
    const activePool = sniperVecs.length > 0 ? sniperVecs : pool;

    // Identify primary enemy Operator carrier from indexed GRID vectors
    const carrierCounts = new Map<string, { name: string; count: number; weapon: string; team: string }>();
    for (const v of activePool) {
      const k = (v.killer || "PRIMARY OP").trim();
      const prev = carrierCounts.get(k);
      if (prev) {
        prev.count += 1;
      } else {
        carrierCounts.set(k, {
          name: k,
          count: 1,
          weapon: v.weapon_name || "Operator",
          team: v.killer_team || teamName,
        });
      }
    }
    const ranked = Array.from(carrierCounts.values()).sort((a, b) => b.count - a.count);
    const topCarrier = ranked[0] ?? { name: "PRIMARY SNIPER", count: 0, weapon: "Operator", team: teamName };

    // Calculate #1 lethal sightline intercept coordinate for 1-click Anti-Op 3D Smoke
    const topVec = activePool[0] ?? null;
    const mapZones = mapLow && mapLow !== "all"
      ? zones.filter((z) => (z.map_name || "").toLowerCase() === mapLow)
      : zones;
    const hotZone = mapZones[0] ?? zones[0] ?? null;

    let smokeU = 0.5;
    let smokeV = 0.42;
    let angleLabel = "PRIMARY LONG LANE";
    if (topVec) {
      smokeU = Number(((topVec.killer_u + topVec.victim_u) / 2).toFixed(3));
      smokeV = Number(((topVec.killer_v + topVec.victim_v) / 2).toFixed(3));
      angleLabel = `R${topVec.round_number} // ${(topVec.weapon_name || "OPERATOR").toUpperCase()} LANE`;
    } else if (hotZone) {
      smokeU = Number(hotZone.center.u.toFixed(3));
      smokeV = Number(hotZone.center.v.toFixed(3));
      angleLabel = `HOTSPOT #1 (${hotZone.sample_count} KILLS)`;
    }

    const totalMapKills = Math.max(1, pool.length);
    const sniperSharePct = Math.min(96, Math.max(8, Math.round((sniperVecs.length / totalMapKills) * 100)));
    const threatTier = sniperVecs.length >= 6 ? "CRITICAL" : sniperVecs.length >= 3 ? "HIGH" : "MODERATE";

    return {
      topCarrier,
      sniperKills: sniperVecs.length,
      zoneCount: mapZones.length || zones.length,
      sniperSharePct,
      threatTier,
      smokeU,
      smokeV,
      angleLabel,
      runnersUp: ranked.slice(1, 3),
    };
  }, [operatorData, mapName, teamName]);

  function handleDropAntiOpSmoke() {
    playSfx("radar");
    setSmokeDeployed(true);
    window.dispatchEvent(
      new CustomEvent("aegis-drop-antiop-smoke", {
        detail: {
          u: intel.smokeU,
          v: intel.smokeV,
          carrier: intel.topCarrier.name,
          mapName,
        },
      }),
    );
    window.setTimeout(() => setSmokeDeployed(false), 3600);
  }

  return (
    <section aria-label="Category-1 Operator Threat Profiler" className="op-profiler-pro-card">
      <div className="op-pro-head">
        <div className="op-pro-title-wrap">
          <span className="op-pro-kicker">OP PROFILER // GRID TELEMETRY</span>
          <strong>{intel.topCarrier.name.toUpperCase()}</strong>
        </div>
        <span className={`op-pro-tier tier-${intel.threatTier.toLowerCase()}`}>
          {intel.threatTier} THREAT
        </span>
      </div>

      <div className="op-pro-weapon-strip">
        <img alt="Operator Sniper Rifle" referrerPolicy="no-referrer" src={OP_WEAPON_ICON} />
        <div className="op-pro-econ-meta">
          <strong>BUY-ROUND ALERT: R3+ (&ge;4,700 CR)</strong>
          <span>{intel.angleLabel} &middot; {intel.zoneCount} DANGER ZONES</span>
        </div>
      </div>

      <div className="op-pro-metrics">
        <div className="op-pro-stat">
          <span>SNIPER PICKS</span>
          <strong>{intel.sniperKills}</strong>
        </div>
        <div className="op-pro-stat">
          <span>OP SHARE</span>
          <strong>{intel.sniperSharePct}%</strong>
        </div>
        <div className="op-pro-stat">
          <span>INTERCEPT</span>
          <strong>
            {Math.round(intel.smokeU * 100)},{Math.round(intel.smokeV * 100)}
          </strong>
        </div>
      </div>

      {intel.runnersUp.length > 0 && (
        <div className="op-pro-secondary">
          SECONDARY OP THREATS:{" "}
          {intel.runnersUp.map((r) => `${r.name.toUpperCase()} (${r.count})`).join(" · ")}
        </div>
      )}

      <div className="op-pro-actions">
        <button
          className={`op-pro-smoke-btn${smokeDeployed ? " deployed" : ""}`}
          onClick={handleDropAntiOpSmoke}
          title="Deploy a live 3D smoke dome directly onto this Operator's #1 sightline to slice the crimson laser raycaster to safe emerald green"
          type="button"
        >
          {smokeDeployed ? "\u2713 ANTI-OP SMOKE ACTIVE (LOS CUT)" : "\ud83e\uddea DROP ANTI-OP SMOKE IN 3D"}
        </button>
        <button
          className="op-pro-counter-btn"
          onClick={() => {
            playSfx("ai");
            window.dispatchEvent(new CustomEvent("aegis-launch-3d-counter"));
          }}
          type="button"
        >
          &#9889; 3D COUNTER
        </button>
      </div>
    </section>
  );
}
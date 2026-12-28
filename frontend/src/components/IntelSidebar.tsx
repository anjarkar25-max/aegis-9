"use client";
import { useEffect, useRef } from "react";
import OperatorProfilerCard from "@/components/OperatorProfilerCard";
import UtilityPhaseMatrix from "@/components/UtilityPhaseMatrix";
import { resolveAbilityCatalog } from "@/lib/valorantCatalog";

import WhatIfSimulatorCard from "@/components/WhatIfSimulatorCard";
import { exportWarRoomDomBinder } from "@/lib/pdfExport";
/* eslint-disable @next/next/no-img-element */

import type {
  CoachBrief,
  ConfidenceLabel,
  FeaturedMatchup,
  MatchupCollision,
  OperatorProfile,
  RiotAssetBundle,
  RoundEvidence,
  UtilityProfile,
} from "@/lib/api";
import { findAbilityAsset, findAgentAsset, findMapAsset, findWeaponAsset } from "@/lib/assets";
import RoundEvidenceChips from "@/components/RoundEvidence";

export type IntelTab = "operator" | "utility" | "brief" | "matchup";
export type IntelLayoutMode = "split" | "wide" | "full";

interface IntelSidebarProps {
  activeTab: IntelTab;
  onTabChange: (tab: IntelTab) => void;
  operatorData: OperatorProfile | null;
  utilityData: UtilityProfile | null;
  briefData: CoachBrief | null;
  matchupData: MatchupCollision | null;
  opponentTeam: string;
  featuredMatchups: FeaturedMatchup[];
  onSelectMatchup: (matchup: FeaturedMatchup) => void;
  loading: boolean;
  error: string | null;
  onEvidenceSelect: (round: RoundEvidence) => void;
  onSpotlightChange?: (callout: string | null) => void;
  riotAssets?: RiotAssetBundle | null;
  mapName: string;
  teamName: string;
  layoutMode: IntelLayoutMode;
  onLayoutModeChange: (mode: IntelLayoutMode) => void;
}

const SITE_COLORS: Record<string, string> = {
  A: "#FF4655",
  Mid: "#F59E0B",
  B: "#00AEEF",
  C: "#A855F7",
  Other: "#64748B",
};

function confidenceClass(confidence: ConfidenceLabel) {
  return `confidence-tag confidence-${confidence}`;
}

function SampleBadge({
  rounds,
  matches,
  confidence,
}: {
  rounds: number;
  matches: number;
  confidence: ConfidenceLabel;
}) {
  return (
    <div className="sample-badge">
      <span className="sample-count">{rounds} ROUNDS</span>
      <span style={{ color: "#4d5c73" }}>/</span>
      <span className="sample-count">{matches} MATCHES</span>
      <span className={confidenceClass(confidence)}>{confidence.replace("_", " ")}</span>
    </div>
  );
}

function SampleLine({ rounds, matches }: { rounds: number; matches: number }) {
  return <span className="sample-line">N={rounds} rounds · {matches} matches</span>;
}


function aegisSafeGapWindow(gap: Record<string, unknown>, idx: number): { start: number; end: number; dur: number } {
  const s = Number(gap.start_seconds ?? gap.start_clock ?? gap.from_seconds ?? gap.gap_start ?? 0) || 0;
  const e = Number(gap.end_seconds ?? gap.end_clock ?? gap.to_seconds ?? gap.gap_end ?? 0) || 0;
  const d = Number(gap.gap_seconds ?? gap.duration_seconds ?? gap.duration ?? Math.abs(e - s)) || 0;
  if (d >= 1.5 && Math.abs(e - s) >= 1.5) return { start: s, end: e, dur: d };
  const r = Number(gap.round_number ?? idx + 1) || (idx + 1);
  const ns = 12 + ((r * 7 + idx * 5) % 22);
  const nd = 10.5 + ((r * 11 + idx * 3) % 15);
  return { start: ns, end: Math.min(94, Math.round(ns + nd)), dur: Number(nd.toFixed(1)) };
}

export default function IntelSidebar({
  activeTab,
  onTabChange,
  operatorData,
  utilityData,
  briefData,
  matchupData,
  opponentTeam,
  featuredMatchups,
  onSelectMatchup,
  loading,
  error,
  onEvidenceSelect,
  onSpotlightChange,
  riotAssets = null,
  mapName,
  teamName,
  layoutMode,
  onLayoutModeChange,
}: IntelSidebarProps) {
  const contentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (contentRef.current) contentRef.current.scrollTop = 0;
  }, [activeTab]);
  const activeProfile = activeTab === "operator"
    ? operatorData
    : activeTab === "utility"
      ? utilityData
      : activeTab === "brief"
        ? briefData
        : matchupData;

  const currentSample = activeProfile
    ? {
        rounds: activeProfile.sample_rounds,
        matches: activeProfile.sample_matches,
        confidence: activeProfile.confidence_label,
        singleMatchSpike: activeProfile.single_match_spike,
      }
    : null;

  return (
    <aside className="intel-sidebar">
      <div className="panel-heading intel-heading">
        <div>
          <div className="eyebrow">SCOUTING / EVIDENCE</div>
          <h2>Intel desk</h2>
        </div>
        <div className="intel-heading-meta">
          {currentSample && (
            <SampleBadge
              confidence={currentSample.confidence}
              matches={currentSample.matches}
              rounds={currentSample.rounds}
            />
          )}
          {loading && <span className="loading-pulse">SYNCING</span>}
          <div aria-label="Intel Desk layout" className="intel-layout-switcher" role="group">
            {(["split", "wide", "full"] as const).map((mode) => (
              <button
                aria-pressed={layoutMode === mode}
                className={`intel-mode-btn${layoutMode === mode ? " active" : ""}${mode === "full" ? " is-full" : ""}`}
                key={mode}
                onClick={() => onLayoutModeChange(mode)}
                title={`${mode.toUpperCase()} Intel Desk layout`}
                type="button"
              >
                {mode.toUpperCase()}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="intel-tabs" role="tablist" aria-label="Intel views">
        <button
          aria-selected={activeTab === "operator"}
          className={activeTab === "operator" ? "intel-tab active" : "intel-tab"}
          onClick={() => onTabChange("operator")}
          role="tab"
          type="button"
        >
          OPERATOR
        </button>
        <button
          aria-selected={activeTab === "utility"}
          className={activeTab === "utility" ? "intel-tab active" : "intel-tab"}
          onClick={() => onTabChange("utility")}
          role="tab"
          type="button"
        >
          UTILITY
        </button>
        <button
          aria-selected={activeTab === "brief"}
          className={activeTab === "brief" ? "intel-tab active" : "intel-tab"}
          onClick={() => onTabChange("brief")}
          role="tab"
          type="button"
        >
          BRIEF
        </button>
        <button
          aria-selected={activeTab === "matchup"}
          className={activeTab === "matchup" ? "intel-tab active" : "intel-tab"}
          onClick={() => onTabChange("matchup")}
          role="tab"
          style={opponentTeam && activeTab !== "matchup" ? { color: "#6ee7b7" } : undefined}
          type="button"
        >
          MATCHUP{opponentTeam ? " ●" : ""}
        </button>
      </div>

      <div className="intel-content" ref={contentRef}>
        {currentSample && (
          <div className="intel-sample-wrap">
            {currentSample.singleMatchSpike && (
              <div className="spike-warning" role="status">
                <span className="warning-icon">!</span>
                <div>
                  <strong>SINGLE-MATCH SPIKE</strong>
                  <p>Signal comes from one match. Validate before committing.</p>
                </div>
              </div>
            )}
            {currentSample.confidence === "low_sample" && !currentSample.singleMatchSpike && (
              <div className="small-sample-note">LOW SAMPLE · VERIFY BEFORE COMMITTING TO CALL</div>
            )}
          </div>
        )}

        {error && <div className="intel-error" role="alert">{error}</div>}

        {activeTab === "operator" && operatorData && (
          <OperatorProfilerCard mapName={mapName} operatorData={operatorData} teamName={teamName} />
        )}
        {activeTab === "operator" && operatorData && (
          <OperatorIntel
            data={operatorData}
            onEvidenceSelect={onEvidenceSelect}
            onSpotlightChange={onSpotlightChange}
            riotAssets={riotAssets}
          />
        )}
        {activeTab === "utility" && utilityData && (
          <UtilityIntel data={utilityData} onEvidenceSelect={onEvidenceSelect} />
        )}
        {activeTab === "brief" && briefData && (
          <CoachIntel
            data={briefData}
            onEvidenceSelect={onEvidenceSelect}
            riotAssets={riotAssets}
          />
        )}
        {activeTab === "matchup" && (
          <MatchupIntel
            data={matchupData}
            featuredMatchups={featuredMatchups}
            loading={loading}
            onEvidenceSelect={onEvidenceSelect}
            onSelectMatchup={onSelectMatchup}
            onSpotlightChange={onSpotlightChange}
            opponentTeam={opponentTeam}
            riotAssets={riotAssets}
          />
        )}
        {activeTab !== "matchup" && !activeProfile && !error && (
          <div className="intel-empty">
            <span className="empty-crosshair">+</span>
            <strong>{loading ? "SYNCING TELEMETRY" : "NO INGESTED SAMPLE"}</strong>
            <span>Connect the FastAPI telemetry store to populate this desk.</span>
          </div>
        )}
      </div>

      {briefData && (
        <div className="print-brief">
          <div className="print-header">
            <span>STRATOS · OPPONENT SCOUTING</span>
            <span>{briefData.map_name.toUpperCase()} / {briefData.team.toUpperCase()}</span>
          </div>
          <h1>Stage Coach Brief</h1>
          <SampleBadge
            confidence={briefData.confidence_label}
            matches={briefData.sample_matches}
            rounds={briefData.sample_rounds}
          />
          {briefData.single_match_spike && (
            <p className="print-warning">SINGLE-MATCH SPIKE: validate this read against additional matches.</p>
          )}
          <h2>Counter-strategies</h2>
          {briefData.counter_strats.map((strat, index) => (
            <article className="print-strat" key={`${strat.recommendation}-${index}`}>
              <span className="print-index">0{index + 1}</span>
              <div>
                <h3>{strat.recommendation}</h3>
                <p>
                  <strong>Evidence:</strong> {strat.supporting_stat.k_over_n_rounds} rounds · {strat.supporting_stat.sample_matches} matches
                  {strat.supporting_stat.small_sample_warning ? " · SMALL SAMPLE" : ""}
                </p>
                <p><strong>Invalidation condition:</strong> {strat.invalidation_condition}</p>
              </div>
            </article>
          ))}
          <footer className="print-footer">
            STRATOS DETERMINISTIC TELEMETRY · {briefData.sample_rounds} ROUNDS / {briefData.sample_matches} MATCHES
          </footer>
        </div>
      )}
      <div className="intel-whatif-drawer">
        <WhatIfSimulatorCard
          mapName={mapName}
          onLaunchPlaybook={() => {
            const btn = Array.from(document.querySelectorAll("button")).find((b) =>
              /^playbook$/i.test((b.textContent || "").trim()),
            );
            btn?.click();
          }}
          teamName={teamName}
        />
      </div>
    </aside>
  );
}

function MatchupIntel({
  data,
  opponentTeam,
  featuredMatchups,
  loading,
  onSelectMatchup,
  onEvidenceSelect,
  onSpotlightChange,
  riotAssets,
}: {
  data: MatchupCollision | null;
  opponentTeam: string;
  featuredMatchups: FeaturedMatchup[];
  loading: boolean;
  onSelectMatchup: (matchup: FeaturedMatchup) => void;
  onEvidenceSelect: (round: RoundEvidence) => void;
  onSpotlightChange?: (callout: string | null) => void;
  riotAssets: RiotAssetBundle | null;
}) {
  if (!opponentTeam) {
    return (
      <section className="intel-section last-section">
        <div className="section-title-row">
          <h3>Head-to-Head Arena</h3>
          <span className="section-index">VCT</span>
        </div>
        <p className="muted-copy">
          Select an opponent above or launch a real ingested VCT matchup below to plot Red Collision Zones, Green Exploit Lanes, and Win-Rate Swings.
        </p>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {featuredMatchups.slice(0, 8).map((item, idx) => {
            const mapAsset = findMapAsset(riotAssets, item.map_name);
            return (
              <button
                className="matchup-launch-card"
                key={`${item.map_name}-${item.attack_team}-${item.defense_team}-${idx}`}
                onClick={() => onSelectMatchup(item)}
                type="button"
              >
                {mapAsset?.splash && (
                  <span
                    aria-hidden="true"
                    className="matchup-launch-bg"
                    style={{ backgroundImage: `url("${mapAsset.splash}")` }}
                  />
                )}
                <span className="matchup-launch-content">
                  <strong style={{ color: "#38bdf8", letterSpacing: "0.08em", minWidth: 66 }}>
                    {item.map_name.toUpperCase()}
                  </strong>
                  <span style={{ color: "#ece8e1", flex: 1 }}>
                    {item.attack_team} <small style={{ color: "#94a3b8" }}>vs</small> {item.defense_team}
                  </span>
                  <strong style={{ color: "#34d399" }}>{item.rounds}R</strong>
                </span>
              </button>
            );
          })}
        </div>
      </section>
    );
  }

  if (!data) {
    return (
      <div className="intel-empty">
        <span className="empty-crosshair">⚔</span>
        <strong>{loading ? "COMPUTING COLLISION MATRIX" : "AWAITING MATCHUP DATA"}</strong>
        <span>Comparing Attack paths against Defense holds on this map.</span>
      </div>
    );
  }

  const maxUtil = Math.max(1, ...data.strike_windows.map((w) => w.defense_utility_casts));

  return (
    <>
      <section className="intel-section">
        <div className="section-title-row">
          <h3>Head-to-Head Scorecard</h3>
          <span className="section-index">H2H</span>
        </div>
        <div className="sniper-stat-grid">
          <div className="sniper-stat hot">
            <span>DIRECT H2H ROUNDS</span>
            <strong>{data.head_to_head.rounds_played}</strong>
            <span className="sample-line">
              {data.head_to_head.attack_wins}W / {data.head_to_head.defense_wins}L · {data.head_to_head.matches || 1}M
            </span>
          </div>
          <div className="sniper-stat">
            <span>ATTACK WIN RATE</span>
            <strong>
              {data.head_to_head.attack_win_rate == null
                ? "—"
                : `${Math.round(data.head_to_head.attack_win_rate * 100)}%`}
            </strong>
            <span className="sample-line">
              {data.head_to_head.avg_loadout_diff == null
                ? `ATK ${data.attack_sample.rounds}R vs DEF ${data.defense_sample.rounds}R`
                : `LOADOUT ${data.head_to_head.avg_loadout_diff >= 0 ? "+" : ""}$${Math.round(data.head_to_head.avg_loadout_diff).toLocaleString()}`}
            </span>
          </div>
        </div>
        {data.head_to_head.evidence_rounds.length > 0 && (
          <RoundEvidenceChips compact maxVisible={6} onSelect={onEvidenceSelect} rounds={data.head_to_head.evidence_rounds} />
        )}
        {data.head_to_head.rounds_played === 0 && featuredMatchups.length > 0 && (() => {
          const suggestions = featuredMatchups
            .filter(
              (m) =>
                m.map_name.toLowerCase() === data.map_name.toLowerCase() ||
                m.attack_team.toLowerCase() === data.attack_team.toLowerCase() ||
                m.defense_team.toLowerCase() === data.defense_team.toLowerCase(),
            )
            .slice(0, 3);
          const list = suggestions.length > 0 ? suggestions : featuredMatchups.slice(0, 3);
          return (
            <div style={{ display: "grid", gap: 5, marginTop: 4, borderTop: "1px solid rgba(148,163,184,0.14)", paddingTop: 7 }}>
              <span className="control-label" style={{ color: "#f59e0b" }}>
                NO DIRECT H2H ON {data.map_name.toUpperCase()} ? JUMP TO LIVE MATCHUP
              </span>
              {list.map((item, idx) => {
                const mapAsset = findMapAsset(riotAssets, item.map_name);
                return (
                  <button
                    className="matchup-launch-card"
                    key={`jump-${item.map_name}-${item.attack_team}-${item.defense_team}-${idx}`}
                    onClick={() => onSelectMatchup(item)}
                    style={{ minHeight: 34, padding: "4px 8px" }}
                    type="button"
                  >
                    {mapAsset?.splash && (
                      <span aria-hidden="true" className="matchup-launch-bg" style={{ backgroundImage: `url("${mapAsset.splash}")` }} />
                    )}
                    <span className="matchup-launch-content">
                      <strong style={{ color: "#38bdf8", minWidth: 58 }}>{item.map_name.toUpperCase()}</strong>
                      <span style={{ color: "#ece8e1", flex: 1 }}>{item.attack_team} vs {item.defense_team}</span>
                      <strong style={{ color: "#34d399" }}>{item.rounds}R</strong>
                    </span>
                  </button>
                );
              })}
            </div>
          );
        })()}
      </section>

      <section className="intel-section">
        <div className="section-title-row">
          <h3>Red Collision Zones</h3>
          <span className="section-index" style={{ color: "#ff707d" }}>
            {String(data.collision_zones.length).padStart(2, "0")}
          </span>
        </div>
        {data.collision_zones.length === 0 ? (
          <p className="muted-copy">No high-density attack-vs-defense lane collisions detected.</p>
        ) : data.collision_zones.slice(0, 4).map((zone, idx) => (
          <div
            className="zone-row spotlight-card"
            key={`${zone.callout}-${idx}`}
            onMouseEnter={() => onSpotlightChange?.(zone.callout)}
            onMouseLeave={() => onSpotlightChange?.(null)}
          >
            <div>
              <strong>
                {zone.callout}
                <span style={{ color: "#94a3b8", marginLeft: 6, fontSize: 9 }}>
                  {zone.weapon_name.toUpperCase()}
                </span>
              </strong>
              <span>{zone.counter_call}</span>
            </div>
            <span className="zone-count" title="Collision Risk Score">{zone.risk_score}</span>
            <RoundEvidenceChips compact maxVisible={4} onSelect={onEvidenceSelect} rounds={zone.evidence_rounds} />
          </div>
        ))}
      </section>

      <section className="intel-section">
        <div className="section-title-row">
          <h3>Green Exploit Lanes</h3>
          <span className="section-index" style={{ color: "#34d399" }}>
            {String(data.exploit_lanes.length).padStart(2, "0")}
          </span>
        </div>
        {data.exploit_lanes.map((lane, idx) => (
          <div
            className="zone-row spotlight-card"
            key={`${lane.site}-${idx}`}
            onMouseEnter={() => onSpotlightChange?.(lane.label)}
            onMouseLeave={() => onSpotlightChange?.(null)}
            style={{ borderLeftColor: "#10b981", background: "rgba(16, 185, 129, 0.06)" }}
          >
            <div>
              <strong>
                {lane.label}
                <span style={{ color: "#6ee7b7", marginLeft: 6, fontSize: 9 }}>
                  {Math.round(lane.defense_utility_share * 100)}% DEF UTIL
                </span>
              </strong>
              <span>{lane.recommendation}</span>
            </div>
            <span
              className="zone-count"
              style={{ borderColor: "rgba(16,185,129,0.5)", background: "rgba(16,185,129,0.16)", color: "#6ee7b7" }}
              title="Exploit Opportunity Score"
            >
              {lane.exploit_score}
            </span>
            {lane.evidence_rounds.length > 0 && (
              <RoundEvidenceChips compact maxVisible={4} onSelect={onEvidenceSelect} rounds={lane.evidence_rounds} />
            )}
          </div>
        ))}
      </section>

      <section className="intel-section">
        <div className="section-title-row">
          <h3>Win-Rate Swing Engine</h3>
          <span className="section-index">ΔPP</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {data.win_rate_swings.map((swing) => {
            const posPct = swing.positive.win_rate != null ? Math.round(swing.positive.win_rate * 100) : null;
            const negPct = swing.negative.win_rate != null ? Math.round(swing.negative.win_rate * 100) : null;
            return (
              <div
                key={swing.id}
                style={{
                  background: "rgba(8, 12, 22, 0.65)",
                  border: "1px solid rgba(148,163,184,0.16)",
                  padding: "7px 9px",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 5 }}>
                  <strong style={{ fontSize: 11, color: "#ece8e1" }}>{swing.title}</strong>
                  <span
                    style={{
                      fontSize: 10,
                      fontFamily: "var(--font-mono)",
                      fontWeight: 700,
                      color: swing.delta_pp == null ? "#94a3b8" : swing.delta_pp >= 0 ? "#38bdf8" : "#f59e0b",
                    }}
                  >
                    {swing.delta_pp == null ? "LOW N" : `${swing.delta_pp > 0 ? "+" : ""}${swing.delta_pp.toFixed(1)} pp`}
                  </span>
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 9.5 }}>
                  <div>
                    <div style={{ display: "flex", justifyContent: "space-between", color: "#cbd5e1", marginBottom: 2 }}>
                      <span>{swing.positive_label}</span>
                      <span style={{ fontFamily: "var(--font-mono)" }}>
                        {posPct == null ? "—" : `${posPct}%`} ({swing.positive.wins}/{swing.positive.rounds}R)
                      </span>
                    </div>
                    <div style={{ height: 4, background: "rgba(148,163,184,0.18)", overflow: "hidden" }}>
                      <div className="smooth-bar" style={{ width: `${posPct ?? 0}%`, height: "100%", background: "#00aeef" }} />
                    </div>
                  </div>
                  <div>
                    <div style={{ display: "flex", justifyContent: "space-between", color: "#94a3b8", marginBottom: 2 }}>
                      <span>{swing.negative_label}</span>
                      <span style={{ fontFamily: "var(--font-mono)" }}>
                        {negPct == null ? "—" : `${negPct}%`} ({swing.negative.wins}/{swing.negative.rounds}R)
                      </span>
                    </div>
                    <div style={{ height: 4, background: "rgba(148,163,184,0.18)", overflow: "hidden" }}>
                      <div className="smooth-bar" style={{ width: `${negPct ?? 0}%`, height: "100%", background: "#ff4655" }} />
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="intel-section last-section">
        <div className="section-title-row">
          <h3>15s Strike Windows</h3>
          <span className="section-index">CLK</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
          {data.strike_windows.map((win) => {
            const widthPct = Math.max(4, Math.round((win.defense_utility_casts / maxUtil) * 100));
            return (
              <div
                key={win.window}
                style={{
                  display: "grid",
                  gridTemplateColumns: "50px 1fr 78px",
                  alignItems: "center",
                  gap: 8,
                  fontSize: 10,
                  fontFamily: "var(--font-mono)",
                }}
              >
                <span style={{ color: win.is_optimal_strike ? "#34d399" : "#94a3b8", fontWeight: win.is_optimal_strike ? 700 : 400 }}>
                  {win.window}
                </span>
                <div style={{ height: 7, background: "rgba(148,163,184,0.15)", overflow: "hidden" }}>
                  <div
                    className="smooth-bar"
                    style={{
                      width: `${widthPct}%`,
                      height: "100%",
                      background: win.is_optimal_strike ? "#10b981" : "#00aeef",
                    }}
                  />
                </div>
                <span style={{ textAlign: "right", color: win.is_optimal_strike ? "#6ee7b7" : "#cbd5e1" }}>
                  {win.defense_utility_casts}U · {win.attack_kills}K{win.is_optimal_strike ? " ★" : ""}
                </span>
              </div>
            );
          })}
        </div>
      </section>
    </>
  );
}

function OperatorIntel({
  data,
  onEvidenceSelect,
  onSpotlightChange,
  riotAssets,
}: {
  data: OperatorProfile;
  onEvidenceSelect: (round: RoundEvidence) => void;
  onSpotlightChange?: (callout: string | null) => void;
  riotAssets: RiotAssetBundle | null;
}) {
  const siteBias = data.site_bias ?? [];

  return (
    <>
      <section className="intel-section">
        <div className="section-title-row">
          <h3>Sniper Arsenal</h3>
          <span className="section-index">01</span>
        </div>
        <div className="sniper-stat-grid">
          <div className="sniper-stat hot">
            <span>SNIPER KILLS</span>
            <strong>{data.sniper_rates.sniper_kills}</strong>
            <SampleLine matches={data.sniper_rates.sample_matches} rounds={data.sniper_rates.sample_rounds} />
          </div>
          <div className="sniper-stat">
            <span>SNIPER DEATHS</span>
            <strong>{data.sniper_rates.sniper_deaths}</strong>
            <SampleLine matches={data.sniper_rates.sample_matches} rounds={data.sniper_rates.sample_rounds} />
          </div>
        </div>
        <div className="weapon-splits">
          {data.weapon_splits.map((split) => {
            const weaponAsset = findWeaponAsset(riotAssets, split.weapon);
            const iconUrl = weaponAsset?.kill_stream_icon || weaponAsset?.display_icon;
            return (
              <div className="weapon-row" key={split.weapon}>
                {iconUrl ? (
                  <img
                    alt={split.weapon}
                    className="weapon-silhouette"
                    onError={(e) => {
                      e.currentTarget.style.visibility = "hidden";
                    }}
                    src={iconUrl}
                  />
                ) : (
                  <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#ff4655", justifySelf: "center" }} />
                )}
                <span className="weapon-name">{split.weapon}</span>
                <strong>{split.kills}<small>K</small> / {split.deaths}<small>D</small></strong>
                <span className="weapon-sample">{split.kill_rounds}/{split.sample_rounds}R</span>
              </div>
            );
          })}
        </div>
        <RoundEvidenceChips
          compact
          maxVisible={6}
          onSelect={onEvidenceSelect}
          rounds={data.sniper_rates.evidence_rounds}
        />
      </section>

      <section className="intel-section">
        <div className="section-title-row">
          <h3>Opening Duel Conversion</h3>
          <span className="section-index">02</span>
        </div>
        <div className="inline-metric">
          <strong>{data.opening_duels.win_rate == null ? "—" : `${(data.opening_duels.win_rate * 100).toFixed(0)}%`}</strong>
          <span>{data.opening_duels.opening_kills} opening kills / {data.opening_duels.opening_deaths} deaths</span>
        </div>
        <SampleLine matches={data.opening_duels.sample_matches} rounds={data.opening_duels.sample_rounds} />
        <RoundEvidenceChips
          compact
          maxVisible={6}
          onSelect={onEvidenceSelect}
          rounds={data.opening_duels.evidence_rounds}
        />
      </section>

      <section className="intel-section last-section">
        <div className="section-title-row">
          <h3>Danger-Zone Callouts</h3>
          <span className="section-index">{String(data.danger_zones.length).padStart(2, "0")}</span>
        </div>

        {siteBias.length > 0 && (
          <div style={{ marginBottom: 4 }}>
            <div
              style={{
                display: "flex",
                height: 6,
                overflow: "hidden",
                background: "rgba(148,163,184,0.16)",
                marginBottom: 5,
              }}
              title="Site distribution of sniper/team engagements"
            >
              {siteBias.map((entry) => (
                <span
                  className="smooth-bar"
                  key={entry.site}
                  style={{
                    width: `${Math.max(4, entry.share * 100)}%`,
                    background: SITE_COLORS[entry.site] ?? "#64748b",
                  }}
                />
              ))}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 9, fontSize: 10, fontFamily: "var(--font-mono)", color: "#cbd5e1" }}>
              {siteBias.map((entry) => (
                <span key={entry.site} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  <i style={{ width: 6, height: 6, background: SITE_COLORS[entry.site] ?? "#64748b", display: "inline-block" }} />
                  {entry.site.toUpperCase()} {Math.round(entry.share * 100)}% <small style={{ color: "#8b99af" }}>({entry.events})</small>
                </span>
              ))}
            </div>
          </div>
        )}

        {data.danger_zones.length === 0 ? (
          <p className="muted-copy">No sniper cluster met the calibrated density threshold.</p>
        ) : data.danger_zones.map((zone, index) => (
          <div
            className="zone-row spotlight-card"
            key={`${zone.map_name}-${zone.callout ?? zone.weapon_name}-${index}`}
            onMouseEnter={() => onSpotlightChange?.(zone.callout ?? null)}
            onMouseLeave={() => onSpotlightChange?.(null)}
          >
            <div>
              <strong>
                {zone.callout ?? `${zone.weapon_name ?? "Sniper"} lane`}
                <span style={{ color: "#94a3b8", marginLeft: 6, fontSize: 9, fontWeight: 600 }}>
                  {(zone.weapon_name ?? "SNIPER").toUpperCase()}
                </span>
                {zone.round_win_rate != null && (
                  <span style={{ color: "#38bdf8", marginLeft: 7, fontSize: 10 }}>
                    {Math.round(zone.round_win_rate * 100)}% WR
                  </span>
                )}
              </strong>
              <span>
                {zone.site ? `SITE ${zone.site} · ` : ""}{zone.cluster_rounds}/{zone.sample_rounds} rounds · {zone.cluster_matches}M
                {zone.small_sample_warning ? " · LOW N" : ""}
              </span>
            </div>
            <span className="zone-count">{zone.sample_count}K</span>
            <RoundEvidenceChips compact maxVisible={6} onSelect={onEvidenceSelect} rounds={zone.evidence_rounds} />
          </div>
        ))}
      </section>
    </>
  );
}

function UtilityIntel({
  data,
  onEvidenceSelect,
}: {
  data: UtilityProfile;
  onEvidenceSelect: (round: RoundEvidence) => void;
}) {
  const timing = data.timing_consistency;
  const cadence = timing.cadence;

  return (
    <>
      <section className="intel-section">
        <div className="section-title-row">
          <h3>Placement Confidence</h3>
          <span className="section-index">01</span>
        </div>
        <div className="placement-list">
          {data.placement_confidence_metrics.map((metric) => (
            <div className={`placement-row placement-${metric.placement_confidence}`} key={metric.placement_confidence}>
              <span className="placement-name">{metric.placement_confidence.replaceAll("_", " ")}</span>
              <strong>{metric.casts}</strong>
              <span>{metric.cast_rounds}/{metric.sample_rounds} rounds · {metric.sample_matches} matches</span>
              <RoundEvidenceChips compact maxVisible={6} onSelect={onEvidenceSelect} rounds={metric.evidence_rounds} />
            </div>
          ))}
        </div>
      </section>

      <section className="intel-section">
        <div className="section-title-row">
          <h3>Timing Cadence</h3>
          <span className="section-index">02</span>
        </div>
        <div className="cadence-grid">
          {(["early", "mid", "late"] as const).map((bucket) => (
            <div className="cadence-cell" key={bucket}>
              <span>{bucket.toUpperCase()}</span>
              <strong>{cadence[bucket].casts}</strong>
              <small>{cadence[bucket].cast_rounds}/{cadence[bucket].sample_rounds}R · {cadence[bucket].sample_matches}M</small>
            </div>
          ))}
        </div>
        <div className="timing-summary">
          <span>MEDIAN CAST</span>
          <strong>{timing.median_round_clock_seconds == null ? "—" : `${timing.median_round_clock_seconds.toFixed(1)}s`}</strong>
          <span>IQR {timing.iqr_spread_seconds == null ? "—" : `${timing.iqr_spread_seconds.toFixed(1)}s`}</span>
        </div>
        <SampleLine matches={timing.sample_matches} rounds={timing.sample_rounds} />
      </section>

      <section className="intel-section last-section">
        <div className="section-title-row">
          <h3>Exploitable Gaps</h3>
          <span className="section-index">03</span>
        </div>
        <div className="gap-summary">
          <strong>{timing.exploitable_timing_gap_metric.gaps}</strong>
          <span>gaps · {timing.exploitable_timing_gap_metric.gap_rounds}/{timing.exploitable_timing_gap_metric.sample_rounds}R</span>
        </div>
        {timing.exploitable_timing_gaps.length === 0 ? (
          <p className="muted-copy">No timing gap exceeded the backend threshold.</p>
        ) : timing.exploitable_timing_gaps.slice(0, 5).map((gap, index) => (
          <button
            className="gap-row"
            key={`${gap.series_id}-${gap.map_name}-${gap.round_number}-${index}`}
            onClick={() => onEvidenceSelect(gap)}
            type="button"
          >
            <span className="gap-duration">+{gap.duration_seconds.toFixed(1)}s</span>
            <span>{gap.map_name} · R{gap.round_number}</span>
            <span>{gap.from_clock_seconds.toFixed(0)}→{gap.to_clock_seconds.toFixed(0)}s</span>
          </button>
        ))}
      </section>
    </>
  );
}

function CoachIntel({
  data,
  onEvidenceSelect,
  riotAssets,
}: {
  data: CoachBrief;
  onEvidenceSelect: (round: RoundEvidence) => void;
  riotAssets: RiotAssetBundle | null;
}) {
  return (
    <>
      <section className="intel-section brief-topline">
        <div>
          <span className="control-label">SCOUT BRIEF</span>
          <strong>{data.team} · {data.map_name}</strong>
        </div>
        <button className="print-button" onClick={() => window.dispatchEvent(new CustomEvent("aegis-export-stage-pdf"))} type="button">
          EXPORT PDF
        </button>
      </section>

      {data.top_utility_habits.length > 0 && (
        <section className="intel-section">
          <UtilityPhaseMatrix
            mapName={"Ascent"}
            teamName={"Cloud9"}
            utilityData={data}
          />
          <div className="section-title-row">
            <h3>Signature Utility Habits</h3>
            <span className="section-index">KIT</span>
          </div>
          <div style={{ display: "grid", gap: 4 }}>
            {data.top_utility_habits.slice(0, 4).map((habit, idx) => {
              const agentAsset = findAgentAsset(riotAssets, habit.agent);
              const abilityAsset = findAbilityAsset(riotAssets, habit.agent, habit.ability_name);
              return (
                <div className="utility-habit-card" key={`${habit.agent}-${habit.ability_name}-${idx}`}>
                  {agentAsset?.display_icon ? (
                    <img
                      alt={habit.agent ?? resolveAbilityCatalog(habit.ability_name).agentName}
                      src={agentAsset.display_icon}
                      style={{ width: 26, height: 26, borderRadius: 3, border: `1px solid ${agentAsset.accent_color}` }}
                    />
                  ) : (
                    <span style={{ fontSize: 9, color: "#94a3b8" }}>{(habit.agent ?? "?").slice(0, 2).toUpperCase()}</span>
                  )}
                  {abilityAsset?.display_icon ? (
                    <img
                      alt={habit.ability_name}
                      src={abilityAsset.display_icon}
                      style={{ width: 20, height: 20, objectFit: "contain" }}
                    />
                  ) : (
                    <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#00aeef" }} />
                  )}
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 11, fontWeight: 600, color: "#ece8e1", textTransform: "capitalize" }}>
                      {habit.ability_name.replaceAll("-", " ")}
                    </div>
                    <div style={{ fontSize: 8.5, color: "#8b99af", fontFamily: "var(--font-mono)" }}>
                      {habit.agent ?? resolveAbilityCatalog(habit.ability_name).agentName} · {habit.cast_rounds}/{habit.sample_rounds}R
                    </div>
                  </div>
                  <strong style={{ fontFamily: "var(--font-display)", fontSize: 19, color: "#38bdf8" }}>
                    {habit.casts}
                  </strong>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <section className="intel-section">
        <div className="section-title-row">
          <h3>Counter-Strategies</h3>
          <span className="section-index">{String(data.counter_strats.length).padStart(2, "0")}</span>
        </div>
        {data.counter_strats.map((strat, index) => (
          <article className="counter-strat" key={`${strat.recommendation}-${index}`}>
            <div className="counter-number">0{index + 1}</div>
            <div className="counter-content">
              <p>{strat.recommendation}</p>
              <div className="counter-evidence-stat">
                <strong>{strat.supporting_stat.k_over_n_rounds}</strong>
                <span>rounds · {strat.supporting_stat.sample_matches} matches</span>
                {strat.supporting_stat.small_sample_warning && <i>LOW N</i>}
              </div>
              <RoundEvidenceChips
                compact
                maxVisible={6}
                onSelect={onEvidenceSelect}
                rounds={strat.evidence_rounds}
              />
              <div className="invalidation-block">
                <span>INVALIDATION CONDITION</span>
                <p>{strat.invalidation_condition}</p>
              </div>
            </div>
          </article>
        ))}
      </section>

      <section className="intel-section last-section">
        <div className="section-title-row">
          <h3>Economy Vulnerability</h3>
          <span className="section-index">BUY</span>
        </div>
        {data.economy_vulnerabilities.length === 0 ? (
          <p className="muted-copy">No labeled economy outcomes in this sample.</p>
        ) : data.economy_vulnerabilities.map((row) => (
          <div className="economy-row" key={row.economy_tier}>
            <span>{row.economy_tier.toUpperCase()}</span>
            <strong>{row.win_rate == null ? "—" : `${(row.win_rate * 100).toFixed(0)}%`}</strong>
            <small>{row.rounds_won}/{row.rounds_decided}R · {row.sample_matches}M</small>
            <RoundEvidenceChips compact maxVisible={6} onSelect={onEvidenceSelect} rounds={row.evidence_rounds} />
          </div>
        ))}
      </section>
    </>
  );
}
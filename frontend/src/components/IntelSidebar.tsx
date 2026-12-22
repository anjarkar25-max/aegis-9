"use client";

import type {
  CoachBrief,
  ConfidenceLabel,
  FeaturedMatchup,
  MatchupCollision,
  OperatorProfile,
  RoundEvidence,
  UtilityProfile,
} from "@/lib/api";
import RoundEvidenceChips from "@/components/RoundEvidence";

export type IntelTab = "operator" | "utility" | "brief" | "matchup";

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
}

const SITE_COLORS: Record<string, string> = {
  A: "#EF4444",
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
      <span className="sample-divider">/</span>
      <span className="sample-count">{matches} MATCHES</span>
      <span className={confidenceClass(confidence)}>{confidence.replace("_", " ")}</span>
    </div>
  );
}

function SampleLine({ rounds, matches }: { rounds: number; matches: number }) {
  return <span className="sample-line">N={rounds} rounds · {matches} matches</span>;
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
}: IntelSidebarProps) {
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
        {loading && <span className="loading-pulse">SYNCING</span>}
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
          3D UTILITY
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
          style={opponentTeam && activeTab !== "matchup" ? { color: "#6EE7B7" } : undefined}
          type="button"
        >
          MATCHUP{opponentTeam ? " ●" : ""}
        </button>
      </div>

      {currentSample && (
        <div className="intel-sample-wrap">
          <SampleBadge
            confidence={currentSample.confidence}
            matches={currentSample.matches}
            rounds={currentSample.rounds}
          />
          {currentSample.singleMatchSpike && (
            <div className="spike-warning" role="status">
              <span className="warning-icon">!</span>
              <div>
                <strong>SINGLE-MATCH SPIKE</strong>
                <p>This signal comes from one match. Treat it as a lead, not a stable tendency.</p>
              </div>
            </div>
          )}
          {currentSample.confidence === "low_sample" && !currentSample.singleMatchSpike && (
            <div className="small-sample-note">SMALL SAMPLE · VALIDATE BEFORE COMMITTING TO THE READ</div>
          )}
        </div>
      )}

      {error && <div className="intel-error" role="alert">{error}</div>}

      <div className="intel-content">
        {activeTab === "operator" && operatorData && (
          <OperatorIntel data={operatorData} onEvidenceSelect={onEvidenceSelect} onSpotlightChange={onSpotlightChange} />
        )}
        {activeTab === "utility" && utilityData && (
          <UtilityIntel data={utilityData} onEvidenceSelect={onEvidenceSelect} />
        )}
        {activeTab === "brief" && briefData && (
          <CoachIntel data={briefData} onEvidenceSelect={onEvidenceSelect} />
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
                <p className="print-proof">
                  Evidence: {strat.supporting_stat.k_over_n_rounds} rounds · {strat.supporting_stat.sample_matches} matches
                  {strat.supporting_stat.small_sample_warning ? " · SMALL SAMPLE" : ""}
                </p>
                <p><strong>Invalidation condition:</strong> {strat.invalidation_condition}</p>
                <div className="print-rounds">
                  <strong>Proof rounds:</strong>
                  <RoundEvidenceChips
                    compact
                    disableCollapse
                    onSelect={onEvidenceSelect}
                    rounds={strat.evidence_rounds}
                  />
                </div>
              </div>
            </article>
          ))}
          <footer className="print-footer">
            STRATOS DETERMINISTIC TELEMETRY · {briefData.sample_rounds} ROUNDS / {briefData.sample_matches} MATCHES
          </footer>
        </div>
      )}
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
}: {
  data: MatchupCollision | null;
  opponentTeam: string;
  featuredMatchups: FeaturedMatchup[];
  loading: boolean;
  onSelectMatchup: (matchup: FeaturedMatchup) => void;
  onEvidenceSelect: (round: RoundEvidence) => void;
  onSpotlightChange?: (callout: string | null) => void;
  onSpotlightChange?: (callout: string | null) => void;
}) {
  if (!opponentTeam) {
    return (
      <section className="intel-section last-section">
        <div className="section-title-row">
          <h3>Launch Head-to-Head Collision</h3>
          <span className="section-index">VCT</span>
        </div>
        <p className="muted-copy" style={{ marginBottom: 12 }}>
          Pick a <strong>VS OPPONENT</strong> in the Command Bar or launch a top ingested VCT matchup below to plot Red Collision Zones, Green Exploit Lanes, and Win-Rate Swings.
        </p>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {featuredMatchups.slice(0, 8).map((item, idx) => (
            <button
              className="gap-row"
              key={`${item.map_name}-${item.attack_team}-${item.defense_team}-${idx}`}
              onClick={() => onSelectMatchup(item)}
              style={{ justifyContent: "space-between", textAlign: "left" }}
              type="button"
            >
              <span style={{ color: "#38BDF8", fontWeight: 700 }}>{item.map_name.toUpperCase()}</span>
              <span style={{ color: "#F8FAFC" }}>{item.attack_team} <small style={{ color: "#94A3B8" }}>vs</small> {item.defense_team}</span>
              <span style={{ color: "#10B981", fontWeight: 700 }}>{item.rounds}R</span>
            </button>
          ))}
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
              {data.head_to_head.attack_wins}W / {data.head_to_head.defense_wins}L · {data.head_to_head.matches}M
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
      </section>

      <section className="intel-section">
        <div className="section-title-row">
          <h3>Red Collision Zones</h3>
          <span className="section-index" style={{ color: "#F87171" }}>
            {String(data.collision_zones.length).padStart(2, "0")}
          </span>
        </div>
        {data.collision_zones.length === 0 ? (
          <p className="muted-copy">No high-density attack-vs-defense lane collisions detected on this map.</p>
        ) : data.collision_zones.slice(0, 4).map((zone, idx) => (
          <div
            className="zone-row spotlight-card"`n            key={`${zone.callout}-${idx}`}`n            onMouseEnter={() => onSpotlightChange?.(zone.callout)}`n            onMouseLeave={() => onSpotlightChange?.(null)}
            style={{ borderLeft: "2px solid #EF4444", paddingLeft: 8 }}
          >
            <div>
              <strong>
                {zone.callout}
                <span style={{ color: "#94A3B8", marginLeft: 6, fontSize: 10 }}>
                  {zone.weapon_name.toUpperCase()}
                </span>
              </strong>
              <span>{zone.counter_call}</span>
            </div>
            <span
              className="zone-count"
              style={{ background: "rgba(239,68,68,0.18)", color: "#FCA5A5", borderColor: "rgba(239,68,68,0.45)" }}
              title="Collision Risk Score"
            >
              {zone.risk_score}
            </span>
            <RoundEvidenceChips compact maxVisible={4} onSelect={onEvidenceSelect} rounds={zone.evidence_rounds} />
          </div>
        ))}
      </section>

      <section className="intel-section">
        <div className="section-title-row">
          <h3>Green Exploit Lanes</h3>
          <span className="section-index" style={{ color: "#34D399" }}>
            {String(data.exploit_lanes.length).padStart(2, "0")}
          </span>
        </div>
        {data.exploit_lanes.map((lane, idx) => (
          <div
            className="zone-row spotlight-card"`n            key={`${lane.site}-${idx}`}`n            onMouseEnter={() => onSpotlightChange?.(lane.label)}`n            onMouseLeave={() => onSpotlightChange?.(null)}
            style={{ borderLeft: "2px solid #10B981", paddingLeft: 8 }}
          >
            <div>
              <strong>
                {lane.label}
                <span style={{ color: "#6EE7B7", marginLeft: 6, fontSize: 10 }}>
                  {Math.round(lane.defense_utility_share * 100)}% DEF UTIL
                </span>
              </strong>
              <span>{lane.recommendation}</span>
            </div>
            <span
              className="zone-count"
              style={{ background: "rgba(16,185,129,0.18)", color: "#6EE7B7", borderColor: "rgba(16,185,129,0.45)" }}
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
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {data.win_rate_swings.map((swing) => {
            const posPct = swing.positive.win_rate != null ? Math.round(swing.positive.win_rate * 100) : null;
            const negPct = swing.negative.win_rate != null ? Math.round(swing.negative.win_rate * 100) : null;
            return (
              <div
                key={swing.id}
                style={{
                  background: "rgba(15, 23, 42, 0.55)",
                  border: "1px solid rgba(148,163,184,0.16)",
                  borderRadius: 6,
                  padding: "8px 10px",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                  <strong style={{ fontSize: 12, color: "#F8FAFC" }}>{swing.title}</strong>
                  <span
                    style={{
                      fontSize: 11,
                      fontFamily: "ui-monospace, monospace",
                      fontWeight: 700,
                      color: swing.delta_pp == null ? "#94A3B8" : swing.delta_pp >= 0 ? "#38BDF8" : "#F59E0B",
                    }}
                  >
                    {swing.delta_pp == null ? "INSUFFICIENT N" : `${swing.delta_pp > 0 ? "+" : ""}${swing.delta_pp.toFixed(1)} pp`}
                  </span>
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: 11 }}>
                  <div>
                    <div style={{ display: "flex", justifyContent: "space-between", color: "#CBD5E1", marginBottom: 2 }}>
                      <span>{swing.positive_label}</span>
                      <span style={{ fontFamily: "ui-monospace, monospace" }}>
                        {posPct == null ? "—" : `${posPct}%`} ({swing.positive.wins}/{swing.positive.rounds}R)
                      </span>
                    </div>
                    <div style={{ height: 4, borderRadius: 99, background: "rgba(148,163,184,0.18)", overflow: "hidden" }}>
                      <div className="smooth-bar" style={{ width: `${posPct ?? 0}%`, height: "100%", background: "#00AEEF" }} />
                    </div>
                  </div>
                  <div>
                    <div style={{ display: "flex", justifyContent: "space-between", color: "#94A3B8", marginBottom: 2 }}>
                      <span>{swing.negative_label}</span>
                      <span style={{ fontFamily: "ui-monospace, monospace" }}>
                        {negPct == null ? "—" : `${negPct}%`} ({swing.negative.wins}/{swing.negative.rounds}R)
                      </span>
                    </div>
                    <div style={{ height: 4, borderRadius: 99, background: "rgba(148,163,184,0.18)", overflow: "hidden" }}>
                      <div className="smooth-bar" style={{ width: `${negPct ?? 0}%`, height: "100%", background: "#EF4444" }} />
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
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {data.strike_windows.map((win) => {
            const widthPct = Math.max(4, Math.round((win.defense_utility_casts / maxUtil) * 100));
            return (
              <div
                key={win.window}
                style={{
                  display: "grid",
                  gridTemplateColumns: "52px 1fr 78px",
                  alignItems: "center",
                  gap: 8,
                  fontSize: 11,
                  fontFamily: "ui-monospace, monospace",
                }}
              >
                <span style={{ color: win.is_optimal_strike ? "#34D399" : "#94A3B8", fontWeight: win.is_optimal_strike ? 700 : 400 }}>
                  {win.window}
                </span>
                <div style={{ height: 8, borderRadius: 4, background: "rgba(148,163,184,0.15)", overflow: "hidden" }}>
                  <div
                    style={{
                      width: `${widthPct}%`, height: "100%", transition: "width 420ms cubic-bezier(0.22, 1, 0.36, 1)",
                      background: win.is_optimal_strike ? "#10B981" : "#38BDF8",
                    }}
                  />
                </div>
                <span style={{ textAlign: "right", color: win.is_optimal_strike ? "#6EE7B7" : "#CBD5E1" }}>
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
}: {
  data: OperatorProfile;
  onEvidenceSelect: (round: RoundEvidence) => void;
  onSpotlightChange?: (callout: string | null) => void;
}) {
  const siteBias = data.site_bias ?? [];

  return (
    <>
      <section className="intel-section">
        <div className="section-title-row">
          <h3>Sniper profile</h3>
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
          {data.weapon_splits.map((split) => (
            <div className="weapon-row" key={split.weapon}>
              <span
                className="weapon-mark"
                style={{
                  backgroundColor: split.weapon.toLowerCase() === "marshal"
                    ? "#F59E0B"
                    : split.weapon.toLowerCase() === "outlaw"
                      ? "#FB7185"
                      : "#EF4444",
                }}
              />
              <span className="weapon-name">{split.weapon}</span>
              <strong>{split.kills}<small> K</small> / {split.deaths}<small> D</small></strong>
              <span className="weapon-sample">{split.kill_rounds}/{split.sample_rounds} R · {split.sample_matches} M</span>
            </div>
          ))}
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
          <h3>Opening duel conversion</h3>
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
          <h3>Danger-zone callouts</h3>
          <span className="section-index">{String(data.danger_zones.length).padStart(2, "0")}</span>
        </div>

        {siteBias.length > 0 && (
          <div style={{ marginBottom: 12 }}>
            <div
              style={{
                display: "flex",
                height: 6,
                borderRadius: 999,
                overflow: "hidden",
                background: "rgba(148,163,184,0.16)",
                marginBottom: 6,
              }}
              title="Site distribution of sniper/team engagements"
            >
              {siteBias.map((entry) => (
                <span
                  key={entry.site}
                  style={{
                    width: `${Math.max(4, entry.share * 100)}%`,
                    background: SITE_COLORS[entry.site] ?? "#64748B",
                  }}
                />
              ))}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 10, fontSize: 11, fontFamily: "ui-monospace, monospace", color: "#CBD5E1" }}>
              {siteBias.map((entry) => (
                <span key={entry.site} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  <i style={{ width: 6, height: 6, borderRadius: "999px", background: SITE_COLORS[entry.site] ?? "#64748B", display: "inline-block" }} />
                  {entry.site.toUpperCase()} {Math.round(entry.share * 100)}% <small style={{ color: "#94A3B8" }}>({entry.events})</small>
                </span>
              ))}
            </div>
          </div>
        )}

        {data.danger_zones.length === 0 ? (
          <p className="muted-copy">No sniper cluster met the calibrated density threshold.</p>
        ) : data.danger_zones.map((zone, index) => (
          <div className="zone-row spotlight-card" key={`${zone.map_name}-${zone.callout ?? zone.weapon_name}-${index}`} onMouseEnter={() => onSpotlightChange?.(zone.callout ?? null)} onMouseLeave={() => onSpotlightChange?.(null)}>
            <div>
              <strong>
                {zone.callout ?? `${zone.weapon_name ?? "Sniper"} lane`}
                <span style={{ color: "#94A3B8", marginLeft: 6, fontSize: 10, fontWeight: 600 }}>
                  {(zone.weapon_name ?? "SNIPER").toUpperCase()}
                </span>
                {zone.round_win_rate != null && (
                  <span style={{ color: "#38BDF8", marginLeft: 8, fontSize: 11 }}>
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
  onSpotlightChange?: (callout: string | null) => void;
}) {
  const timing = data.timing_consistency;
  const cadence = timing.cadence;

  return (
    <>
      <section className="intel-section">
        <div className="section-title-row">
          <h3>Placement confidence</h3>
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
          <h3>Timing cadence</h3>
          <span className="section-index">02</span>
        </div>
        <div className="cadence-grid">
          {(["early", "mid", "late"] as const).map((bucket) => (
            <div className="cadence-cell" key={bucket}>
              <span>{bucket.toUpperCase()}</span>
              <strong>{cadence[bucket].casts}</strong>
              <small>{cadence[bucket].cast_rounds}/{cadence[bucket].sample_rounds} R · {cadence[bucket].sample_matches} M</small>
            </div>
          ))}
        </div>
        <div className="timing-summary">
          <span>MEDIAN CAST CLOCK</span>
          <strong>{timing.median_round_clock_seconds == null ? "—" : `${timing.median_round_clock_seconds.toFixed(1)}s`}</strong>
          <span>IQR {timing.iqr_spread_seconds == null ? "—" : `${timing.iqr_spread_seconds.toFixed(1)}s`}</span>
        </div>
        <SampleLine matches={timing.sample_matches} rounds={timing.sample_rounds} />
      </section>

      <section className="intel-section last-section">
        <div className="section-title-row">
          <h3>Exploitable gaps</h3>
          <span className="section-index">03</span>
        </div>
        <div className="gap-summary">
          <strong>{timing.exploitable_timing_gap_metric.gaps}</strong>
          <span>identified gaps · {timing.exploitable_timing_gap_metric.gap_rounds}/{timing.exploitable_timing_gap_metric.sample_rounds} rounds</span>
        </div>
        <SampleLine
          matches={timing.exploitable_timing_gap_metric.sample_matches}
          rounds={timing.exploitable_timing_gap_metric.sample_rounds}
        />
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
            <span>{gap.from_clock_seconds.toFixed(0)} → {gap.to_clock_seconds.toFixed(0)}s</span>
          </button>
        ))}
      </section>
    </>
  );
}

function CoachIntel({
  data,
  onEvidenceSelect,
}: {
  data: CoachBrief;
  onEvidenceSelect: (round: RoundEvidence) => void;
  onSpotlightChange?: (callout: string | null) => void;
}) {
  return (
    <>
      <section className="intel-section brief-topline">
        <div>
          <span className="control-label">MATCHUP / MAP</span>
          <strong>{data.team} · {data.map_name}</strong>
        </div>
        <button className="print-button" onClick={() => window.print()} type="button">
          PRINT / EXPORT BRIEF
        </button>
      </section>

      <section className="intel-section">
        <div className="section-title-row">
          <h3>Counter-strategies</h3>
          <span className="section-index">{String(data.counter_strats.length).padStart(2, "0")}</span>
        </div>
        {data.counter_strats.map((strat, index) => (
          <article className="counter-strat" key={`${strat.recommendation}-${index}`}>
            <div className="counter-number">{String(index + 1).padStart(2, "0")}</div>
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

      <section className="intel-section">
        <div className="section-title-row">
          <h3>Economy vulnerability</h3>
          <span className="section-index">BUY</span>
        </div>
        {data.economy_vulnerabilities.length === 0 ? (
          <p className="muted-copy">No labeled economy outcomes in this sample.</p>
        ) : data.economy_vulnerabilities.map((row) => (
          <div className="economy-row" key={row.economy_tier}>
            <span>{row.economy_tier.toUpperCase()}</span>
            <strong>{row.win_rate == null ? "—" : `${(row.win_rate * 100).toFixed(0)}%`}</strong>
            <small>{row.rounds_won}/{row.rounds_decided} rounds · {row.sample_matches} matches</small>
            <RoundEvidenceChips compact maxVisible={6} onSelect={onEvidenceSelect} rounds={row.evidence_rounds} />
          </div>
        ))}
      </section>

      <section className="intel-section last-section">
        <div className="section-title-row">
          <h3>Brief proof index</h3>
          <span className="section-index">ALL</span>
        </div>
        <RoundEvidenceChips maxVisible={12} onSelect={onEvidenceSelect} rounds={data.evidence_rounds} />
      </section>
    </>
  );
}
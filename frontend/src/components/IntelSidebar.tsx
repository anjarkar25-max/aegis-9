"use client";

import { useState } from "react";
import type {
  CoachBrief,
  ConfidenceLabel,
  OperatorProfile,
  RoundEvidence,
  UtilityProfile,
} from "@/lib/api";
import RoundEvidenceChips from "@/components/RoundEvidence";

type IntelTab = "operator" | "utility" | "brief";

interface IntelSidebarProps {
  operatorData: OperatorProfile | null;
  utilityData: UtilityProfile | null;
  briefData: CoachBrief | null;
  loading: boolean;
  error: string | null;
  onEvidenceSelect: (round: RoundEvidence) => void;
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
  operatorData,
  utilityData,
  briefData,
  loading,
  error,
  onEvidenceSelect,
}: IntelSidebarProps) {
  const [activeTab, setActiveTab] = useState<IntelTab>("operator");
  const activeProfile = activeTab === "operator"
    ? operatorData
    : activeTab === "utility"
      ? utilityData
      : briefData;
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
          onClick={() => setActiveTab("operator")}
          role="tab"
          type="button"
        >
          OPERATOR
        </button>
        <button
          aria-selected={activeTab === "utility"}
          className={activeTab === "utility" ? "intel-tab active" : "intel-tab"}
          onClick={() => setActiveTab("utility")}
          role="tab"
          type="button"
        >
          3D UTILITY
        </button>
        <button
          aria-selected={activeTab === "brief"}
          className={activeTab === "brief" ? "intel-tab active" : "intel-tab"}
          onClick={() => setActiveTab("brief")}
          role="tab"
          type="button"
        >
          COACH BRIEF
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
          <OperatorIntel data={operatorData} onEvidenceSelect={onEvidenceSelect} />
        )}
        {activeTab === "utility" && utilityData && (
          <UtilityIntel data={utilityData} onEvidenceSelect={onEvidenceSelect} />
        )}
        {activeTab === "brief" && briefData && (
          <CoachIntel data={briefData} onEvidenceSelect={onEvidenceSelect} />
        )}
        {!activeProfile && !error && (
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

function OperatorIntel({
  data,
  onEvidenceSelect,
}: {
  data: OperatorProfile;
  onEvidenceSelect: (round: RoundEvidence) => void;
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
          <div className="zone-row" key={`${zone.map_name}-${zone.callout ?? zone.weapon_name}-${index}`}>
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
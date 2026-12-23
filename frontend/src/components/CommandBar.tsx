"use client";

import { useState, type FormEvent } from "react";
import {
  postCopilotQuery,
  type ClockBucket,
  type CopilotResponse,
  type EconomyTier,
  type MapInfo,
  type RoundEvidence,
  type SideFilter,
} from "@/lib/api";
import RoundEvidenceChips from "@/components/RoundEvidence";

interface CommandBarProps {
  teams: string[];
  maps: MapInfo[];
  ingestedMapRounds: Record<string, number>;
  selectedTeam: string;
  opponentTeam: string;
  selectedMap: string;
  side: SideFilter;
  economyTier: EconomyTier;
  clockBucket: ClockBucket;
  apiConnected: boolean;
  onTeamChange: (team: string) => void;
  onOpponentChange: (team: string) => void;
  onSwapTeams: () => void;
  onMapChange: (mapName: string) => void;
  onSideChange: (side: SideFilter) => void;
  onEconomyChange: (tier: EconomyTier) => void;
  onClockChange: (bucket: ClockBucket) => void;
  onEvidenceSelect: (round: RoundEvidence) => void;
}

function orderedTeams(teams: string[]) {
  return [...teams].sort((a, b) => {
    const priority = (name: string) =>
      name.toLowerCase() === "cloud9"
        ? 0
        : name.toLowerCase() === "cloud9 gc"
          ? 1
          : 2;
    return priority(a) - priority(b) || a.localeCompare(b);
  });
}

function copilotSampleLabel(result: CopilotResponse) {
  const numerator = result.top_player?.kill_rounds ??
    result.metrics?.cast_rounds ??
    result.metrics?.kill_rounds;
  if (numerator === undefined) {
    return `${result.sample_rounds}R · ${result.sample_matches}M`;
  }
  return `${numerator}/${result.sample_rounds}R · ${result.sample_matches}M`;
}

export default function CommandBar({
  teams,
  maps,
  ingestedMapRounds,
  selectedTeam,
  opponentTeam,
  selectedMap,
  side,
  economyTier,
  clockBucket,
  apiConnected,
  onTeamChange,
  onOpponentChange,
  onSwapTeams,
  onMapChange,
  onSideChange,
  onEconomyChange,
  onClockChange,
  onEvidenceSelect,
}: CommandBarProps) {
  const [question, setQuestion] = useState("");
  const [copilotResult, setCopilotResult] = useState<CopilotResponse | null>(null);
  const [copilotError, setCopilotError] = useState<string | null>(null);
  const [isAsking, setIsAsking] = useState(false);

  const sortedTeams = orderedTeams(teams);
  const opponentOptions = sortedTeams.filter(
    (team) => team.toLowerCase() !== selectedTeam.toLowerCase(),
  );

  const ingestedList = maps
    .filter((map) => (ingestedMapRounds[map.name] ?? 0) > 0)
    .sort((a, b) => (ingestedMapRounds[b.name] ?? 0) - (ingestedMapRounds[a.name] ?? 0) || a.name.localeCompare(b.name));
  const emptyList = maps
    .filter((map) => (ingestedMapRounds[map.name] ?? 0) === 0)
    .sort((a, b) => a.name.localeCompare(b.name));

  async function askCopilot(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!question.trim() || !selectedTeam || !selectedMap) return;

    setIsAsking(true);
    setCopilotError(null);
    setCopilotResult(null);
    try {
      const result = await postCopilotQuery({
        question: question.trim(),
        team: selectedTeam,
        map_name: selectedMap,
      });
      setCopilotResult(result);
    } catch (error) {
      setCopilotError(
        error instanceof Error ? error.message : "Copilot request failed.",
      );
    } finally {
      setIsAsking(false);
    }
  }

  return (
    <section className="command-shell" aria-label="War room command bar">
      <div className="command-rail">
        <label className="filter-control team-control">
          <span className="control-label">{opponentTeam ? "ATTACK TEAM" : "TEAM"}</span>
          <select
            aria-label="Team selector"
            onChange={(event) => onTeamChange(event.target.value)}
            value={selectedTeam}
          >
            {sortedTeams.map((team) => (
              <option key={team} value={team}>
                {team === "Cloud9" || team === "Cloud9 GC" ? `★ ${team}` : team}
              </option>
            ))}
            {teams.length === 0 && <option value="">Awaiting team index</option>}
          </select>
        </label>

        <div style={{ display: "flex", alignItems: "flex-end", gap: 4 }}>
          <label className="filter-control team-control">
            <span className="control-label" style={opponentTeam ? { color: "#ff707d" } : undefined}>
              {opponentTeam ? "VS DEFENSE" : "VS OPPONENT"}
            </span>
            <select
              aria-label="Opponent team for Head-to-Head Collision Matrix"
              onChange={(event) => onOpponentChange(event.target.value)}
              value={opponentTeam}
            >
              <option value="">SOLO SCOUT</option>
              {opponentOptions.map((team) => (
                <option key={team} value={team}>
                  VS {team === "Cloud9" || team === "Cloud9 GC" ? `★ ${team}` : team}
                </option>
              ))}
            </select>
          </label>
          {opponentTeam && (
            <button
              className="swap-btn"
              onClick={onSwapTeams}
              title="Swap Attack and Defense teams"
              type="button"
            >
              ⇄
            </button>
          )}
        </div>

        <label className="filter-control map-control">
          <span className="control-label">MAP</span>
          <select
            aria-label="Map selector"
            onChange={(event) => onMapChange(event.target.value)}
            value={selectedMap}
          >
            {ingestedList.length > 0 && (
              <optgroup label="INGESTED TELEMETRY">
                {ingestedList.map((map) => (
                  <option key={map.name} value={map.name}>
                    {map.name} · {ingestedMapRounds[map.name]}R
                  </option>
                ))}
              </optgroup>
            )}
            {emptyList.length > 0 && (
              <optgroup label={ingestedList.length > 0 ? "NO INGESTED DATA" : "MAPS"}>
                {emptyList.map((map) => (
                  <option key={map.name} value={map.name}>
                    {map.name}{ingestedList.length > 0 ? " (0R)" : ""}
                  </option>
                ))}
              </optgroup>
            )}
            {maps.length === 0 && <option value="">Awaiting map index</option>}
          </select>
        </label>

        <fieldset className="segmented-filter">
          <legend className="control-label">SIDE</legend>
          {(["all", "attack", "defense"] as const).map((value) => (
            <button
              aria-pressed={side === value}
              className={side === value ? "segment active" : "segment"}
              key={value}
              onClick={() => onSideChange(value)}
              type="button"
            >
              {value === "all" ? "ALL" : value === "attack" ? "ATK" : "DEF"}
            </button>
          ))}
        </fieldset>

        <label className="filter-control compact-control">
          <span className="control-label">ECONOMY</span>
          <select
            aria-label="Economy tier filter"
            onChange={(event) => onEconomyChange(event.target.value as EconomyTier)}
            value={economyTier}
          >
            <option value="all">ALL TIERS</option>
            <option value="full">FULL BUY</option>
            <option value="half">HALF BUY</option>
            <option value="force">FORCE</option>
            <option value="eco">ECO</option>
          </select>
        </label>

        <label className="filter-control clock-control">
          <span className="control-label">CLOCK</span>
          <select
            aria-label="Clock bucket filter"
            onChange={(event) => onClockChange(event.target.value as ClockBucket)}
            value={clockBucket}
          >
            <option value="all">ALL WINDOWS</option>
            <option value="early">0–30S</option>
            <option value="mid">30–70S</option>
            <option value="late">70S+</option>
          </select>
        </label>

        <form className="copilot-inline-form" onSubmit={askCopilot}>
          <span className="copilot-mark" aria-hidden="true">COACH //</span>
          <label className="sr-only" htmlFor="copilot-question">
            Ask a deterministic scouting question
          </label>
          <input
            autoComplete="off"
            id="copilot-question"
            onChange={(event) => setQuestion(event.target.value)}
            placeholder="Who is the top Operator player?"
            value={question}
          />
          <button className="copilot-submit" disabled={isAsking || !apiConnected} type="submit">
            {isAsking ? "…" : "RUN ↗"}
          </button>
        </form>
      </div>

      {copilotError && <p className="copilot-error" role="alert">{copilotError}</p>}
      {copilotResult && (
        <div className="copilot-answer" aria-live="polite">
          <div className="answer-copy">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <span className="answer-label">
                {copilotResult.status === "answered" ? "DETERMINISTIC RESULT" : "NO MATCHING QUERY"}
              </span>
              <button
                className="layer-toggle"
                onClick={() => setCopilotResult(null)}
                style={{ padding: "0 4px" }}
                title="Dismiss copilot result"
                type="button"
              >
                ✕
              </button>
            </div>
            <p>{copilotResult.answer}</p>
            <div className="answer-meta">
              <span>{copilotSampleLabel(copilotResult)}</span>
              <span className={`confidence-tag confidence-${copilotResult.confidence_label}`}>
                {copilotResult.confidence_label.replace("_", " ")}
              </span>
              {copilotResult.single_match_spike && <span className="warning-inline">SINGLE-MATCH SPIKE</span>}
              {copilotResult.small_sample_warning && !copilotResult.single_match_spike && (
                <span className="warning-inline">LOW SAMPLE</span>
              )}
            </div>
          </div>
          <div className="answer-evidence">
            <span className="control-label">PROOF ROUNDS · REPLAY</span>
            <RoundEvidenceChips
              compact
              onSelect={onEvidenceSelect}
              rounds={copilotResult.evidence_rounds}
            />
          </div>
        </div>
      )}
    </section>
  );
}
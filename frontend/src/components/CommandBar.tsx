"use client";
/* eslint-disable @next/next/no-img-element */

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  postCopilotQuery,
  type ClockBucket,
  type CopilotResponse,
  type EconomyTier,
  type MapInfo,
  type RiotAssetBundle,
  type RoundEvidence,
  type SideFilter,
} from "@/lib/api";
import { findMapAsset } from "@/lib/assets";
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
  riotAssets?: RiotAssetBundle | null;
  onTeamChange: (team: string) => void;
  onOpponentChange: (team: string) => void;
  onSwapTeams: () => void;
  onMapChange: (mapName: string) => void;
  onSideChange: (side: SideFilter) => void;
  onEconomyChange: (tier: EconomyTier) => void;
  onClockChange: (bucket: ClockBucket) => void;
  onEvidenceSelect: (round: RoundEvidence) => void;
}

type PickerMenu = "team" | "opponent" | "map" | null;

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

function teamMonogram(name: string) {
  const clean = name.replace(/\(.*?\)/g, "").trim();
  const lower = clean.toLowerCase();
  if (lower === "cloud9") return "C9";
  if (lower === "cloud9 gc") return "C9W";
  if (lower.startsWith("g2")) return "G2";
  if (lower.startsWith("evil geniuses")) return "EG";
  if (lower.startsWith("sentinels")) return "SEN";
  if (lower.startsWith("100 thieves")) return "100T";
  if (lower.startsWith("kru")) return "KRÜ";
  if (lower.startsWith("leviat")) return "LEV";
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  return clean.slice(0, 3).toUpperCase() || "—";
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
  riotAssets = null,
  onTeamChange,
  onOpponentChange,
  onSwapTeams,
  onMapChange,
  onSideChange,
  onEconomyChange,
  onClockChange,
  onEvidenceSelect,
}: CommandBarProps) {
  const [openMenu, setOpenMenu] = useState<PickerMenu>(null);
  const [question, setQuestion] = useState("");
  const [copilotResult, setCopilotResult] = useState<CopilotResponse | null>(null);
  const [copilotError, setCopilotError] = useState<string | null>(null);
  const [isAsking, setIsAsking] = useState(false);
  const barRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!openMenu) return;
    const handleOutside = (event: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(event.target as Node)) {
        setOpenMenu(null);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenMenu(null);
    };
    window.addEventListener("mousedown", handleOutside);
    window.addEventListener("keydown", handleKey);
    return () => {
      window.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("keydown", handleKey);
    };
  }, [openMenu]);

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
  const orderedMaps = [...ingestedList, ...emptyList];
  const activeMapSplash = findMapAsset(riotAssets, selectedMap)?.splash;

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
    <section className="command-shell" aria-label="War room command bar" ref={barRef}>
      <div className="command-rail">
        <div className="filter-control picker-anchor">
          <span className="control-label">{opponentTeam ? "ATTACK TEAM" : "TEAM"}</span>
          <button
            aria-expanded={openMenu === "team"}
            className={`picker-trigger${openMenu === "team" ? " open" : ""}`}
            onClick={() => setOpenMenu((m) => (m === "team" ? null : "team"))}
            type="button"
          >
            <span className="picker-monogram">{selectedTeam ? teamMonogram(selectedTeam) : "—"}</span>
            <span style={{ flex: 1, textAlign: "left", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {selectedTeam || "Select team"}
            </span>
            <span style={{ color: "#64748b", fontSize: 8 }}>▼</span>
          </button>
          {openMenu === "team" && (
            <div className="picker-popover" role="listbox" aria-label="Select team">
              <div className="control-label" style={{ marginBottom: 6 }}>VCT ROSTER INDEX ({sortedTeams.length})</div>
              <div className="team-picker-grid">
                {sortedTeams.map((team) => {
                  const isC9 = team.toLowerCase().startsWith("cloud9");
                  return (
                    <button
                      className={`team-option-card${team === selectedTeam ? " active" : ""}`}
                      key={team}
                      onClick={() => {
                        onTeamChange(team);
                        setOpenMenu(null);
                      }}
                      type="button"
                    >
                      <span className="picker-monogram">{teamMonogram(team)}</span>
                      <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {isC9 ? `★ ${team}` : team}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div style={{ display: "flex", alignItems: "flex-end", gap: 4 }}>
          <div className="filter-control picker-anchor">
            <span className="control-label" style={opponentTeam ? { color: "#ff707d" } : undefined}>
              {opponentTeam ? "VS DEFENSE" : "VS OPPONENT"}
            </span>
            <button
              aria-expanded={openMenu === "opponent"}
              className={`picker-trigger${openMenu === "opponent" ? " open" : ""}`}
              onClick={() => setOpenMenu((m) => (m === "opponent" ? null : "opponent"))}
              style={opponentTeam ? { borderColor: "rgba(255,70,85,0.55)" } : undefined}
              type="button"
            >
              <span className={`picker-monogram${opponentTeam ? " opponent" : ""}`}>
                {opponentTeam ? teamMonogram(opponentTeam) : "1V0"}
              </span>
              <span style={{ flex: 1, textAlign: "left", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {opponentTeam ? `VS ${opponentTeam}` : "SOLO SCOUT"}
              </span>
              <span style={{ color: "#64748b", fontSize: 8 }}>▼</span>
            </button>
            {openMenu === "opponent" && (
              <div className="picker-popover" role="listbox" aria-label="Select opponent team">
                <div className="control-label" style={{ marginBottom: 6 }}>HEAD-TO-HEAD COLLISION OPPONENT</div>
                <div className="team-picker-grid">
                  <button
                    className={`team-option-card${!opponentTeam ? " active" : ""}`}
                    onClick={() => {
                      onOpponentChange("");
                      setOpenMenu(null);
                    }}
                    type="button"
                  >
                    <span className="picker-monogram">OFF</span>
                    <span>SOLO SCOUT MODE</span>
                  </button>
                  {opponentOptions.map((team) => (
                    <button
                      className={`team-option-card${team === opponentTeam ? " active" : ""}`}
                      key={team}
                      onClick={() => {
                        onOpponentChange(team);
                        setOpenMenu(null);
                      }}
                      type="button"
                    >
                      <span className="picker-monogram opponent">{teamMonogram(team)}</span>
                      <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {team}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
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

        <div className="filter-control picker-anchor">
          <span className="control-label">MAP POOL</span>
          <button
            aria-expanded={openMenu === "map"}
            className={`picker-trigger${openMenu === "map" ? " open" : ""}`}
            onClick={() => setOpenMenu((m) => (m === "map" ? null : "map"))}
            type="button"
          >
            {activeMapSplash && (
              <img alt={selectedMap} className="picker-trigger-thumb" src={activeMapSplash} />
            )}
            <span style={{ flex: 1, textAlign: "left", whiteSpace: "nowrap" }}>
              {selectedMap || "Select map"}
              {selectedMap && (ingestedMapRounds[selectedMap] ?? 0) > 0
                ? ` · ${ingestedMapRounds[selectedMap]}R`
                : ""}
            </span>
            <span style={{ color: "#64748b", fontSize: 8 }}>▼</span>
          </button>
          {openMenu === "map" && (
            <div className="picker-popover" role="listbox" aria-label="Select map">
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 7 }}>
                <span className="control-label">VALORANT MAP POOL · CLICK TO DEPLOY</span>
                <span className="control-label" style={{ color: "#4adea8" }}>{ingestedList.length} INGESTED</span>
              </div>
              <div className="map-picker-grid">
                {orderedMaps.map((map) => {
                  const rounds = ingestedMapRounds[map.name] ?? 0;
                  const splash = findMapAsset(riotAssets, map.name)?.splash;
                  return (
                    <button
                      className={`map-splash-card${map.name === selectedMap ? " active" : ""}${rounds === 0 ? " empty" : ""}`}
                      key={map.name}
                      onClick={() => {
                        onMapChange(map.name);
                        setOpenMenu(null);
                      }}
                      type="button"
                    >
                      {splash && (
                        <span
                          aria-hidden="true"
                          className="map-splash-card-bg"
                          style={{ backgroundImage: `url("${splash}")` }}
                        />
                      )}
                      <span aria-hidden="true" className="map-splash-card-scrim" />
                      <span className="map-splash-card-meta">
                        <strong>{map.name}</strong>
                        <span style={rounds === 0 ? { color: "#64748b" } : undefined}>
                          {rounds > 0 ? `${rounds}R` : "0R"}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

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
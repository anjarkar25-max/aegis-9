"use client";
/* eslint-disable @next/next/no-img-element */

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  postAICoach,
  type AICoachResponse,
  type ClockBucket,
  type EconomyTier,
  type MapInfo,
  type RiotAssetBundle,
  type RoundEvidence,
  type SideFilter,
} from "@/lib/api";
import { findMapAsset } from "@/lib/assets";
import { playSfx } from "@/lib/sfx";
import RoundEvidenceChips from "@/components/RoundEvidence";
import VerificationAuditStrip from "@/components/VerificationAuditStrip";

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
  onVoiceAction?: (action: "toggle_25d" | "toggle_heatmap") => void;
  onEvidenceSelect: (round: RoundEvidence) => void;
  onCounterSmokeDrop: (round: RoundEvidence) => void;
}

type PickerMenu = "team" | "opponent" | "map" | "economy" | "clock" | null;

interface SpeechRecognitionResultLike {
  0: { transcript: string };
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

const ECONOMY_OPTIONS: Array<{ value: EconomyTier; label: string; short: string }> = [
  { value: "all", label: "ALL BUY TIERS", short: "ALL TIERS" },
  { value: "full", label: "FULL BUY", short: "FULL BUY" },
  { value: "half", label: "HALF BUY", short: "HALF BUY" },
  { value: "force", label: "FORCE BUY", short: "FORCE" },
  { value: "eco", label: "ECO / SAVE", short: "ECO" },
];

const CLOCK_OPTIONS: Array<{ value: ClockBucket; label: string; short: string }> = [
  { value: "all", label: "ALL CLOCK WINDOWS", short: "ALL WINDOWS" },
  { value: "early", label: "EARLY · 0–30S", short: "0–30S" },
  { value: "mid", label: "MID · 30–70S", short: "30–70S" },
  { value: "late", label: "LATE · 70S+", short: "70S+" },
];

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

export function teamMonogram(name: string) {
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
  onVoiceAction,
  onEvidenceSelect,
  onCounterSmokeDrop,
}: CommandBarProps) {
  const [openMenu, setOpenMenu] = useState<PickerMenu>(null);
  const [question, setQuestion] = useState("");
  const [aiResult, setAiResult] = useState<AICoachResponse | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [isAsking, setIsAsking] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceToast, setVoiceToast] = useState<string | null>(null);
  const [speakEnabled, setSpeakEnabled] = useState(false);
  const barRef = useRef<HTMLElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  useEffect(() => {
    const onGlobalKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        playSfx("tick");
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onGlobalKey);
    return () => window.removeEventListener("keydown", onGlobalKey);
  }, []);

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

  const activeEconLabel = ECONOMY_OPTIONS.find((o) => o.value === economyTier)?.short ?? "ALL TIERS";
  const activeClockLabel = CLOCK_OPTIONS.find((o) => o.value === clockBucket)?.short ?? "ALL WINDOWS";

  const presetChips = opponentTeam
    ? [
        `How to crack ${opponentTeam} on ${selectedMap}?`,
        `Best exploit lane vs ${opponentTeam}`,
        `60s timeout script vs ${opponentTeam}`,
        `Who is the top Operator player?`,
      ]
    : [
        `Who is the top Operator player?`,
        `60s tactical timeout script`,
        `Economy vulnerabilities on ${selectedMap}`,
        `Early utility habits & timing gaps`,
      ];

  function speakText(text: string) {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.rate = 1.06;
      window.speechSynthesis.speak(utter);
    } catch {
      // Ignore speech synthesis errors on unsupported environments
    }
  }

  async function runCoachQuery(promptText: string, speakReply = speakEnabled) {
    const clean = promptText.trim();
    if (!clean || !selectedTeam || !selectedMap) return;
    setQuestion(clean);
    setIsAsking(true);
    setAiError(null);
    try {
      const result = await postAICoach({
        question: clean,
        team: selectedTeam,
        map_name: selectedMap,
        side,
        economy_tier: economyTier,
        opponent_team: opponentTeam || null,
      });
      setAiResult(result);
      playSfx("ai");
      if (speakReply && result.voice_summary) {
        speakText(result.voice_summary);
      }
    } catch (error) {
      setAiError(error instanceof Error ? error.message : "AI Coach request failed.");
    } finally {
      setIsAsking(false);
    }
  }

  async function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await runCoachQuery(question);
  }

  function handleVoiceTranscript(rawTranscript: string) {
    const lower = rawTranscript.toLowerCase();
    const matchedActions: string[] = [];

    for (const m of maps) {
      if (lower.includes(m.name.toLowerCase())) {
        onMapChange(m.name);
        matchedActions.push(`MAP→${m.name.toUpperCase()}`);
        break;
      }
    }

    if (lower.includes("swap")) {
      onSwapTeams();
      matchedActions.push("SWAPPED SIDES");
    } else if (lower.includes("defense") || lower.includes("defend")) {
      onSideChange("defense");
      matchedActions.push("SIDE→DEF");
    } else if (lower.includes("attack")) {
      onSideChange("attack");
      matchedActions.push("SIDE→ATK");
    }

    if (lower.includes("2.5") || lower.includes("3d") || lower.includes("holo")) {
      onVoiceAction?.("toggle_25d");
      matchedActions.push("2.5D HOLO");
    }
    if (lower.includes("heatmap") || lower.includes("heat map")) {
      onVoiceAction?.("toggle_heatmap");
      matchedActions.push("HEATMAP");
    }

    const vsMatch = lower.match(/(?:versus|vs\.?|against)\s+([a-z0-9\s]+)/);
    if (vsMatch) {
      const spokenOpp = vsMatch[1].trim();
      const foundOpp = opponentOptions.find(
        (t) => spokenOpp.includes(t.toLowerCase()) || t.toLowerCase().includes(spokenOpp.split(" ")[0]),
      );
      if (foundOpp) {
        onOpponentChange(foundOpp);
        matchedActions.push(`VS→${foundOpp}`);
      }
    }

    if (matchedActions.length > 0) {
      setVoiceToast(`VOICE: ${matchedActions.join(" · ")}`);
      window.setTimeout(() => setVoiceToast(null), 3200);
    }

    const looksLikeQuestion =
      lower.includes("who") ||
      lower.includes("how") ||
      lower.includes("what") ||
      lower.includes("best") ||
      lower.includes("top") ||
      lower.includes("exploit") ||
      lower.includes("timeout") ||
      lower.includes("counter") ||
      lower.includes("operator") ||
      lower.includes("eco") ||
      matchedActions.length === 0;

    if (looksLikeQuestion) {
      void runCoachQuery(rawTranscript, true);
    }
  }

  function toggleVoiceCoach() {
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Ctor) {
      setAiError("Browser Speech Recognition unavailable — try Chrome/Edge or type directly.");
      return;
    }
    setAiError(null);
    const rec = new Ctor();
    rec.lang = "en-US";
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript ?? "";
      if (transcript) handleVoiceTranscript(transcript);
    };
    rec.onerror = () => {
      setListening(false);
    };
    rec.onend = () => {
      setListening(false);
    };
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  }

  return (
    <section className="command-shell" aria-label="War room command bar" ref={barRef}>
      <div className="command-rail">
        {/* Visual Team Picker */}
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

        {/* Visual VS Opponent Picker + Swap */}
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

        {/* Visual Map Splash Picker */}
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

        {/* Side Segmented Toggle */}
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

        {/* Custom Tactical Economy Picker */}
        <div className="filter-control picker-anchor" style={{ minWidth: 96 }}>
          <span className="control-label">ECONOMY</span>
          <button
            aria-expanded={openMenu === "economy"}
            className={`picker-trigger${openMenu === "economy" ? " open" : ""}`}
            onClick={() => setOpenMenu((m) => (m === "economy" ? null : "economy"))}
            style={{ minWidth: 96 }}
            type="button"
          >
            <span style={{ flex: 1, textAlign: "left" }}>{activeEconLabel}</span>
            <span style={{ color: "#64748b", fontSize: 8 }}>▼</span>
          </button>
          {openMenu === "economy" && (
            <div className="picker-popover" role="listbox" aria-label="Economy filter">
              <div className="compact-popover-list">
                {ECONOMY_OPTIONS.map((opt) => (
                  <button
                    className={`team-option-card${economyTier === opt.value ? " active" : ""}`}
                    key={opt.value}
                    onClick={() => {
                      onEconomyChange(opt.value);
                      setOpenMenu(null);
                    }}
                    type="button"
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Custom Tactical Clock Picker */}
        <div className="filter-control picker-anchor" style={{ minWidth: 104 }}>
          <span className="control-label">CLOCK</span>
          <button
            aria-expanded={openMenu === "clock"}
            className={`picker-trigger${openMenu === "clock" ? " open" : ""}`}
            onClick={() => setOpenMenu((m) => (m === "clock" ? null : "clock"))}
            style={{ minWidth: 104 }}
            type="button"
          >
            <span style={{ flex: 1, textAlign: "left" }}>{activeClockLabel}</span>
            <span style={{ color: "#64748b", fontSize: 8 }}>▼</span>
          </button>
          {openMenu === "clock" && (
            <div className="picker-popover" role="listbox" aria-label="Round clock filter">
              <div className="compact-popover-list">
                {CLOCK_OPTIONS.map((opt) => (
                  <button
                    className={`team-option-card${clockBucket === opt.value ? " active" : ""}`}
                    key={opt.value}
                    onClick={() => {
                      onClockChange(opt.value);
                      setOpenMenu(null);
                    }}
                    type="button"
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Grounded AI Coach Form + Voice Comms */}
        <form className="copilot-inline-form" onSubmit={handleFormSubmit}>
          <span className="copilot-mark" aria-hidden="true">AI COACH //</span>
          <label className="sr-only" htmlFor="copilot-question">
            Ask STRATOS AI Chief Strategist
          </label>
          <input
            autoComplete="off"
            id="copilot-question"
            onChange={(event) => setQuestion(event.target.value)}
            placeholder="Ask anything grounded in GRID telemetry…"
            value={question}
          />
          <button
            className={`voice-btn${listening ? " listening" : ""}`}
            disabled={!apiConnected}
            onClick={toggleVoiceCoach}
            title="Voice Coach Comms — speak a scouting question or command (e.g. 'Switch to Lotus in 2.5D')"
            type="button"
          >
            {listening ? (
              <span className="voice-wave" aria-label="Listening">
                <i /><i /><i />
              </span>
            ) : (
              "🎙"
            )}
          </button>
          <button className="copilot-submit" disabled={isAsking || !apiConnected} type="submit">
            {isAsking ? "THINKING…" : "ASK ↗"}
          </button>
        </form>
      </div>

      {/* 1-Click Tactical Prompt Chips */}
      <div className="copilot-presets-row">
        <span className="control-label" style={{ color: "#00aeef" }}>QUICK BRIEFS</span>
        {presetChips.map((chip) => (
          <button
            className="preset-chip"
            disabled={isAsking || !apiConnected}
            key={chip}
            onClick={() => void runCoachQuery(chip)}
            type="button"
          >
            {chip}
          </button>
        ))}
        {voiceToast && (
          <span style={{ marginLeft: "auto", fontFamily: "var(--font-mono)", fontSize: 8.5, color: "#4adea8" }}>
            {voiceToast}
          </span>
        )}
        <button
          className="layer-toggle"
          onClick={() => setSpeakEnabled((v) => !v)}
          style={{ marginLeft: voiceToast ? 6 : "auto", fontSize: 8 }}
          title="Toggle spoken voice readout for AI Coach responses"
          type="button"
        >
          {speakEnabled ? "🔊 VOICE ON" : "🔇 VOICE OFF"}
        </button>
      </div>

      {aiError && <p className="copilot-error" role="alert">{aiError}</p>}
      {aiResult && (
        <div className="copilot-answer floating-ai-drawer copilot-intel-panel" aria-live="polite">
          <div className="answer-copy">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 7, flexWrap: "wrap" }}>
                <span className={`ai-engine-pill${aiResult.engine.startsWith("gemini") ? " gemini" : ""}`}>
                  {aiResult.engine.startsWith("gemini")
                    ? `✦ ${aiResult.engine.toUpperCase()} · GROUNDED`
                    : "⚡ SQLITE STRATEGIST · AUDITED"}
                </span>
                <strong style={{ fontFamily: "var(--font-display)", fontSize: 15, letterSpacing: "0.03em", color: "#ece8e1" }}>
                  {aiResult.headline}
                </strong>
              </div>
              <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                <button
                  className="layer-toggle"
                  onClick={() => speakText(aiResult.voice_summary)}
                  style={{ padding: "1px 5px" }}
                  title="Read this brief aloud"
                  type="button"
                >
                  🔊
                </button>
                <button
                  className="layer-toggle"
                  onClick={() => setAiResult(null)}
                  style={{ padding: "1px 5px" }}
                  title="Dismiss AI Coach brief"
                  type="button"
                >
                  ✕
                </button>
              </div>
            </div>
            <p>{aiResult.answer}</p>
            {aiResult.bullets.length > 0 && (
              <ul className="ai-bullets">
                {aiResult.bullets.map((b, i) => (
                  <li key={i}>{b}</li>
                ))}
              </ul>
            )}
            <VerificationAuditStrip verification={aiResult.verification} />
            <div className="answer-meta">
              <span>{aiResult.sample_rounds}R · {aiResult.sample_matches}M</span>
              <span className={`confidence-tag confidence-${aiResult.confidence_label}`}>
                {aiResult.confidence_label.replace("_", " ")}
              </span>
              {aiResult.single_match_spike && <span className="warning-inline">SINGLE-MATCH SPIKE</span>}
            </div>
            <div className="copilot-action-row">
              <button
                className="copilot-replay-action primary"
                disabled={!aiResult.evidence_rounds[0]}
                onClick={() => {
                  const evidence = aiResult.evidence_rounds[0];
                  if (evidence) onEvidenceSelect(evidence);
                }}
                type="button"
              >
                JUMP TO ROUND
              </button>
              <button
                className="copilot-replay-action"
                disabled={!aiResult.evidence_rounds[0]}
                onClick={() => {
                  const evidence = aiResult.evidence_rounds[0];
                  if (evidence) onCounterSmokeDrop(evidence);
                }}
                title="Open the cited replay in 3D and place a smoke only at a recorded kill origin"
                type="button"
              >
                DROP COUNTER-SMOKE IN 3D
              </button>
            </div>
          </div>
          <div className="answer-evidence">
            <span className="control-label">VERIFIED PROOF ROUNDS · REPLAY</span>
            <RoundEvidenceChips
              compact
              onSelect={onEvidenceSelect}
              rounds={aiResult.evidence_rounds}
            />
          </div>
        </div>
      )}
    </section>
  );
}
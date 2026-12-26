"use client";

import { useEffect, useMemo, useEffect, useState } from "react";
import { getVetoMatrix, type RiotAssetBundle, type VetoMapEntry, type VetoMatrixResponse } from "@/lib/api";
import { findMapAsset } from "@/lib/assets";
import { playSfx } from "@/lib/sfx";

interface VetoLabProps {
  teams: string[];
  defaultTeamA: string;
  defaultTeamB: string;
  riotAssets: RiotAssetBundle | null;
  onScoutMatchup: (teamA: string, teamB: string, mapName: string) => void;
}

type VetoFormat = "bo3" | "bo5";
type VetoActionKind = "BAN" | "PICK" | "DECIDER";

interface VetoStep {
  actor: "A" | "B" | "SYS";
  kind: VetoActionKind;
  label: string;
}

interface VetoDecision {
  mapName: string;
  actor: "A" | "B" | "SYS";
  kind: VetoActionKind;
  order: number;
}

function buildSteps(format: VetoFormat, mapCount: number): VetoStep[] {
  if (mapCount <= 3) {
    return [
      { actor: "A", kind: "BAN", label: "BAN 1" },
      { actor: "B", kind: "BAN", label: "BAN 2" },
      { actor: "SYS", kind: "DECIDER", label: "DECIDER" },
    ];
  }
  if (format === "bo5" && mapCount >= 7) {
    return [
      { actor: "A", kind: "BAN", label: "BAN 1" },
      { actor: "B", kind: "BAN", label: "BAN 2" },
      { actor: "A", kind: "PICK", label: "MAP 1" },
      { actor: "B", kind: "PICK", label: "MAP 2" },
      { actor: "A", kind: "PICK", label: "MAP 3" },
      { actor: "B", kind: "PICK", label: "MAP 4" },
      { actor: "SYS", kind: "DECIDER", label: "DECIDER" },
    ];
  }
  return [
    { actor: "A", kind: "BAN", label: "BAN 1" },
    { actor: "B", kind: "BAN", label: "BAN 2" },
    { actor: "A", kind: "PICK", label: "MAP 1" },
    { actor: "B", kind: "PICK", label: "MAP 2" },
    { actor: "A", kind: "BAN", label: "BAN 3" },
    { actor: "B", kind: "BAN", label: "BAN 4" },
    { actor: "SYS", kind: "DECIDER", label: "DECIDER" },
  ];
}

function pctLabel(rate: number | null) {
  return rate == null ? "—" : `${Math.round(rate * 100)}%`;
}

export default function VetoLab({
  teams,
  defaultTeamA,
  defaultTeamB,
  riotAssets,
  onScoutMatchup,
}: VetoLabProps) {
  const sortedTeams = useMemo(() => {
    const merged = [...teams];
    for (const extra of [defaultTeamA, defaultTeamB]) {
      if (extra && !merged.some((t) => t.toLowerCase() === extra.toLowerCase())) {
        merged.push(extra);
      }
    }
    return merged.sort((a, b) =>
      a.toLowerCase() === "cloud9" ? -1 : b.toLowerCase() === "cloud9" ? 1 : a.localeCompare(b),
    );
  }, [teams, defaultTeamA, defaultTeamB]);

  const [teamA, setTeamA] = useState(defaultTeamA || sortedTeams[0] || "Cloud9");
  const [teamB, setTeamB];

  // aegisMirrorGuard: prevent mirror Cloud9 vs Cloud9 drafts that hide veto map cards
  useEffect(() => {
    if (teamA && (!teamB || teamA.trim().toLowerCase() === teamB.trim().toLowerCase())) {
      const fallbackOpp = teamA.trim().toLowerCase() === "nrg" ? "G2 Esports" : "NRG";
      setTeamB(fallbackOpp);
    }
  }, [teamA, teamB]);
 = useState(
    defaultTeamB || sortedTeams.find((t) => t !== (defaultTeamA || "Cloud9")) || "G2 Esports",
  );
  const [format, setFormat] = useState<VetoFormat>("bo3");
  const [vetoState, setVetoState] = useState<{ key: string; data: VetoMatrixResponse | null }>({
    key: "",
    data: null,
  });
  const [decisions, setDecisions] = useState<VetoDecision[]>([]);

  const pairValid = Boolean(teamA && teamB && teamA.toLowerCase() !== teamB.toLowerCase());
  const pairKey = `${teamA}|${teamB}`;
  const data = vetoState.key === pairKey ? vetoState.data : null;
  const loading = pairValid && vetoState.key !== pairKey;

  useEffect(() => {
    if (!pairValid) return;
    let active = true;
    getVetoMatrix(teamA, teamB)
      .then((res) => {
        if (active) setVetoState({ key: pairKey, data: res });
      })
      .catch(() => {
        if (active) setVetoState({ key: pairKey, data: null });
      });
    return () => {
      active = false;
    };
  }, [pairValid, pairKey, teamA, teamB]);

  const poolMaps = useMemo(() => (data?.maps ?? []).slice(0, 7), [data]);
  const steps = useMemo(() => buildSteps(format, poolMaps.length), [format, poolMaps.length]);

  const decidedNames = useMemo(() => new Set(decisions.map((d) => d.mapName)), [decisions]);
  const remainingMaps = useMemo(
    () => poolMaps.filter((m) => !decidedNames.has(m.map_name)),
    [poolMaps, decidedNames],
  );

  const currentStepIndex = decisions.length;
  const activeStep = currentStepIndex < steps.length ? steps[currentStepIndex] : null;
  const draftComplete = !activeStep || remainingMaps.length === 0;

  const optimalAdvisor = useMemo(() => {
    if (!activeStep || activeStep.actor === "SYS" || remainingMaps.length === 0) return null;
    const isTeamA = activeStep.actor === "A";
    const wantBestForActor = activeStep.kind === "PICK";
    const sorted = [...remainingMaps].sort((x, y) => {
      const scoreX = isTeamA ? x.edge_score : -x.edge_score;
      const scoreY = isTeamA ? y.edge_score : -y.edge_score;
      return wantBestForActor ? scoreY - scoreX : scoreX - scoreY;
    });
    const top = sorted[0];
    if (!top) return null;
    const actorName = isTeamA ? teamA : teamB;
    const verb = activeStep.kind === "BAN" ? "BAN" : "PICK";
    const edgeNum = isTeamA ? top.edge_score : -top.edge_score;
    return {
      map: top,
      text: `${actorName.toUpperCase()} OPTIMAL ${verb}: ${top.map_name.toUpperCase()} (${edgeNum >= 0 ? "+" : ""}${edgeNum.toFixed(0)} EDGE · ${pctLabel(top.team_a.win_rate)} vs ${pctLabel(top.team_b.win_rate)})`,
    };
  }, [activeStep, remainingMaps, teamA, teamB]);

  function applyMapDecision(mapEntry: VetoMapEntry) {
    if (!activeStep || decidedNames.has(mapEntry.map_name) || activeStep.actor === "SYS") return;
    playSfx(activeStep.kind === "BAN" ? "ban" : "radar");
    const next: VetoDecision[] = [
      ...decisions,
      {
        mapName: mapEntry.map_name,
        actor: activeStep.actor,
        kind: activeStep.kind,
        order: decisions.length + 1,
      },
    ];
    const nextUsed = new Set(next.map((d) => d.mapName));
    const left = poolMaps.filter((m) => !nextUsed.has(m.map_name));
    const nextStep = steps[next.length];
    if (nextStep && nextStep.kind === "DECIDER" && left.length === 1) {
      next.push({
        mapName: left[0].map_name,
        actor: "SYS",
        kind: "DECIDER",
        order: next.length + 1,
      });
    }
    setDecisions(next);
  }

  function handleAutoStep() {
    if (optimalAdvisor) applyMapDecision(optimalAdvisor.map);
  }

  const pickedSeries = decisions.filter((d) => d.kind === "PICK" || d.kind === "DECIDER");

  return (
    <section className="veto-studio" aria-label="VCT Stage Map Veto Simulator">
      <div className="veto-header-bar">
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <div>
            <div className="eyebrow">VCT STAGE DRAFT SIMULATOR</div>
            <h2 style={{ margin: 0, fontFamily: "var(--font-display)", fontSize: 22, letterSpacing: "0.05em" }}>
              MAP VETO LAB
            </h2>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 6, marginLeft: 10 }}>
            <select
              aria-label="Team A"
              className="speed-select"
              onChange={(e) => {
                const next = e.target.value;
                setTeamA(next);
                setDecisions([]);
                if (next === teamB) {
                  setTeamB(sortedTeams.find((t) => t !== next) ?? teamB);
                }
              }}
              style={{ borderColor: "rgba(0,174,239,0.55)", color: "#7ee0ff", fontWeight: 700 }}
              value={teamA}
            >
              {sortedTeams.map((t) => (
                <option key={`a-${t}`} value={t}>{t}</option>
              ))}
            </select>
            <button
              className="swap-btn"
              onClick={() => {
                playSfx("tick");
                setTeamA(teamB);
                setTeamB(teamA);
                setDecisions([]);
              }}
              title="Swap Draft Order"
              type="button"
            >
              ⇄
            </button>
            <select
              aria-label="Team B"
              className="speed-select"
              onChange={(e) => {
                const next = e.target.value;
                setTeamB(next);
                setDecisions([]);
                if (next === teamA) {
                  setTeamA(sortedTeams.find((t) => t !== next) ?? teamA);
                }
              }}
              style={{ borderColor: "rgba(255,70,85,0.55)", color: "#ff99a2", fontWeight: 700 }}
              value={teamB}
            >
              {sortedTeams.map((t) => (
                <option key={`b-${t}`} value={t}>{t}</option>
              ))}
            </select>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          {(["bo3", "bo5"] as const).map((fmt) => (
            <button
              className={`segment${format === fmt ? " active" : ""}`}
              key={fmt}
              onClick={() => {
                playSfx("tick");
                setFormat(fmt);
                setDecisions([]);
              }}
              type="button"
            >
              {fmt.toUpperCase()}
            </button>
          ))}
          {optimalAdvisor && (
            <button
              className="holo-toggle-btn active"
              onClick={handleAutoStep}
              title="Execute optimal SQLite draft move"
              type="button"
            >
              ✦ AUTO-DRAFT STEP
            </button>
          )}
          <button
            className="layer-toggle"
            onClick={() => {
              playSfx("tick");
              setDecisions([]);
            }}
            style={{ border: "1px solid var(--border-bright)" }}
            type="button"
          >
            RESET DRAFT
          </button>
        </div>
      </div>

      <div className="veto-steps-strip">
        {steps.map((step, idx) => {
          const done = decisions[idx];
          const isCurrent = idx === currentStepIndex && !draftComplete;
          const actorLabel = step.actor === "A" ? teamA : step.actor === "B" ? teamB : "AUTO";
          return (
            <div
              className={`veto-step-pill${isCurrent ? " current" : ""}${done ? ` done-${done.kind.toLowerCase()}` : ""}`}
              key={`${step.label}-${idx}`}
            >
              <span style={{ fontSize: 7.5, color: step.actor === "A" ? "#38bdf8" : step.actor === "B" ? "#ff707d" : "#f59e0b" }}>
                {actorLabel.slice(0, 12).toUpperCase()} · {step.label}
              </span>
              <strong>{done ? done.mapName.toUpperCase() : isCurrent ? "ON CLOCK..." : "—"}</strong>
            </div>
          );
        })}
      </div>

      <div className="veto-advisor-bar">
        {loading ? (
          <span className="loading-pulse">COMPUTING SQLITE MAP POOL EDGES...</span>
        ) : draftComplete ? (
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", flexWrap: "wrap", gap: 8 }}>
            <span style={{ color: "#4adea8", fontWeight: 800 }}>
              ✓ SERIES LOCKED ({format.toUpperCase()}): {pickedSeries.map((d, i) => `G${i + 1} ${d.mapName.toUpperCase()}`).join("  ·  ")}
            </span>
            {pickedSeries[0] && (
              <button
                className="holo-toggle-btn active"
                onClick={() => {
                  playSfx("radar");
                  onScoutMatchup(teamA, teamB, pickedSeries[0].mapName);
                }}
                type="button"
              >
                SCOUT MAP 1 ({pickedSeries[0].mapName.toUpperCase()}) IN WAR ROOM →
              </button>
            )}
          </div>
        ) : optimalAdvisor ? (
          <span style={{ color: "#bae6fd" }}>
            <strong style={{ color: "#38bdf8", marginRight: 8 }}>✦ STAGE ADVISOR</strong>
            {optimalAdvisor.text}
          </span>
        ) : (
          <span>Select a map card below to execute the next stage veto step.</span>
        )}
      </div>

      <div className="veto-grid">
        {poolMaps.map((entry) => {
          const decision = decisions.find((d) => d.mapName === entry.map_name);
          const splash = findMapAsset(riotAssets, entry.map_name)?.splash;
          const isSuggested = optimalAdvisor?.map.map_name === entry.map_name;
          const aWr = entry.team_a.win_rate != null ? Math.round(entry.team_a.win_rate * 100) : 0;
          const bWr = entry.team_b.win_rate != null ? Math.round(entry.team_b.win_rate * 100) : 0;
          const actorName = decision?.actor === "A" ? teamA : decision?.actor === "B" ? teamB : "STAGE";

          return (
            <div
              className={`veto-map-card${decision ? ` state-${decision.kind.toLowerCase()}` : ""}${isSuggested ? " suggested" : ""}`}
              key={entry.map_name}
              onClick={() => applyMapDecision(entry)}
              role="button"
              tabIndex={0}
            >
              {splash && (
                <span
                  aria-hidden="true"
                  className="veto-map-bg"
                  style={{ backgroundImage: `url("${splash}")` }}
                />
              )}
              <span aria-hidden="true" className="veto-map-scrim" />

              {decision && (
                <div className={`veto-stamp stamp-${decision.kind.toLowerCase()}`}>
                  {decision.kind === "BAN"
                    ? `BANNED · ${actorName}`
                    : decision.kind === "DECIDER"
                      ? "DECIDER MAP"
                      : `PICKED · ${actorName}`}
                </div>
              )}

              <div className="veto-map-content">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 6 }}>
                  <div>
                    <strong className="veto-map-title">{entry.map_name}</strong>
                    <div style={{ fontFamily: "var(--font-mono)", fontSize: 8.5, color: "#94a3b8" }}>
                      {entry.h2h.rounds > 0
                        ? `H2H ${entry.h2h.a_wins}W-${entry.h2h.b_wins}L (${entry.h2h.rounds}R)`
                        : `${entry.total_pool_rounds} INDEXED ROUNDS`}
                    </div>
                  </div>
                  <span
                    className="coordinate-badge"
                    style={{
                      borderColor:
                        entry.edge_score >= 8
                          ? "rgba(0,174,239,0.65)"
                          : entry.edge_score <= -8
                            ? "rgba(255,70,85,0.65)"
                            : "rgba(148,163,184,0.35)",
                      color:
                        entry.edge_score >= 8
                          ? "#7ee0ff"
                          : entry.edge_score <= -8
                            ? "#ff99a2"
                            : "#cbd5e1",
                    }}
                  >
                    {entry.edge_score > 0 ? `+${entry.edge_score}` : entry.edge_score} · {entry.recommendation_tag}
                  </span>
                </div>

                <div style={{ display: "grid", gap: 5, marginTop: "auto" }}>
                  <div>
                    <div style={{ display: "flex", justifyContent: "space-between", fontFamily: "var(--font-mono)", fontSize: 9, marginBottom: 2 }}>
                      <span style={{ color: "#38bdf8" }}>{teamA}</span>
                      <span>{pctLabel(entry.team_a.win_rate)} ({entry.team_a.rounds}R · {entry.team_a.sniper_kills} OP)</span>
                    </div>
                    <div style={{ height: 4, background: "rgba(148,163,184,0.2)" }}>
                      <div className="smooth-bar" style={{ width: `${aWr}%`, height: "100%", background: "#00aeef" }} />
                    </div>
                  </div>
                  <div>
                    <div style={{ display: "flex", justifyContent: "space-between", fontFamily: "var(--font-mono)", fontSize: 9, marginBottom: 2 }}>
                      <span style={{ color: "#ff707d" }}>{teamB}</span>
                      <span>{pctLabel(entry.team_b.win_rate)} ({entry.team_b.rounds}R · {entry.team_b.sniper_kills} OP)</span>
                    </div>
                    <div style={{ height: 4, background: "rgba(148,163,184,0.2)" }}>
                      <div className="smooth-bar" style={{ width: `${bWr}%`, height: "100%", background: "#ff4655" }} />
                    </div>
                  </div>

                  {(decision?.kind === "PICK" || decision?.kind === "DECIDER") && (
                    <button
                      className="holo-toggle-btn active"
                      onClick={(e) => {
                        e.stopPropagation();
                        playSfx("radar");
                        onScoutMatchup(teamA, teamB, entry.map_name);
                      }}
                      style={{ marginTop: 4, width: "100%" }}
                      type="button"
                    >
                      SCOUT {entry.map_name.toUpperCase()} IN WAR ROOM →
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
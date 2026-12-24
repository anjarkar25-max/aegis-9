"use client";
/* eslint-disable @next/next/no-img-element */

import { useEffect, useMemo, useRef, useState } from "react";
import type { PlayerDossier, RiotAssetBundle, RoundEvidence } from "@/lib/api";
import AgentWalkoutStage from "@/components/AgentWalkoutStage";
import { findAgentAsset, findMapAsset, findWeaponAsset } from "@/lib/assets";
import { playSfx } from "@/lib/sfx";

interface PlayerDossierLabProps {
  players: PlayerDossier[];
  loading: boolean;
  riotAssets: RiotAssetBundle | null;
  onWatchHighlight: (round: RoundEvidence) => void;
  onDeployToWarRoom: (team: string, mapName?: string) => void;
}

const RADAR_AXES: Array<{ key: keyof PlayerDossier["radar"]; label: string }> = [
  { key: "fragging", label: "FRAGGING" },
  { key: "sniper", label: "SNIPER" },
  { key: "opening", label: "OPENING" },
  { key: "utility", label: "UTILITY" },
  { key: "survival", label: "SURVIVAL" },
];

function radarPolygonPoints(radar: PlayerDossier["radar"], cx: number, cy: number, maxR: number) {
  return RADAR_AXES.map((axis, idx) => {
    const angle = -Math.PI / 2 + (idx * 2 * Math.PI) / RADAR_AXES.length;
    const ratio = Math.max(0.08, Math.min(1, radar[axis.key] / 100));
    const x = cx + Math.cos(angle) * maxR * ratio;
    const y = cy + Math.sin(angle) * maxR * ratio;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(" ");
}

function TacticalRadarChart({
  primary,
  challenger,
}: {
  primary: PlayerDossier;
  challenger: PlayerDossier | null;
}) {
  const cx = 135;
  const cy = 124;
  const maxR = 84;
  const rings = [0.25, 0.5, 0.75, 1];
  const [morphRadar, setMorphRadar] = useState<PlayerDossier["radar"]>(primary.radar);
  const currentRef = useRef<PlayerDossier["radar"]>(primary.radar);

  useEffect(() => {
    const from = { ...currentRef.current };
    const to = primary.radar;
    const start = performance.now();
    const duration = 300;
    let raf = 0;

    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const ease = 1 - Math.pow(1 - t, 3);
      const next: PlayerDossier["radar"] = {
        fragging: from.fragging + (to.fragging - from.fragging) * ease,
        sniper: from.sniper + (to.sniper - from.sniper) * ease,
        opening: from.opening + (to.opening - from.opening) * ease,
        utility: from.utility + (to.utility - from.utility) * ease,
        survival: from.survival + (to.survival - from.survival) * ease,
      };
      currentRef.current = next;
      setMorphRadar(next);
      if (t < 1) raf = window.requestAnimationFrame(step);
    };

    raf = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(raf);
  }, [primary.player, primary.radar]);

  return (
    <svg viewBox="0 0 270 248" style={{ width: "100%", maxWidth: 270, height: "auto", display: "block", margin: "0 auto" }}>
      {rings.map((r) => {
        const pts = RADAR_AXES.map((_, idx) => {
          const a = -Math.PI / 2 + (idx * 2 * Math.PI) / RADAR_AXES.length;
          return `${(cx + Math.cos(a) * maxR * r).toFixed(1)},${(cy + Math.sin(a) * maxR * r).toFixed(1)}`;
        }).join(" ");
        return (
          <polygon
            fill="none"
            key={r}
            points={pts}
            stroke="rgba(148,163,184,0.22)"
            strokeDasharray={r < 1 ? "2 3" : undefined}
            strokeWidth={1}
          />
        );
      })}

      {RADAR_AXES.map((axis, idx) => {
        const a = -Math.PI / 2 + (idx * 2 * Math.PI) / RADAR_AXES.length;
        const x2 = cx + Math.cos(a) * maxR;
        const y2 = cy + Math.sin(a) * maxR;
        const lx = cx + Math.cos(a) * (maxR + 22);
        const ly = cy + Math.sin(a) * (maxR + 18);
        return (
          <g key={axis.key}>
            <line stroke="rgba(148,163,184,0.2)" strokeWidth={1} x1={cx} x2={x2} y1={cy} y2={y2} />
            <text
              dominantBaseline="middle"
              fill="#9aa6ba"
              fontFamily="var(--font-mono)"
              fontSize="8.5"
              fontWeight="700"
              textAnchor="middle"
              x={lx}
              y={ly}
            >
              {axis.label}
            </text>
          </g>
        );
      })}

      <polygon
        fill="rgba(0, 174, 239, 0.24)"
        points={radarPolygonPoints(morphRadar, cx, cy, maxR)}
        stroke="#00AEEF"
        strokeWidth={2}
      />

      {challenger && (
        <polygon
          fill="rgba(255, 70, 85, 0.2)"
          points={radarPolygonPoints(challenger.radar, cx, cy, maxR)}
          stroke="#FF4655"
          strokeDasharray="4 2"
          strokeWidth={2}
        />
      )}
    </svg>
  );
}

export default function PlayerDossierLab({
  players,
  loading,
  riotAssets,
  onWatchHighlight,
  onDeployToWarRoom,
}: PlayerDossierLabProps) {
  const [search, setSearch] = useState("");
  const [teamFilter, setTeamFilter] = useState("ALL");
  const [selectedName, setSelectedName] = useState<string>("");
  const [compareName, setCompareName] = useState<string>("");
  const [parallax, setParallax] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const teams = useMemo(() => {
    const uniq = Array.from(new Set(players.map((p) => p.team))).sort((a, b) =>
      a.toLowerCase() === "cloud9" ? -1 : b.toLowerCase() === "cloud9" ? 1 : a.localeCompare(b),
    );
    return ["ALL", ...uniq];
  }, [players]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return players.filter((p) => {
      if (teamFilter !== "ALL" && p.team !== teamFilter) return false;
      if (!q) return true;
      return (
        p.player.toLowerCase().includes(q) ||
        p.team.toLowerCase().includes(q) ||
        (p.primary_agent ?? "").toLowerCase().includes(q)
      );
    });
  }, [players, search, teamFilter]);

  const primary =
    players.find((p) => p.player === selectedName) ??
    filtered[0] ??
    players[0] ??
    null;

  const challenger =
    players.find((p) => p.player === compareName && p.player !== primary?.player) ??
    null;

  const primaryAgent = findAgentAsset(riotAssets, primary?.primary_agent);
  const primaryWeapon = findWeaponAsset(riotAssets, primary?.signature_weapon);
  const challengerAgent = findAgentAsset(riotAssets, challenger?.primary_agent);

  if (loading && players.length === 0) {
    return (
      <section className="players-studio">
        <div className="intel-empty" style={{ gridColumn: "1 / -1" }}>
          <span className="empty-crosshair">+</span>
          <strong>INDEXING VCT PLAYER DOSSIERS</strong>
          <span>Mining kills, sniper lanes, opening duels, and agent pools from SQLite...</span>
        </div>
      </section>
    );
  }

  return (
    <section className="players-studio" aria-label="VCT Player Dossier Lab">
      <aside className="player-roster-panel">
        <div className="panel-heading">
          <div>
            <div className="eyebrow">VCT SCOUTING INDEX</div>
            <h2>Pro Roster ({filtered.length})</h2>
          </div>
        </div>
        <div style={{ display: "grid", gap: 6, padding: "8px 10px", borderBottom: "1px solid var(--border)" }}>
          <input
            aria-label="Search pro players"
            className="roster-search"
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search player, team, or agent..."
            value={search}
          />
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
            {teams.slice(0, 6).map((t) => (
              <button
                className={`preset-chip${teamFilter === t ? " active-chip" : ""}`}
                key={t}
                onClick={() => {
                  playSfx("tick");
                  setTeamFilter(t);
                }}
                type="button"
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        <div className="player-roster-list">
          {filtered.map((p) => {
            const agent = findAgentAsset(riotAssets, p.primary_agent);
            const isSelected = primary?.player === p.player;
            const isChallenger = challenger?.player === p.player;
            return (
              <div
                className={`roster-row${isSelected ? " active" : ""}${isChallenger ? " challenger" : ""}`}
                key={p.player}
                onClick={() => {
                  playSfx("tick");
                  setSelectedName(p.player);
                }}
                role="button"
                tabIndex={0}
              >
                {agent?.display_icon ? (
                  <img
                    alt={p.primary_agent ?? "Agent"}
                    src={agent.display_icon}
                    style={{ width: 32, height: 32, borderRadius: 3, border: `1px solid ${agent.accent_color}` }}
                  />
                ) : (
                  <span className="picker-monogram" style={{ width: 32, height: 32 }}>
                    {p.player.slice(0, 2).toUpperCase()}
                  </span>
                )}
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <strong style={{ fontFamily: "var(--font-display)", fontSize: 16, letterSpacing: "0.04em", color: "#ece8e1" }}>
                      {p.player}
                    </strong>
                    <span style={{ fontFamily: "var(--font-mono)", fontSize: 8, color: "#7ee0ff" }}>
                      {p.team}
                    </span>
                  </div>
                  <div style={{ fontFamily: "var(--font-mono)", fontSize: 8.5, color: "#8b99af" }}>
                    {p.kills}K / {p.deaths}D · {p.kd.toFixed(2)} KD{p.sniper_kills > 0 ? ` · ${p.sniper_kills} OP` : ""}
                  </div>
                </div>
                {!isSelected && (
                  <button
                    className={`vs-pin-btn${isChallenger ? " pinned" : ""}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      playSfx("radar");
                      setCompareName(isChallenger ? "" : p.player);
                    }}
                    title={isChallenger ? "Clear 1v1 comparison" : "Compare 1v1 against selected player"}
                    type="button"
                  >
                    {isChallenger ? "VS ON" : "1V1"}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </aside>

      {primary && (
        <div className="player-stage">
          <article
            className="player-hero-card"
            onMouseLeave={() => setParallax({ x: 0, y: 0 })}
            onMouseMove={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              const nx = (e.clientX - r.left) / Math.max(1, r.width) - 0.5;
              const ny = (e.clientY - r.top) / Math.max(1, r.height) - 0.5;
              setParallax({ x: nx * 16, y: ny * 10 });
            }}
            style={{
              background: `radial-gradient(circle at 82% 28%, ${primaryAgent?.accent_color ?? "#00aeef"}33, transparent 54%), rgba(10, 15, 26, 0.92)`,
              borderTop: `2px solid ${primaryAgent?.accent_color ?? "#00aeef"}`,
            }}
          >
            <div aria-hidden="true" className="walkout-embers" />
            <div className="player-hero-copy">
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <span className="ai-engine-pill gemini">{primary.team.toUpperCase()}</span>
                {primaryAgent?.role && (
                  <span className="coordinate-badge" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                    {primaryAgent.role_icon && (
                      <img alt={primaryAgent.role} src={primaryAgent.role_icon} style={{ width: 11, height: 11 }} />
                    )}
                    {primaryAgent.role.toUpperCase()}
                  </span>
                )}
                <span style={{ fontFamily: "var(--font-mono)", fontSize: 8.5, color: "#9aa6ba" }}>
                  {primary.rounds_active}R · {primary.matches_played}M INDEXED
                </span>
              </div>

              <h1 className="player-hero-name">{primary.player}</h1>

              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
                {primary.agents_played.map((ag) => {
                  const asset = findAgentAsset(riotAssets, ag);
                  return (
                    <span
                      key={ag}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 5,
                        padding: "3px 7px",
                        border: "1px solid var(--border-bright)",
                        background: "rgba(7,10,18,0.7)",
                        fontFamily: "var(--font-mono)",
                        fontSize: 8.5,
                      }}
                    >
                      {asset?.display_icon && (
                        <img alt={ag} src={asset.display_icon} style={{ width: 16, height: 16, borderRadius: 2 }} />
                      )}
                      {ag.toUpperCase()}
                    </span>
                  );
                })}
                {primaryWeapon && (
                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 7,
                      padding: "3px 9px",
                      border: "1px solid rgba(255,70,85,0.45)",
                      background: "rgba(255,70,85,0.1)",
                      fontFamily: "var(--font-mono)",
                      fontSize: 8.5,
                      color: "#ff99a2",
                    }}
                  >
                    <img
                      alt={primaryWeapon.name}
                      src={primaryWeapon.kill_stream_icon || primaryWeapon.display_icon}
                      style={{ height: 14, width: "auto", maxWidth: 48, objectFit: "contain" }}
                    />
                    {primaryWeapon.name.toUpperCase()}
                  </span>
                )}
              </div>

              <div className="player-kpi-row">
                <div className="sniper-stat">
                  <span>K/D RATIO</span>
                  <strong style={{ color: "#38bdf8" }}>{primary.kd.toFixed(2)}</strong>
                  <span className="sample-line">{primary.kills}K / {primary.deaths}D</span>
                </div>
                <div className="sniper-stat hot">
                  <span>SNIPER KILLS</span>
                  <strong>{primary.sniper_kills}</strong>
                  <span className="sample-line">OP / MARSHAL / OUTLAW</span>
                </div>
                <div className="sniper-stat">
                  <span>OPENING KILLS</span>
                  <strong style={{ color: "#f59e0b" }}>{primary.opening_kills}</strong>
                  <span className="sample-line">FIRST CONTACT PICKS</span>
                </div>
                <div className="sniper-stat">
                  <span>UTILITY CASTS</span>
                  <strong style={{ color: "#34d399" }}>{primary.utility_casts}</strong>
                  <span className="sample-line">VERIFIED ABILITY LOGS</span>
                </div>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
                <button
                  className="holo-toggle-btn active"
                  onClick={() => {
                    playSfx("radar");
                    onDeployToWarRoom(primary.team, primary.top_maps[0]?.map_name);
                  }}
                  type="button"
                >
                  DEPLOY {primary.team.toUpperCase()} TO WAR ROOM →
                </button>
                {primary.top_maps.map((m) => (
                  <button
                    className="preset-chip"
                    key={m.map_name}
                    onClick={() => {
                      playSfx("tick");
                      onDeployToWarRoom(primary.team, m.map_name);
                    }}
                    type="button"
                  >
                    {m.map_name.toUpperCase()} ({m.kills}K)
                  </button>
                ))}
              </div>
            </div>

            {primaryAgent?.full_portrait && (
              <div
                className="player-hero-art"
                aria-hidden="true"
                style={{
                  transform: `translate3d(${(-parallax.x).toFixed(1)}px, ${(-parallax.y).toFixed(1)}px, 0)`,
                  transition: "transform 160ms ease-out",
                }}
              >
                <img
                  alt={primaryAgent.name}
                  className="agent-parallax-img"
                  key={`${primary.player}-${primaryAgent.name}`}
                  src={primaryAgent.full_portrait}
                />
              </div>
            )}
          </article>

          <div className="player-analytics-split">
            <div className="radar-panel">
              <div className="section-title-row" style={{ marginBottom: 4 }}>
                <h3>5-Axis Tactical Radar</h3>
                <span className="section-index">
                  {challenger ? `${primary.player} VS ${challenger.player}` : "NORMALIZED COHORT"}
                </span>
              </div>
              <TacticalRadarChart challenger={challenger} primary={primary} />
              <div style={{ display: "flex", justifyContent: "center", gap: 14, fontFamily: "var(--font-mono)", fontSize: 8.5, marginTop: 4 }}>
                <span style={{ color: "#38bdf8" }}>■ {primary.player.toUpperCase()}</span>
                {challenger ? (
                  <span style={{ color: "#ff707d" }}>■ {challenger.player.toUpperCase()}</span>
                ) : (
                  <span style={{ color: "#64748b" }}>CLICK 1V1 ON ANY PLAYER TO OVERLAY</span>
                )}
              </div>
            </div>

            <div className="radar-panel">
              {challenger ? (
                <>
                  <div className="section-title-row" style={{ marginBottom: 8 }}>
                    <h3>1v1 Head-to-Head Duel</h3>
                    <button className="layer-toggle" onClick={() => setCompareName("")} type="button">
                      CLEAR 1V1 ✕
                    </button>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
                    <strong style={{ color: "#38bdf8", fontFamily: "var(--font-display)", fontSize: 18 }}>{primary.player}</strong>
                    <span style={{ fontFamily: "var(--font-mono)", fontSize: 9, color: "#64748b" }}>VS</span>
                    <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      {challengerAgent?.display_icon && (
                        <img alt={challenger.player} src={challengerAgent.display_icon} style={{ width: 22, height: 22, borderRadius: 2 }} />
                      )}
                      <strong style={{ color: "#ff707d", fontFamily: "var(--font-display)", fontSize: 18 }}>{challenger.player}</strong>
                    </div>
                  </div>
                  <div style={{ display: "grid", gap: 8 }}>
                    {[
                      { label: "K/D RATIO", a: primary.kd, b: challenger.kd, fmt: (v: number) => v.toFixed(2) },
                      { label: "TOTAL KILLS", a: primary.kills, b: challenger.kills, fmt: (v: number) => String(v) },
                      { label: "SNIPER KILLS", a: primary.sniper_kills, b: challenger.sniper_kills, fmt: (v: number) => String(v) },
                      { label: "OPENING KILLS", a: primary.opening_kills, b: challenger.opening_kills, fmt: (v: number) => String(v) },
                      { label: "UTILITY CASTS", a: primary.utility_casts, b: challenger.utility_casts, fmt: (v: number) => String(v) },
                    ].map((row) => {
                      const total = Math.max(0.01, row.a + row.b);
                      const aPct = Math.round((row.a / total) * 100);
                      return (
                        <div key={row.label}>
                          <div style={{ display: "flex", justifyContent: "space-between", fontFamily: "var(--font-mono)", fontSize: 9, marginBottom: 3 }}>
                            <strong style={{ color: row.a >= row.b ? "#38bdf8" : "#94a3b8" }}>{row.fmt(row.a)}</strong>
                            <span style={{ color: "#64748b" }}>{row.label}</span>
                            <strong style={{ color: row.b > row.a ? "#ff707d" : "#94a3b8" }}>{row.fmt(row.b)}</strong>
                          </div>
                          <div style={{ display: "flex", height: 5, background: "rgba(148,163,184,0.16)", overflow: "hidden" }}>
                            <div className="smooth-bar" style={{ width: `${aPct}%`, background: "#00aeef" }} />
                            <div className="smooth-bar" style={{ width: `${100 - aPct}%`, background: "#ff4655" }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              ) : (
                <>
                  <div className="section-title-row" style={{ marginBottom: 8 }}>
                    <h3>Top Highlight Proof Rounds</h3>
                    <span className="section-index">60FPS REPLAY</span>
                  </div>
                  <p className="muted-copy" style={{ marginBottom: 10 }}>
                    Click any verified multi-kill or sniper round below to launch straight into 60fps broadcast replay.
                  </p>
                  {primary.highlight_rounds.length === 0 ? (
                    <p className="muted-copy">No recorded elimination rounds for this player in the local corpus.</p>
                  ) : (
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 6 }}>
                      {primary.highlight_rounds.map((ev, idx) => {
                        const mapAsset = findMapAsset(riotAssets, ev.map_name);
                        const kCount = ev.kills_in_round ?? 0;
                        const opCount = ev.sniper_kills_in_round ?? 0;
                        return (
                          <button
                            className="matchup-launch-card"
                            key={`${ev.series_id}-${ev.map_name}-${ev.round_number}-${idx}`}
                            onClick={() => {
                              playSfx("radar");
                              onWatchHighlight(ev);
                            }}
                            style={{ minHeight: 50, padding: "6px 10px" }}
                            type="button"
                          >
                            {mapAsset?.splash && (
                              <span
                                aria-hidden="true"
                                className="matchup-launch-bg"
                                style={{ backgroundImage: `url("${mapAsset.splash}")`, opacity: 0.34 }}
                              />
                            )}
                            <span className="matchup-launch-content">
                              <span style={{ display: "grid", gap: 2 }}>
                                <strong style={{ color: "#f8fafc", fontSize: 11 }}>
                                  {ev.map_name.toUpperCase()} · R{ev.round_number}
                                </strong>
                                <span style={{ fontSize: 8.5, color: "#cbd5e1" }}>
                                  {kCount > 0 ? `${kCount}K ROUND` : "HIGHLIGHT"}{opCount > 0 ? ` · ${opCount} OP` : ""}
                                </span>
                              </span>
                              <strong style={{ color: "#38bdf8", fontSize: 10 }}>▶ WATCH</strong>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    
      {primary && (
        <AgentWalkoutStage
          agent={primaryAgent}
          kdRatio={primary.kd_ratio}
          key={primary.player}
          openingKills={primary.opening_kills}
          playerName={primary.player}
          primaryAgentName={primary.primary_agent}
          teamName={primary.team}
        />
      )}
    </section>
  );
}
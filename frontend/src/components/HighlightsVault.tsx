"use client";
/* eslint-disable @next/next/no-img-element */

import { useEffect, useState } from "react";
import {
  getHighlightsVault,
  type HighlightCategory,
  type HighlightReelItem,
  type HighlightsVaultResponse,
  type RiotAssetBundle,
  type RoundEvidence,
} from "@/lib/api";
import { findAgentAsset, findMapAsset, findWeaponAsset } from "@/lib/assets";
import { playSfx } from "@/lib/sfx";

interface HighlightsVaultProps {
  teams: string[];
  riotAssets: RiotAssetBundle | null;
  onWatchReplay: (round: RoundEvidence, teamHint?: string) => void;
}

const CATEGORIES: Array<{ id: HighlightCategory; label: string }> = [
  { id: "all", label: "ALL CLIPS" },
  { id: "ace_4k", label: "4K / ACE" },
  { id: "op_lockdown", label: "OP LOCKDOWN" },
  { id: "eco_upset", label: "ECO UPSETS" },
  { id: "multi_3k", label: "3K MULTI-KILLS" },
];

const VAULT_CACHE = new Map<string, HighlightsVaultResponse>();

const BADGE_COLORS: Record<HighlightReelItem["category"], string> = {
  ace_4k: "#f59e0b",
  op_lockdown: "#ff4655",
  eco_upset: "#10b981",
  multi_3k: "#00aeef",
};

export default function HighlightsVault({
  teams,
  riotAssets,
  onWatchReplay,
}: HighlightsVaultProps) {
  const [category, setCategory] = useState<HighlightCategory>("all");
  const [teamFilter, setTeamFilter] = useState("all");
  const fetchKey = `${category}|${teamFilter}`;
  const [vaultState, setVaultState] = useState<{ key: string; data: HighlightsVaultResponse | null }>(() => ({
    key: VAULT_CACHE.has("all|all") ? "all|all" : "",
    data: VAULT_CACHE.get("all|all") ?? null,
  }));

  const cached = VAULT_CACHE.get(fetchKey) ?? null;
  const vault = cached ?? vaultState.data;
  const loading = !cached && vaultState.key !== fetchKey;

  useEffect(() => {
    if (VAULT_CACHE.has(fetchKey)) return;
    let active = true;
    getHighlightsVault({ category, team: teamFilter, limit: 36 })
      .then((res) => {
        VAULT_CACHE.set(fetchKey, res);
        if (active) setVaultState({ key: fetchKey, data: res });
      })
      .catch(() => {
        if (active) setVaultState((prev) => ({ key: fetchKey, data: prev.data }));
      });
    return () => {
      active = false;
    };
  }, [category, teamFilter, fetchKey]);

  const sortedTeams = [...teams].sort((a, b) =>
    a.toLowerCase() === "cloud9" ? -1 : b.toLowerCase() === "cloud9" ? 1 : a.localeCompare(b),
  );

  return (
    <section className="highlights-studio" aria-label="VCT Highlights Cinema Vault">
      <div className="veto-header-bar">
        <div>
          <div className="eyebrow">AUTO-MINED GRID TELEMETRY REELS</div>
          <h2 style={{ margin: 0, fontFamily: "var(--font-display)", fontSize: 22, letterSpacing: "0.05em" }}>
            HIGHLIGHTS CINEMA VAULT
          </h2>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          {CATEGORIES.map((cat) => {
            const cnt = vault?.counts?.[cat.id];
            return (
              <button
                className={`segment${category === cat.id ? " active" : ""}`}
                key={cat.id}
                onClick={() => {
                  playSfx("tick");
                  setCategory(cat.id);
                }}
                type="button"
              >
                {cat.label}{cnt != null ? ` (${cnt})` : ""}
              </button>
            );
          })}
          <select
            aria-label="Filter highlights by team"
            className="speed-select"
            onChange={(e) => {
              playSfx("tick");
              setTeamFilter(e.target.value);
            }}
            value={teamFilter}
          >
            <option value="all">ALL TEAMS</option>
            {sortedTeams.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </div>
      </div>

      {loading && !vault ? (
        <div className="intel-empty">
          <span className="empty-crosshair">▶</span>
          <strong>MINING 718 ROUNDS & 5,028 KILLS</strong>
          <span>Indexing 4K masterclasses, Operator lockdowns, and eco upsets...</span>
        </div>
      ) : (vault?.highlights.length ?? 0) === 0 ? (
        <div className="intel-empty">
          <span className="empty-crosshair">▶</span>
          <strong>NO HIGHLIGHTS MATCH THIS FILTER</strong>
          <span>Try switching back to ALL CLIPS or ALL TEAMS.</span>
        </div>
      ) : (
        <div className="highlights-grid">
          {(vault?.highlights ?? []).map((item) => {
            const mapAsset = findMapAsset(riotAssets, item.map_name);
            const agentAsset = findAgentAsset(riotAssets, item.agent);
            const weaponAsset = findWeaponAsset(riotAssets, item.weapon);
            const accent = BADGE_COLORS[item.category];
            const weaponIcon = weaponAsset?.kill_stream_icon || weaponAsset?.display_icon;

            return (
              <article
                className="highlight-card"
                key={item.id}
                onClick={() => {
                  playSfx("radar");
                  onWatchReplay(
                    {
                      series_id: item.series_id,
                      map_name: item.map_name,
                      round_number: item.round_number,
                    },
                    item.featured_team,
                  );
                }}
                role="button"
                style={{ borderTop: `2px solid ${accent}` }}
                tabIndex={0}
              >
                <div className="highlight-card-hero">
                  {mapAsset?.splash && (
                    <span
                      aria-hidden="true"
                      className="veto-map-bg"
                      style={{ backgroundImage: `url("${mapAsset.splash}")`, opacity: 0.48 }}
                    />
                  )}
                  <span aria-hidden="true" className="veto-map-scrim" />
                  <div className="highlight-hero-top">
                    <span
                      style={{
                        padding: "2px 7px",
                        background: `${accent}26`,
                        border: `1px solid ${accent}`,
                        color: "#ffffff",
                        fontFamily: "var(--font-mono)",
                        fontSize: 8.5,
                        fontWeight: 800,
                        letterSpacing: "0.08em",
                      }}
                    >
                      {item.badge}
                    </span>
                    <span style={{ fontFamily: "var(--font-mono)", fontSize: 9, color: "#cbd5e1", fontWeight: 700 }}>
                      {item.map_name.toUpperCase()} · R{item.round_number}
                    </span>
                  </div>

                  <div className="highlight-hero-bottom">
                    {agentAsset?.display_icon ? (
                      <img
                        alt={item.agent ?? item.featured_player}
                        src={agentAsset.display_icon}
                        style={{
                          width: 36,
                          height: 36,
                          borderRadius: 3,
                          border: `1px solid ${agentAsset.accent_color}`,
                          background: "#07090f",
                        }}
                      />
                    ) : (
                      <span className="picker-monogram" style={{ width: 36, height: 36 }}>
                        {item.featured_player.slice(0, 2).toUpperCase()}
                      </span>
                    )}
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <strong style={{ display: "block", fontFamily: "var(--font-display)", fontSize: 18, color: "#f8fafc", letterSpacing: "0.03em", lineHeight: 1.05 }}>
                        {item.title}
                      </strong>
                      <span style={{ fontFamily: "var(--font-mono)", fontSize: 8.5, color: "#9aa6ba" }}>
                        {item.subtitle}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="highlight-card-footer">
                  <div style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
                    {weaponIcon && (
                      <img
                        alt={item.weapon ?? "weapon"}
                        src={weaponIcon}
                        style={{ height: 13, width: "auto", maxWidth: 44, objectFit: "contain", opacity: 0.92 }}
                      />
                    )}
                    <span style={{ fontFamily: "var(--font-mono)", fontSize: 8.5, color: "#94a3b8" }}>
                      {item.attack_economy.toUpperCase()} vs {item.defense_economy.toUpperCase()}
                    </span>
                  </div>
                  <span style={{ fontFamily: "var(--font-mono)", fontSize: 9, fontWeight: 800, color: "#38bdf8" }}>
                    ▶ WATCH 60FPS
                  </span>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
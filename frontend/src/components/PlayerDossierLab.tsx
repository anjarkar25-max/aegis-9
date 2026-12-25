"use client";

import { useEffect, useMemo, useState } from "react";
import {
  getMaps,
  getPlayersProfile,
  type MapInfo,
  type PlayerDossier,
  type RoundEvidence,
  type RiotAssetBundle,
} from "@/lib/api";
import ChampionPlayersStage, {
  type ChampionHighlight,
  type ChampionPlayer,
} from "@/components/ChampionPlayersStage";

interface PlayerDossierLabProps {
  players: PlayerDossier[];
  loading: boolean;
  riotAssets: RiotAssetBundle | null;
  onWatchHighlight: (round: RoundEvidence) => void;
  onDeployToWarRoom: (team: string, mapName?: string) => void;
}

function asNum(val: unknown, fallback = 0): number {
  return typeof val === "number" && Number.isFinite(val) ? val : fallback;
}

function asStr(val: unknown, fallback = ""): string {
  return typeof val === "string" && val.trim() ? val.trim() : fallback;
}

function normalizePlayer(raw: PlayerDossier): ChampionPlayer {
  const rec = raw as unknown as Record<string, unknown>;
  const kills = asNum(rec.kills, 0);
  const deaths = asNum(rec.deaths, 0);
  const kd = asNum(rec.kd_ratio ?? rec.kd ?? rec.k_d, kills / Math.max(1, deaths));
  const openingKills = asNum(rec.opening_kills ?? rec.first_kills ?? rec.first_bloods ?? rec.fk, 0);
  const sniperKills = asNum(rec.sniper_kills ?? rec.op_kills ?? rec.operator_kills, 0);
  const rounds = asNum(rec.rounds_played ?? rec.rounds_indexed ?? rec.total_rounds ?? rec.rounds ?? rec.sample_rounds ?? rec.round_count, 0);
  const mapsPlayed = asNum(rec.maps_played ?? rec.maps_indexed ?? rec.unique_maps ?? rec.maps_count ?? (Array.isArray(rec.maps) ? rec.maps.length : rec.maps), 0);

  const primaryAgent = asStr(rec.primary_agent, "Jett");
  const candidateAgentSrc =
    rec.agent_pool ??
    rec.agent_breakdown ??
    rec.agents ??
    rec.top_agents ??
    rec.played_agents ??
    rec.most_played_agents ??
    [];
  const rawAgents: string[] = Array.isArray(candidateAgentSrc)
    ? candidateAgentSrc
        .map((a) =>
          typeof a === "string"
            ? a
            : asStr(
                (a as Record<string, unknown>)?.agent ??
                  (a as Record<string, unknown>)?.agent_name ??
                  (a as Record<string, unknown>)?.name,
              ),
        )
        .filter(Boolean)
    : candidateAgentSrc && typeof candidateAgentSrc === "object"
      ? Object.keys(candidateAgentSrc as Record<string, unknown>).filter(Boolean)
      : [];
  const agentList = Array.from(new Set([primaryAgent, ...rawAgents]));

  const primaryWeapon = asStr(rec.primary_weapon ?? rec.signature_weapon ?? rec.top_weapon, "Vandal");

  const candidateHlSrc =
    rec.top_rounds ??
    rec.highlight_rounds ??
    rec.highlights ??
    rec.proof_rounds ??
    rec.top_highlights ??
    rec.signature_rounds ??
    rec.multi_kill_rounds ??
    rec.key_rounds ??
    [];
  const rawHighlights = Array.isArray(candidateHlSrc)
    ? (candidateHlSrc as Array<Record<string, unknown>>)
    : [];

  const highlights: ChampionHighlight[] = rawHighlights.map((h, idx) => {
    const mapName = asStr(h.map_name ?? h.map, "Ascent");
    const roundNumber = asNum(h.round_number ?? h.round, 1);
    const seriesId = asStr(h.series_id, "");
    const gameId = asStr(h.game_id, "");
    const killsInRound = asNum(h.kills_in_round ?? h.kills ?? h.kill_count, 4);
    const sKills = asNum(h.sniper_kills ?? h.op_kills, 0);
    const label = asStr(
      h.summary ?? h.headline ?? h.label,
      `${killsInRound}K impact round${sKills > 0 ? ` (${sKills} OP)` : ""}`,
    );
    return {
      id: `${seriesId || mapName}-${roundNumber}-${idx}`,
      mapName,
      roundNumber,
      seriesId,
      gameId,
      killsInRound,
      sniperKills: sKills,
      label,
      raw: h,
    };
  });

  const radarRaw = (rec.radar ?? {}) as Record<string, unknown>;
  return {
    player: asStr(rec.player, "PLAYER"),
    team: asStr(rec.team, "VCT"),
    primaryAgent,
    agents: agentList,
    primaryWeapon,
    rounds,
    mapsPlayed,
    kills,
    deaths,
    kd,
    openingKills,
    sniperKills,
    radar: {
      fragging: asNum(radarRaw.fragging, 60),
      sniper: asNum(radarRaw.sniper, 45),
      opening: asNum(radarRaw.opening, 55),
      utility: asNum(radarRaw.utility, 50),
      survival: asNum(radarRaw.survival, 55),
    },
    highlights,
    raw,
  };
}

export default function PlayerDossierLab({ players, loading, riotAssets, onWatchHighlight, onDeployToWarRoom }: PlayerDossierLabProps) {
  const [fetched, setFetched] = useState<{ loaded: boolean; items: PlayerDossier[] }>({
    loaded: false,
    items: [],
  });
  const [fetchedMaps, setFetchedMaps] = useState<MapInfo[]>([]);

  const externalPlayers = players;
  const shouldFetch = !Array.isArray(externalPlayers) || externalPlayers.length === 0;

  useEffect(() => {
    if (!shouldFetch) return;
    let active = true;
    getPlayersProfile({ limit: 60 })
      .then((res) => {
        if (active) setFetched({ loaded: true, items: res.players ?? [] });
      })
      .catch(() => {
        if (active) setFetched((prev) => ({ ...prev, loaded: true }));
      });
    return () => {
      active = false;
    };
  }, [shouldFetch]);

  const normalized = useMemo(() => {
    const src = Array.isArray(externalPlayers) && externalPlayers.length > 0 ? externalPlayers : fetched.items;
    return src.map(normalizePlayer);
  }, [externalPlayers, fetched.items]);

  useEffect(() => {
    let active = true;
    getMaps()
      .then((res) => {
        const list = Array.isArray(res) ? res : (res as { maps?: MapInfo[] })?.maps ?? [];
        if (active && list.length > 0) setFetchedMaps(list);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const resolvedMaps: MapInfo[] = fetchedMaps;
  const isLoading = Boolean(loading) || (shouldFetch && !fetched.loaded);
  

  return (
    <ChampionPlayersStage
      loading={isLoading}
      maps={resolvedMaps}
      onLaunchHighlight={(hl) => {
        onWatchHighlight?.(hl.raw as never);
      }}
      players={normalized}
      riotAssets={riotAssets ?? null}
    />
  );
}

"use client";

import { useEffect, useMemo, useState } from "react";
import {
  getMaps,
  getPlayersProfile,
  type MapInfo,
  type PlayerAbilityIntel,
  type PlayerAgentStat,
  type PlayerCinemaReel,
  type PlayerDossier,
  type PlayerDnaProfile,
  type PlayerRadarAxes,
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
  activeTeam?: string;
  activeOpponentTeam?: string;
  onWatchHighlight: (round: RoundEvidence) => void;
  onDeployToWarRoom: (team: string, mapName?: string) => void;
  onInspectPlayer?: (player: string, team: string) => void;
}

function asNum(val: unknown, fallback = 0): number {
  return typeof val === "number" && Number.isFinite(val) ? val : fallback;
}

function asStr(val: unknown, fallback = ""): string {
  return typeof val === "string" && val.trim() ? val.trim() : fallback;
}

function formatClock(seconds: number): string {
  const elapsed = Math.floor(seconds);
  return `${Math.floor(elapsed / 60).toString().padStart(2, "0")}:${(elapsed % 60).toString().padStart(2, "0")}`;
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
    rec.agents ??
    rec.agent_breakdown ??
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
  const agentList = Array.from(new Set([primaryAgent, ...rawAgents].filter(Boolean)));

  const rawPrimaryWeapon = asStr(rec.primary_weapon ?? rec.signature_weapon ?? rec.top_weapon);
  const hasSignatureWeapon = rawPrimaryWeapon !== "" && !["unclassified", "unknown", "none", "n/a"].includes(rawPrimaryWeapon.toLowerCase());
  const primaryWeapon = hasSignatureWeapon ? rawPrimaryWeapon : "WEAPON UNRECORDED";

  const cinemaReels = Array.isArray(rec.cinema_reels) ? (rec.cinema_reels as PlayerCinemaReel[]) : [];
  const candidateHlSrc =
    (cinemaReels.length > 0 ? cinemaReels : null) ??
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
    const mapName = asStr(h.map_name ?? h.map, "Unknown");
    const roundNumber = asNum(h.round_number ?? h.round, 0);
    const seriesId = asStr(h.series_id, "");
    const gameId = asStr(h.game_id, "");
    const killsInRound = asNum(h.kill_count ?? h.kills_in_round ?? h.kills, 0);
    const sKills = asNum(h.sniper_kills ?? h.op_kills, 0);
    const clockSeconds = asNum(h.clock_seconds, 0);
    const impactTag = asStr(h.impact_tag) || null;
    const rawWeapon = asStr(h.weapon_name ?? h.weapon);
    const missingWeapon = !rawWeapon || ["unclassified", "unknown", "none", "n/a"].includes(rawWeapon.toLowerCase());
    const isOpReel = impactTag?.toUpperCase() === "OP MULTI-KILL";
    const weaponName = missingWeapon ? (isOpReel ? "Operator" : primaryWeapon) : rawWeapon;
    const weaponSource = missingWeapon
      ? isOpReel ? "operator_fallback" : hasSignatureWeapon ? "signature_fallback" : "display_fallback"
      : asStr(h.weapon_source, "round_kill");
    const label = asStr(
      h.highlight_note ?? h.summary ?? h.headline ?? h.label,
      asStr(h.impact_tag, `${killsInRound}K round evidence`),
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
      impactTag,
      weaponName,
      weaponSource,
      tacticalSubtitle: asStr(h.tactical_subtitle) || null,
      clockStr: clockSeconds > 0 ? asStr(h.clock_str) || formatClock(clockSeconds) : null,
      highlightNote: asStr(h.highlight_note ?? h.summary ?? h.headline) || null,
      raw: h,
    };
  });

  const radarRaw = (rec.radar ?? {}) as Record<string, unknown>;
  const radarAxesRaw = (rec.radar_axes ?? {}) as Record<string, unknown>;
  const agentStats = Array.isArray(rec.agent_stats)
    ? (rec.agent_stats as Array<Record<string, unknown>>).flatMap((item): PlayerAgentStat[] => {
        const agent = asStr(item.agent);
        if (!agent) return [];
        return [{
          agent,
          kills: asNum(item.kills),
          deaths: asNum(item.deaths),
          kd: asNum(item.kd),
          opening_kills: asNum(item.opening_kills),
          sniper_kills: asNum(item.sniper_kills),
          utility_casts_per_round: asNum(item.utility_casts_per_round),
          rounds_played: asNum(item.rounds_played),
          top_map: asStr(item.top_map) || null,
          observed: item.observed as PlayerAgentStat["observed"],
          projection: item.projection as PlayerAgentStat["projection"],
          sample: item.sample as PlayerAgentStat["sample"],
        }];
      })
    : [];
  const abilityIntel = Array.isArray(rec.ability_intel)
    ? (rec.ability_intel as PlayerAbilityIntel[])
    : [];
  const dnaRaw = (rec.dna_profile ?? {}) as Record<string, unknown>;
  const dnaProfile: PlayerDnaProfile = {
    tags: Array.isArray(dnaRaw.tags) ? dnaRaw.tags.filter((tag): tag is string => typeof tag === "string") : [],
    comfort_map: asStr(dnaRaw.comfort_map) || null,
    deadliest_zone: asStr(dnaRaw.deadliest_zone) || null,
    deadliest_zone_status: asStr(dnaRaw.deadliest_zone_status),
    duel_win_rate: typeof dnaRaw.duel_win_rate === "number" ? dnaRaw.duel_win_rate : null,
    role: asStr(dnaRaw.role) || null,
    is_op_threat: dnaRaw.is_op_threat === true,
    deadliest_zone_sample_count: asNum(dnaRaw.deadliest_zone_sample_count),
    sample_counts: dnaRaw.sample_counts as PlayerDnaProfile["sample_counts"],
    clutch_trade_available: dnaRaw.clutch_trade_available === true,
  };
  const radarAxes: PlayerRadarAxes = {
    fragger: asNum(radarAxesRaw.fragger, asNum(radarRaw.fragging)),
    sniper: asNum(radarAxesRaw.sniper, asNum(radarRaw.sniper)),
    opener: asNum(radarAxesRaw.opener, asNum(radarRaw.opening)),
    survival: asNum(radarAxesRaw.survival, asNum(radarRaw.survival)),
    utility_tempo: asNum(radarAxesRaw.utility_tempo, asNum(radarRaw.utility)),
    clutch_trade: asNum(radarAxesRaw.clutch_trade),
  };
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
    utilityCastsPerRound: asNum(rec.utility_casts) / Math.max(1, rounds),
    radar: {
      fragger: radarAxes.fragger,
      fragging: radarAxes.fragger,
      sniper: radarAxes.sniper,
      opener: radarAxes.opener,
      opening: radarAxes.opener,
      utilityTempo: radarAxes.utility_tempo,
      utility: radarAxes.utility_tempo,
      survival: radarAxes.survival,
      clutchTrade: radarAxes.clutch_trade,
    },
    radarAxes,
    agentStats,
    abilityIntel,
    dnaProfile,
    highlights,
    raw,
  };
}

export default function PlayerDossierLab({
  players,
  loading,
  riotAssets,
  activeTeam,
  activeOpponentTeam,
  onWatchHighlight,
  onDeployToWarRoom,
  onInspectPlayer,
}: PlayerDossierLabProps) {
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
      activeTeam={activeTeam}
      activeOpponentTeam={activeOpponentTeam}
      onDeployToWarRoom={onDeployToWarRoom}
      onInspectPlayer={onInspectPlayer}
      onLaunchHighlight={(hl) => {
        onWatchHighlight?.(hl.raw as never);
      }}
      players={normalized}
      riotAssets={riotAssets ?? null}
    />
  );
}

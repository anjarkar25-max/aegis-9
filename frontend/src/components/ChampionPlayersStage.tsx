"use client";
import HeroStage3D from "@/components/HeroStage3D";
import { resolveAgentCatalog, resolveAgentRole } from "@/lib/valorantCatalog";
/* eslint-disable @next/next/no-img-element */

import { useEffect, useMemo, useRef, useState } from "react";
import type {
  MapInfo,
  PlayerAbilityIntel,
  PlayerAgentStat,
  PlayerDnaProfile,
  PlayerRadarAxes,
  RiotAssetBundle,
} from "@/lib/api";
import { findAgentAsset } from "@/lib/assets";
import { playSfx } from "@/lib/sfx";
import { resolveTeamAtmosphere } from "@/lib/teamTheme";
import Stage3DBackdrop from "@/components/Stage3DBackdrop";

export interface ChampionHighlight {
  id: string;
  mapName: string;
  roundNumber: number;
  seriesId: string;
  gameId: string;
  killsInRound: number;
  sniperKills: number;
  impactTag: string | null;
  weaponName: string | null;
  weaponSource: string | null;
  tacticalSubtitle: string | null;
  clockStr: string | null;
  highlightNote: string | null;
  label: string;
  raw: unknown;
}

export interface ChampionPlayer {
  player: string;
  team: string;
  primaryAgent: string;
  agents: string[];
  primaryWeapon: string;
  rounds: number;
  mapsPlayed: number;
  kills: number;
  deaths: number;
  kd: number;
  openingKills: number;
  sniperKills: number;
  utilityCastsPerRound: number;
  agentStats: PlayerAgentStat[];
  abilityIntel: PlayerAbilityIntel[];
  dnaProfile: PlayerDnaProfile;
  radarAxes: PlayerRadarAxes;
  radar: {
    fragger: number;
    fragging: number;
    sniper: number;
    opener: number;
    opening: number;
    utilityTempo: number;
    utility: number;
    survival: number;
    clutchTrade: number;
  };
  highlights: ChampionHighlight[];
  raw: unknown;
}

interface ChampionPlayersStageProps {
  players: ChampionPlayer[];
  loading: boolean;
  riotAssets: RiotAssetBundle | null;
  maps: MapInfo[];
  activeTeam?: string;
  activeOpponentTeam?: string;
  onLaunchHighlight?: (hl: ChampionHighlight, player: ChampionPlayer) => void;
  onDeployToWarRoom?: (team: string, mapName?: string) => void;
  onInspectPlayer?: (player: string, team: string) => void;
}

type AbilityAction = "entrance" | "idle" | "leap" | "dash" | "ult" | "spin";

interface AgentKitTheme {
  glow: string;
  secondary: string;
  role: string;
  qLabel: string;
  eLabel: string;
  xLabel: string;
}


const OFFICIAL_AGENT_FULLBODY: Record<string, string> = {
  astra: "https://media.valorant-api.com/agents/41fb69c1-4189-7b37-f117-bcaf1e96f1bf/fullportrait.png",
  breach: "https://media.valorant-api.com/agents/5f8d3a7f-467b-97f3-062c-13acf203c006/fullportrait.png",
  brimstone: "https://media.valorant-api.com/agents/9f0d8ba9-4140-b941-57d3-a7ad57c6b417/fullportrait.png",
  chamber: "https://media.valorant-api.com/agents/22697a3d-45bf-8dd7-4fec-84a9e28c69d7/fullportrait.png",
  clove: "https://media.valorant-api.com/agents/1dbf2edd-4729-0984-3115-daa5eed44993/fullportrait.png",
  cypher: "https://media.valorant-api.com/agents/117ed9e3-49f3-6512-3ccf-0cada7e3823b/fullportrait.png",
  deadlock: "https://media.valorant-api.com/agents/cc8b64c8-4b25-4ff9-6e7f-37b4da43d235/fullportrait.png",
  fade: "https://media.valorant-api.com/agents/dade69b4-4f5a-8528-247b-219e5a1facd6/fullportrait.png",
  gekko: "https://media.valorant-api.com/agents/e370fa57-4757-3604-3648-499e1f642d3f/fullportrait.png",
  harbor: "https://media.valorant-api.com/agents/95b78ed7-4637-86d9-7e41-71ba8c293152/fullportrait.png",
  hush: "https://media.valorant-api.com/agents/ddd5a15c-4fbe-42fa-3789-11a55ca5ee04/fullportrait.png",
  iso: "https://media.valorant-api.com/agents/0e38b510-41a8-5780-5e8f-568b2a4f2d6c/fullportrait.png",
  jett: "https://media.valorant-api.com/agents/add6443a-41bd-e414-f6ad-e58d267f4e95/fullportrait.png",
  kayo: "https://media.valorant-api.com/agents/601dbbe7-43ce-be57-2a40-4abd24953621/fullportrait.png",
  "kay/o": "https://media.valorant-api.com/agents/601dbbe7-43ce-be57-2a40-4abd24953621/fullportrait.png",
  killjoy: "https://media.valorant-api.com/agents/1e58de9c-4950-5125-93e9-a0aee9f98746/fullportrait.png",
  miks: "https://media.valorant-api.com/agents/7c8a4701-4de6-9355-b254-e09bc2a34b72/fullportrait.png",
  neon: "https://media.valorant-api.com/agents/bb2a4828-46eb-8cd1-e765-15848195d751/fullportrait.png",
  omen: "https://media.valorant-api.com/agents/8e253930-4c05-31dd-1b6c-968525494517/fullportrait.png",
  phoenix: "https://media.valorant-api.com/agents/eb93336a-449b-9c1b-0a54-a891f7921d69/fullportrait.png",
  raze: "https://media.valorant-api.com/agents/f94c3b30-42be-e959-889c-5aa313dba261/fullportrait.png",
  reyna: "https://media.valorant-api.com/agents/a3bfb853-43b2-7238-a4f1-ad90e9e46bcc/fullportrait.png",
  sage: "https://media.valorant-api.com/agents/569fdd95-4d10-43ab-ca70-79becc718b46/fullportrait.png",
  skye: "https://media.valorant-api.com/agents/6f2a04ca-43e0-be17-7f36-b3908627744d/fullportrait.png",
  sova: "https://media.valorant-api.com/agents/320b2a48-4d9b-a075-30f1-1f93a9b638fa/fullportrait.png",
  tejo: "https://media.valorant-api.com/agents/b444168c-4e35-8076-db47-ef9bf368f384/fullportrait.png",
  veto: "https://media.valorant-api.com/agents/92eeef5d-43b5-1d4a-8d03-b3927a09034b/fullportrait.png",
  viper: "https://media.valorant-api.com/agents/707eab51-4836-f488-046a-cda6bf494859/fullportrait.png",
  vyse: "https://media.valorant-api.com/agents/efba5359-4016-a1e5-7626-b1ae76895940/fullportrait.png",
  waylay: "https://media.valorant-api.com/agents/df1cb487-4902-002e-5c17-d28e83e78588/fullportrait.png",
  yoru: "https://media.valorant-api.com/agents/7f94d92c-4234-0a36-9646-3a87eb8b5c89/fullportrait.png",
};


const OFFICIAL_AGENT_ICONS_STAGE: Record<string, string> = {
  astra: "https://media.valorant-api.com/agents/41fb69c1-4189-7b37-f117-bcaf1e96f1bf/displayicon.png",
  breach: "https://media.valorant-api.com/agents/5f8d3a7f-467b-97f3-062c-13acf203c006/displayicon.png",
  brimstone: "https://media.valorant-api.com/agents/9f0d8ba9-4140-b941-57d3-a7ad57c6b417/displayicon.png",
  chamber: "https://media.valorant-api.com/agents/22697a3d-45bf-8dd7-4fec-84a9e28c69d7/displayicon.png",
  clove: "https://media.valorant-api.com/agents/1dbf2edd-4729-0984-3115-daa5eed44993/displayicon.png",
  cypher: "https://media.valorant-api.com/agents/117ed9e3-49f3-6512-3ccf-0cada7e3823b/displayicon.png",
  deadlock: "https://media.valorant-api.com/agents/cc8b64c8-4b25-4ff9-6e7f-37b4da43d235/displayicon.png",
  fade: "https://media.valorant-api.com/agents/dade69b4-4f5a-8528-247b-219e5a1facd6/displayicon.png",
  gekko: "https://media.valorant-api.com/agents/e370fa57-4757-3604-3648-499e1f642d3f/displayicon.png",
  harbor: "https://media.valorant-api.com/agents/95b78ed7-4637-86d9-7e41-71ba8c293152/displayicon.png",
  hush: "https://media.valorant-api.com/agents/ddd5a15c-4fbe-42fa-3789-11a55ca5ee04/displayicon.png",
  iso: "https://media.valorant-api.com/agents/0e38b510-41a8-5780-5e8f-568b2a4f2d6c/displayicon.png",
  jett: "https://media.valorant-api.com/agents/add6443a-41bd-e414-f6ad-e58d267f4e95/displayicon.png",
  kayo: "https://media.valorant-api.com/agents/601dbbe7-43ce-be57-2a40-4abd24953621/displayicon.png",
  "kay/o": "https://media.valorant-api.com/agents/601dbbe7-43ce-be57-2a40-4abd24953621/displayicon.png",
  killjoy: "https://media.valorant-api.com/agents/1e58de9c-4950-5125-93e9-a0aee9f98746/displayicon.png",
  miks: "https://media.valorant-api.com/agents/7c8a4701-4de6-9355-b254-e09bc2a34b72/displayicon.png",
  neon: "https://media.valorant-api.com/agents/bb2a4828-46eb-8cd1-e765-15848195d751/displayicon.png",
  omen: "https://media.valorant-api.com/agents/8e253930-4c05-31dd-1b6c-968525494517/displayicon.png",
  phoenix: "https://media.valorant-api.com/agents/eb93336a-449b-9c1b-0a54-a891f7921d69/displayicon.png",
  raze: "https://media.valorant-api.com/agents/f94c3b30-42be-e959-889c-5aa313dba261/displayicon.png",
  reyna: "https://media.valorant-api.com/agents/a3bfb853-43b2-7238-a4f1-ad90e9e46bcc/displayicon.png",
  sage: "https://media.valorant-api.com/agents/569fdd95-4d10-43ab-ca70-79becc718b46/displayicon.png",
  skye: "https://media.valorant-api.com/agents/6f2a04ca-43e0-be17-7f36-b3908627744d/displayicon.png",
  sova: "https://media.valorant-api.com/agents/320b2a48-4d9b-a075-30f1-1f93a9b638fa/displayicon.png",
  tejo: "https://media.valorant-api.com/agents/b444168c-4e35-8076-db47-ef9bf368f384/displayicon.png",
  veto: "https://media.valorant-api.com/agents/92eeef5d-43b5-1d4a-8d03-b3927a09034b/displayicon.png",
  viper: "https://media.valorant-api.com/agents/707eab51-4836-f488-046a-cda6bf494859/displayicon.png",
  vyse: "https://media.valorant-api.com/agents/efba5359-4016-a1e5-7626-b1ae76895940/displayicon.png",
  waylay: "https://media.valorant-api.com/agents/df1cb487-4902-002e-5c17-d28e83e78588/displayicon.png",
  yoru: "https://media.valorant-api.com/agents/7f94d92c-4234-0a36-9646-3a87eb8b5c89/displayicon.png",
};

function resolveAgentChipIcon(asset: { display_icon?: string | null } | null, agentName: string): string {
  const key = agentName.trim().toLowerCase();
  return OFFICIAL_AGENT_ICONS_STAGE[key] || asset?.display_icon || OFFICIAL_AGENT_ICONS_STAGE.jett;
}

function resolveGuaranteedFullPortrait(
  asset: { full_portrait?: string | null; bust_portrait?: string | null; display_icon?: string | null } | null,
  agentName: string,
): string {
  const cat = resolveAgentCatalog(agentName);
  const key = agentName.trim().toLowerCase();
  return OFFICIAL_AGENT_FULLBODY[key] || cat.fullPortrait || asset?.full_portrait || asset?.bust_portrait || cat.faceCard;
}

function ResilientStagePortrait({
  source,
  agentName,
  alt,
  className,
}: {
  source: string;
  agentName: string;
  alt: string;
  className: string;
}) {
  const catalog = resolveAgentCatalog(agentName);
  const sources = Array.from(new Set([source, catalog.fullPortrait, catalog.faceCard].filter(Boolean)));
  const [sourceIndex, setSourceIndex] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const currentSource = sources[sourceIndex];
  if (!currentSource) {
    return (
      <div aria-label={`${alt} portrait unavailable`} className={`${className} champ-portrait-error`} role="img">
        <span>{agentName.toUpperCase()}</span>
        <small>PORTRAIT UNAVAILABLE</small>
      </div>
    );
  }
  return (
    <div className="champ-stage-portrait-slot">
      {!loaded && (
        <div aria-hidden="true" className="champ-stage-portrait-loading">
          <strong>{agentName.toUpperCase()}</strong>
          <small>LOADING OFFICIAL PORTRAIT</small>
        </div>
      )}
      <img
        alt={alt}
        className={className}
        onError={() => {
          setLoaded(false);
          setSourceIndex((index) => index + 1);
        }}
        onLoad={() => setLoaded(true)}
        referrerPolicy="no-referrer"
        src={currentSource}
      />
    </div>
  );
}

function getTacticalReelSubtitle(highlight: ChampionHighlight): string {
  const weapon = highlight.weaponSource === "operator_fallback"
    ? "SNIPER WEAPON UNRECORDED"
    : highlight.weaponSource === "signature_fallback"
      ? `SIGNATURE PROFILE ${highlight.weaponName || "WEAPON UNRECORDED"}`
      : highlight.weaponSource === "display_fallback"
        ? `DISPLAY PROFILE ${highlight.weaponName || "WEAPON UNRECORDED"}`
        : highlight.weaponName || "WEAPON UNRECORDED";
  const tag = highlight.impactTag?.toUpperCase();
  if (tag === "OP MULTI-KILL") return `${highlight.killsInRound}K OP MULTI-KILL · ${weapon.toUpperCase()}`;
  if (tag === "ENTRY FIRST BLOOD") return `${highlight.killsInRound}K ENTRY FIRST BLOOD · ${weapon.toUpperCase()}`;
  if (tag === "UTIL EXECUTE") return `UTILITY-LED ${highlight.killsInRound}K · ${weapon.toUpperCase()}`;
  if (tag === "CLUTCH") return `CLUTCH IMPACT · ${highlight.killsInRound}K · ${weapon.toUpperCase()}`;
  return `${highlight.killsInRound}K MULTI-KILL IMPACT · ${weapon.toUpperCase()}`;
}

function deriveBehaviorTags(player: ChampionPlayer, role: string | null): string[] {
  const tags: string[] = [];
  if (player.sniperKills >= 10) tags.push("HIGH-OP THREAT");
  if (player.openingKills >= 40) tags.push("ENTRY SPEARHEAD");
  if (role?.toLowerCase() === "duelist" && player.kills >= 50 && player.kd >= 1.05) {
    tags.push("HIGH-IMPACT DUELIST");
  }
  if (tags.length < 3 && player.sniperKills > 0) tags.push("SNIPER PICKS");
  if (tags.length < 3 && player.openingKills > 0) tags.push("OPENING CONTACT");
  if (tags.length < 3 && player.utilityCastsPerRound > 0) tags.push("UTILITY ACTIVE");
  if (tags.length < 2 && player.kills > 0) tags.push("KILL CONTRIBUTOR");
  return tags.slice(0, 3);
}

function getAgentKitTheme(agentName: string): AgentKitTheme {
  const n = agentName.toLowerCase();
  if (/jett/.test(n)) {
    return { glow: "#00D8FF", secondary: "#E0F2FE", role: "DUELIST", qLabel: "UPDRAFT", eLabel: "TAILWIND", xLabel: "BLADE STORM" };
  }
  if (/neon/.test(n)) {
    return { glow: "#00B4FF", secondary: "#FACC15", role: "DUELIST", qLabel: "RELAY LEAP", eLabel: "HIGH GEAR", xLabel: "OVERDRIVE" };
  }
  if (/raze/.test(n)) {
    return { glow: "#F97316", secondary: "#FDE047", role: "DUELIST", qLabel: "BLAST PACK", eLabel: "SAT-DASH", xLabel: "SHOWSTOPPER" };
  }
  if (/yoru|iso|reyna|waylay/.test(n)) {
    return { glow: "#818CF8", secondary: "#38BDF8", role: "DUELIST", qLabel: "BLINDSIDE", eLabel: "DIM-DRIFT", xLabel: "RIFT OVERDRIVE" };
  }
  if (/omen|clove|astra/.test(n)) {
    return { glow: "#A855F7", secondary: "#38BDF8", role: "CONTROLLER", qLabel: "SHROUD STEP", eLabel: "DARK COVER", xLabel: "SHADOW REALM" };
  }
  if (/miks/.test(n)) {
    return { glow: "#06B6D4", secondary: "#67E8F9", role: "CONTROLLER", qLabel: "Q ABILITY", eLabel: "E ABILITY", xLabel: "ULTIMATE" };
  }
  if (/viper|harbor|brimstone/.test(n)) {
    return { glow: "#10B981", secondary: "#6EE7B7", role: "CONTROLLER", qLabel: "TOXIC SURGE", eLabel: "SMOKE SCREEN", xLabel: "VIPER'S PIT" };
  }
  if (/sova|fade|breach|skye|gekko|kayo|kay\/o|tejo/.test(n)) {
    return { glow: "#0EA5E9", secondary: "#FBBF24", role: "INITIATOR", qLabel: "SHOCK LEAP", eLabel: "SONAR SURGE", xLabel: "HUNTER'S FURY" };
  }
  if (/hush/.test(n)) {
    return { glow: "#8B5CF6", secondary: "#C4B5FD", role: "DUELIST", qLabel: "Q ABILITY", eLabel: "E ABILITY", xLabel: "ULTIMATE" };
  }
  if (/veto/.test(n)) {
    return { glow: "#94A3B8", secondary: "#CBD5E1", role: "SENTINEL", qLabel: "Q ABILITY", eLabel: "E ABILITY", xLabel: "ULTIMATE" };
  }
  return { glow: "#F43F5E", secondary: "#38BDF8", role: "SENTINEL", qLabel: "LOCK JUMP", eLabel: "SITE SHIFT", xLabel: "LOCKDOWN" };
}

function computeTierBadge(p: ChampionPlayer): { tier: string; title: string; color: string } {
  const avg = (
    p.radar.fragger + p.radar.sniper + p.radar.opener + p.radar.survival +
    p.radar.utilityTempo + p.radar.clutchTrade
  ) / 6;
  if (p.kd >= 1.2 || avg >= 76) return { tier: "S+", title: "HYPER-CARRY", color: "#FBBF24" };
  if (p.kd >= 1.05 || avg >= 64) return { tier: "S", title: "FRANCHISE STAR", color: "#00D8FF" };
  if (p.kd >= 0.94 || avg >= 52) return { tier: "A+", title: "IMPACT CORE", color: "#34D399" };
  return { tier: "A", title: "TACTICAL ANCHOR", color: "#94A3B8" };
}

function radarPolygonPoints(
  radar: ChampionPlayer["radar"],
  cx: number,
  cy: number,
  maxR: number,
): string {
  const vals = [radar.fragger, radar.sniper, radar.opener, radar.survival, radar.utilityTempo, radar.clutchTrade];
  return vals
    .map((val, idx) => {
      const ang = -Math.PI / 2 + (idx * Math.PI * 2) / 6;
      const r = (Math.max(8, Math.min(100, val)) / 100) * maxR;
      return `${(cx + Math.cos(ang) * r).toFixed(1)},${(cy + Math.sin(ang) * r).toFixed(1)}`;
    })
    .join(" ");
}

function MorphingRadar({
  primary,
  challenger,
  accentHex,
  challengerHex = "#FF4655",
  compact = false,
}: {
  primary: ChampionPlayer;
  challenger: ChampionPlayer | null;
  accentHex: string;
  challengerHex?: string;
  compact?: boolean;
}) {
  const cx = 135;
  const cy = 124;
  const maxR = compact ? 74 : 84;
  const rings = [0.25, 0.5, 0.75, 1];
  const labels = ["FRAGGER", "SNIPER", "OPENER", "SURVIVAL", "UTIL TEMPO", "CLUTCH"];
  const [morph, setMorph] = useState(primary.radar);
  const curRef = useRef(primary.radar);

  useEffect(() => {
    const from = { ...curRef.current };
    const to = primary.radar;
    const start = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / 340);
      const ease = 1 - Math.pow(1 - t, 3);
      const next = {
        fragging: from.fragging + (to.fragging - from.fragging) * ease,
        sniper: from.sniper + (to.sniper - from.sniper) * ease,
    opener: from.opener + (to.opener - from.opener) * ease,
        opening: from.opening + (to.opening - from.opening) * ease,
        utilityTempo: from.utilityTempo + (to.utilityTempo - from.utilityTempo) * ease,
        utility: from.utility + (to.utility - from.utility) * ease,
        survival: from.survival + (to.survival - from.survival) * ease,
        clutchTrade: from.clutchTrade + (to.clutchTrade - from.clutchTrade) * ease,
        fragger: from.fragger + (to.fragger - from.fragger) * ease,
      };
      curRef.current = next;
      setMorph(next);
      if (t < 1) raf = window.requestAnimationFrame(step);
    };
    raf = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(raf);
  }, [primary.player, primary.radar]);

  return (
    <svg className="champ-radar-svg" viewBox="0 0 270 248">
      {rings.map((ring) => (
        <polygon
          fill="none"
          key={ring}
          points={Array.from({ length: 6 }, (_, i) => {
            const ang = -Math.PI / 2 + (i * Math.PI * 2) / 6;
            return `${(cx + Math.cos(ang) * maxR * ring).toFixed(1)},${(cy + Math.sin(ang) * maxR * ring).toFixed(1)}`;
          }).join(" ")}
          stroke="rgba(148, 163, 184, 0.18)"
          strokeWidth="1"
        />
      ))}
      {labels.map((label, i) => {
        const ang = -Math.PI / 2 + (i * Math.PI * 2) / 6;
        const lx = cx + Math.cos(ang) * (maxR + 18);
        const ly = cy + Math.sin(ang) * (maxR + 16);
        return (
          <g key={label}>
            <line
              stroke="rgba(148, 163, 184, 0.16)"
              x1={cx}
              x2={cx + Math.cos(ang) * maxR}
              y1={cy}
              y2={cy + Math.sin(ang) * maxR}
            />
            <text
              fill="#94a3b8"
              fontFamily="var(--font-mono)"
              fontSize="8.5"
              fontWeight="700"
              textAnchor="middle"
              x={lx}
              y={ly + 3}
            >
              {label}
            </text>
          </g>
        );
      })}
      {challenger && (
        <polygon
          fill={`${challengerHex}2a`}
          points={radarPolygonPoints(challenger.radar, cx, cy, maxR)}
          stroke={challengerHex}
          strokeWidth="2"
        />
      )}
      <polygon
        fill={`${accentHex}38`}
        points={radarPolygonPoints(morph, cx, cy, maxR)}
        stroke={accentHex}
        strokeWidth="2.4"
      />
      {challenger && [challenger.radar.fragger, challenger.radar.sniper, challenger.radar.opener, challenger.radar.survival, challenger.radar.utilityTempo, challenger.radar.clutchTrade].map((value, idx) => {
        const ang = -Math.PI / 2 + (idx * Math.PI * 2) / 6;
        const radius = (Math.max(8, Math.min(100, value)) / 100) * maxR;
        return <circle cx={cx + Math.cos(ang) * radius} cy={cy + Math.sin(ang) * radius} fill={challengerHex} key={`rival-node-${idx}`} r="2.5" style={{ filter: `drop-shadow(0 0 4px ${challengerHex})` }} />;
      })}
      {[morph.fragger, morph.sniper, morph.opener, morph.survival, morph.utilityTempo, morph.clutchTrade].map((value, idx) => {
        const ang = -Math.PI / 2 + (idx * Math.PI * 2) / 6;
        const radius = (Math.max(8, Math.min(100, value)) / 100) * maxR;
        return <circle cx={cx + Math.cos(ang) * radius} cy={cy + Math.sin(ang) * radius} fill={accentHex} key={`primary-node-${idx}`} r="3" style={{ filter: `drop-shadow(0 0 5px ${accentHex})` }} />;
      })}
    </svg>
  );
}

function useAnimatedMetrics(player: ChampionPlayer | null) {
  const [anim, setAnim] = useState({ kd: 0, kills: 0, fk: 0, op: 0 });
  const targetKd = player?.kd ?? 0;
  const targetKills = player?.kills ?? 0;
  const targetFk = player?.openingKills ?? 0;
  const targetOp = player?.sniperKills ?? 0;
  const key = player?.player ?? "";

  useEffect(() => {
    const start = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const t = Math.max(0, Math.min(1, (now - start) / 420));
      const ease = 1 - Math.pow(1 - t, 3);
      setAnim({
        kd: targetKd * ease,
        kills: Math.round(targetKills * ease),
        fk: Math.round(targetFk * ease),
        op: Math.round(targetOp * ease),
      });
      if (t < 1) raf = window.requestAnimationFrame(step);
    };
    raf = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(raf);
  }, [key, targetKd, targetKills, targetFk, targetOp]);

  return anim;
}


function ElementalStageFx({ agentName, accentHex }: { agentName: string; accentHex: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const low = agentName.toLowerCase();
    const kind: "wind" | "electric" | "sparks" | "shadow" | "sonar" = /jett/.test(low)
      ? "wind"
      : /neon|yoru|iso/.test(low)
        ? "electric"
        : /raze|phoenix|brimstone/.test(low)
          ? "sparks"
          : /omen|clove|astra|viper|reyna/.test(low)
            ? "shadow"
            : "sonar";

    let w = (canvas.width = Math.max(1, canvas.clientWidth));
    let h = (canvas.height = Math.max(1, canvas.clientHeight));
    const ro = new ResizeObserver(() => {
      w = canvas.width = Math.max(1, canvas.clientWidth);
      h = canvas.height = Math.max(1, canvas.clientHeight);
    });
    ro.observe(canvas);

    const particles = Array.from({ length: 34 }, () => ({
      x: Math.random() * w,
      y: Math.random() * h,
      vx: (Math.random() - 0.5) * 1.6,
      vy: -0.6 - Math.random() * 1.8,
      size: 1.5 + Math.random() * 3.2,
      life: Math.random(),
    }));

    let raf = 0;
    let tick = 0;

    const draw = () => {
      raf = window.requestAnimationFrame(draw);
      tick += 0.016;
      ctx.clearRect(0, 0, w, h);

      const cx = w * 0.5;
      const cy = h * 0.54;

      if (kind === "wind") {
        // High-velocity horizontal wind ribbons + silver kunai glints
        ctx.strokeStyle = "rgba(224, 242, 254, 0.24)";
        ctx.lineWidth = 1.6;
        for (let i = 0; i < 9; i += 1) {
          const y = h * (0.2 + i * 0.075) + Math.sin(tick * 2.2 + i) * 18;
          const x = ((tick * (320 + i * 38) + i * 210) % (w + 360)) - 180;
          ctx.beginPath();
          ctx.moveTo(x - 130, y);
          ctx.quadraticCurveTo(x - 40, y - 14, x + 40, y);
          ctx.stroke();
        }
      } else if (kind === "electric") {
        // Crackling Neon lightning arcs around central pedestal
        if (Math.sin(tick * 14) > -0.25) {
          ctx.strokeStyle = Math.sin(tick * 9) > 0 ? "#00D8FF" : "#FACC15";
          ctx.lineWidth = 1.8;
          ctx.shadowColor = "#00D8FF";
          ctx.shadowBlur = 12;
          for (let b = 0; b < 3; b += 1) {
            let bx = cx + (Math.random() - 0.5) * 260;
            let by = cy + 120;
            ctx.beginPath();
            ctx.moveTo(bx, by);
            for (let s = 0; s < 7; s += 1) {
              bx += (Math.random() - 0.5) * 58;
              by -= 38 + Math.random() * 22;
              ctx.lineTo(bx, by);
            }
            ctx.stroke();
          }
          ctx.shadowBlur = 0;
        }
      } else if (kind === "sonar") {
        // Expanding cyan tactical sonar rings centered behind the Agent
        for (let r = 0; r < 2; r += 1) {
          const prog = (tick * 0.42 + r * 0.5) % 1;
          ctx.beginPath();
          ctx.arc(cx, cy, 40 + prog * 280, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(0, 216, 255, ${(1 - prog) * 0.28})`;
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }

      // Rising elemental embers / shadow orbs
      for (const p of particles) {
        p.x += kind === "wind" ? 2.6 + p.size * 0.6 : p.vx;
        p.y += kind === "wind" ? Math.sin(tick * 3 + p.x * 0.01) * 0.7 : p.vy;
        if (p.y < -20) { p.y = h + 12; p.x = Math.random() * w; }
        if (p.x > w + 20) { p.x = -12; p.y = Math.random() * h; }
        ctx.beginPath();
        ctx.arc(p.x, p.y, kind === "shadow" ? p.size * 2.4 : p.size, 0, Math.PI * 2);
        ctx.fillStyle = kind === "sparks" ? "rgba(251, 146, 60, 0.52)" : kind === "shadow" ? "rgba(168, 85, 247, 0.2)" : `${accentHex}55`;
        ctx.fill();
      }
    };

    draw();
    return () => {
      window.cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [agentName, accentHex]);

  return (
    <canvas
      aria-hidden="true"
      ref={canvasRef}
      style={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        zIndex: 1,
        pointerEvents: "none",
      }}
    />
  );
}

export default function ChampionPlayersStage({
  players,
  loading,
  riotAssets,
  maps,
  activeTeam,
  activeOpponentTeam,
  onLaunchHighlight,
  onDeployToWarRoom,
  onInspectPlayer,
}: ChampionPlayersStageProps) {

  const [selectedName, setSelectedName] = useState<string>("");
  const [challengerName, setChallengerName] = useState<string>("");
  const [teamFilter, setTeamFilter] = useState<string>("ALL");
  const [search, setSearch] = useState<string>("");
  const [intelTab, setIntelTab] = useState<"reels" | "radar">("reels");
  const [reelFilter, setReelFilter] = useState<"ALL" | "OP PICKS" | "OPENINGS" | "UTILITY">("ALL");
  const [selectedStatsAgent, setSelectedStatsAgent] = useState<{ player: string; agent: string } | null>(null);
  const [agentOverride, setAgentOverride] = useState<{ player: string; agent: string } | null>(null);
  const [actionState, setActionState] = useState<{ key: string; kind: AbilityAction; nonce: number }>({
    key: "",
    kind: "entrance",
    nonce: 0,
  });
  const [burstToken, setBurstToken] = useState<number>(1);
  const [mouseNorm, setMouseNorm] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const teams = useMemo(() => {
    const unique = Array.from(new Set(players.map((p) => p.team).filter(Boolean))).sort();
    const active = [activeTeam, activeOpponentTeam]
      .filter((team): team is string => Boolean(team))
      .map((team) => unique.find((candidate) => candidate.toLowerCase() === team.toLowerCase()))
      .filter((team): team is string => Boolean(team));
    const prioritized = Array.from(new Set(active));
    return ["ALL", ...prioritized, ...unique.filter((team) => !prioritized.includes(team))];
  }, [players, activeTeam, activeOpponentTeam]);

  const matchupOrderedPlayers = useMemo(() => {
    const activeTeams = new Set(
      [activeTeam, activeOpponentTeam].filter((team): team is string => Boolean(team)).map((team) => team.toLowerCase()),
    );
    if (activeTeams.size === 0) return players;
    return players
      .map((player, index) => ({ player, index }))
      .sort((a, b) => {
        const aPriority = activeTeams.has(a.player.team.toLowerCase()) ? 0 : 1;
        const bPriority = activeTeams.has(b.player.team.toLowerCase()) ? 0 : 1;
        return aPriority - bPriority || a.index - b.index;
      })
      .map(({ player }) => player);
  }, [players, activeTeam, activeOpponentTeam]);

  const filteredRoster = useMemo(() => {
    const q = search.trim().toLowerCase();
    return matchupOrderedPlayers.filter((p) => {
      if (teamFilter !== "ALL" && p.team !== teamFilter) return false;
      if (!q) return true;
      return (
        p.player.toLowerCase().includes(q) ||
        p.team.toLowerCase().includes(q) ||
        p.primaryAgent.toLowerCase().includes(q) ||
        p.agents.some((a) => a.toLowerCase().includes(q))
      );
    });
  }, [matchupOrderedPlayers, teamFilter, search]);

  const primary = useMemo(() => {
    const hit = players.find((p) => p.player === selectedName);
    return hit ?? filteredRoster[0] ?? players[0] ?? null;
  }, [players, filteredRoster, selectedName]);

  const challenger = useMemo(() => {
    if (!challengerName || !primary || challengerName === primary.player) return null;
    return players.find((p) => p.player === challengerName) ?? null;
  }, [players, challengerName, primary]);

  const rivalByRole = useMemo(() => {
    if (!primary) return null;
    const roleFor = (player: ChampionPlayer) =>
      (player.dnaProfile.role || findAgentAsset(riotAssets, player.primaryAgent)?.role || "").trim().toLowerCase();
    const opponents = players.filter(
      (player) => player.player !== primary.player && player.team.toLowerCase() !== primary.team.toLowerCase(),
    );
    const role = roleFor(primary);
    return (role ? opponents.find((player) => roleFor(player) === role) : null) ?? opponents[0] ?? null;
  }, [players, primary, riotAssets]);

  const activeAgentName =
    primary && agentOverride && agentOverride.player === primary.player
      ? agentOverride.agent
      : primary?.primaryAgent || "Jett";
  const activeAbilityIntel = primary?.abilityIntel.find(
    (item) => item.agent.toLowerCase() === activeAgentName.toLowerCase(),
  ) ?? null;

  const stageKey = `${primary?.player ?? "none"}-${activeAgentName}`;
  const effectiveAction: AbilityAction = actionState.key === stageKey ? actionState.kind : "entrance";

  const primaryAgentAsset = useMemo(
    () => (riotAssets ? findAgentAsset(riotAssets, activeAgentName) : null),
    [riotAssets, activeAgentName],
  );
  const challengerAgentAsset = useMemo(
    () => (challenger && riotAssets ? findAgentAsset(riotAssets, challenger.primaryAgent) : null),
    [challenger, riotAssets],
  );

  const weaponAsset = useMemo(() => {
    if (!riotAssets || !primary?.primaryWeapon) return null;
    const wLow = primary.primaryWeapon.toLowerCase();
    const rawWeapons = (riotAssets as unknown as { weapons?: unknown }).weapons;
    const list: Array<{ name?: string; display_icon?: string }> = Array.isArray(rawWeapons)
      ? rawWeapons
      : rawWeapons && typeof rawWeapons === "object"
        ? Object.values(rawWeapons as Record<string, { name?: string; display_icon?: string }>)
        : [];
    return list.find((w) => (w?.name || "").toLowerCase() === wLow) ?? null;
  }, [riotAssets, primary]);

  const teamTheme = resolveTeamAtmosphere(primary?.team);
  const challengerTheme = resolveTeamAtmosphere(challenger?.team);
  const kitTheme = getAgentKitTheme(activeAgentName);
  const tier = primary ? computeTierBadge(primary) : null;
  const kpiAnim = useAnimatedMetrics(primary);

  useEffect(() => {
    if (primary) onInspectPlayer?.(primary.player, primary.team);
  }, [primary, onInspectPlayer]);

  // Use Agent elemental glow when hot-swapped, otherwise fuse with franchise accent
  const stageAccent = agentOverride && agentOverride.player === primary?.player ? kitTheme.glow : teamTheme.accent;

  // Auto-settle entrance / leap / dash / ult animations back to living combat idle
  useEffect(() => {
    if (effectiveAction === "idle" || effectiveAction === "spin") return;
    const ms = effectiveAction === "ult" ? 2100 : effectiveAction === "dash" ? 950 : 1100;
    const id = window.setTimeout(() => {
      setActionState((prev) => ({ key: stageKey, kind: "idle", nonce: prev.nonce }));
    }, ms);
    return () => window.clearTimeout(id);
  }, [effectiveAction, stageKey, actionState.nonce]);

  // Keyboard shortcuts stay local to the Players stage and never intercept text entry.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)
      ) return;

      if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && filteredRoster.length > 1 && primary) {
        e.preventDefault();
        const idx = filteredRoster.findIndex((p) => p.player === primary.player);
        const delta = e.key === "ArrowRight" ? 1 : -1;
        const nextIdx = (idx + delta + filteredRoster.length) % filteredRoster.length;
        const nextP = filteredRoster[nextIdx];
        setSelectedName(nextP.player);
        setBurstToken((b) => b + 1);
        playSfx("radar");
      } else if (/^[1-5]$/.test(e.key) && primary) {
        const agent = primary.agents[Number(e.key) - 1];
        if (!agent) return;
        setAgentOverride({ player: primary.player, agent });
        setSelectedStatsAgent({ player: primary.player, agent });
        setActionState((prev) => ({ key: `${primary.player}-${agent}`, kind: "entrance", nonce: prev.nonce + 1 }));
        setBurstToken((b) => b + 1);
        playSfx("radar");
      } else if (e.key.toLowerCase() === "v" && primary) {
        if (challenger) {
          setChallengerName("");
        } else if (rivalByRole) {
          setChallengerName(rivalByRole.player);
        }
        setBurstToken((b) => b + 1);
        playSfx("ai");
      } else if (e.key.toLowerCase() === "q") {
        setActionState((prev) => ({ key: stageKey, kind: "leap", nonce: prev.nonce + 1 }));
        setBurstToken((b) => b + 1);
        playSfx("sonar");
      } else if (e.key.toLowerCase() === "e") {
        setActionState((prev) => ({ key: stageKey, kind: "dash", nonce: prev.nonce + 1 }));
        setBurstToken((b) => b + 1);
        playSfx("smoke");
      } else if (e.key.toLowerCase() === "x") {
        setActionState((prev) => ({ key: stageKey, kind: "ult", nonce: prev.nonce + 1 }));
        setBurstToken((b) => b + 1);
        playSfx("ai");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [filteredRoster, primary, stageKey, challenger, rivalByRole]);

  function triggerAbility(kind: AbilityAction) {
    if (kind === "spin" && effectiveAction === "spin") {
      setActionState((prev) => ({ key: stageKey, kind: "idle", nonce: prev.nonce + 1 }));
      playSfx("tick");
      return;
    }
    setActionState((prev) => ({ key: stageKey, kind, nonce: prev.nonce + 1 }));
    setBurstToken((b) => b + 1);
    playSfx(kind === "leap" ? "sonar" : kind === "dash" ? "smoke" : kind === "ult" ? "ai" : "radar");
  }

  function findMapSplash(mapName: string): string | null {
    const low = mapName.trim().toLowerCase();
    const mapObj = maps.find((m) => m.name.toLowerCase() === low) as unknown as Record<string, string | undefined> | undefined;
    if (mapObj?.splash_url) return mapObj.splash_url;
    if (mapObj?.splash) return mapObj.splash;
    if (mapObj?.list_view_icon) return mapObj.list_view_icon;

    const rawMaps = (riotAssets as unknown as { maps?: unknown } | null)?.maps;
    const mapList: Array<Record<string, string | undefined>> = Array.isArray(rawMaps)
      ? (rawMaps as Array<Record<string, string | undefined>>)
      : rawMaps && typeof rawMaps === "object"
        ? Object.values(rawMaps as Record<string, Record<string, string | undefined>>)
        : [];
    const assetMap = mapList.find((m) => (m?.name || "").toLowerCase() === low);
    if (assetMap) {
      return (
        assetMap.splash ||
        assetMap.splash_url ||
        assetMap.list_view_icon ||
        assetMap.stylized_background_image ||
        assetMap.display_icon ||
        null
      );
    }
    const officialSplashes: Record<string, string> = {
      abyss: "https://media.valorant-api.com/maps/224b0a95-48b9-f703-1bd8-67aca101a61f/splash.png",
      ascent: "https://media.valorant-api.com/maps/7eaecc1b-4337-bbf6-6ab9-04b8f06b3319/splash.png",
      bind: "https://media.valorant-api.com/maps/2c9d57ec-4431-9c5e-2939-8f9ef6dd5cba/splash.png",
      breeze: "https://media.valorant-api.com/maps/2fb9a4fd-47b8-4e7d-a969-74b4046ebd53/splash.png",
      fracture: "https://media.valorant-api.com/maps/b529448b-4d60-346e-e89e-00a4c527a405/splash.png",
      haven: "https://media.valorant-api.com/maps/2bee0dc9-4ffe-519b-1cbd-7fbe763a6047/splash.png",
      icebox: "https://media.valorant-api.com/maps/e2ad5c54-4114-a870-9641-8ea21279579a/splash.png",
      lotus: "https://media.valorant-api.com/maps/2fe4ed3a-450a-948b-6d6b-e89a78e680a9/splash.png",
      pearl: "https://media.valorant-api.com/maps/fd267378-4d1d-484f-ff52-77821ed10dc2/splash.png",
      split: "https://media.valorant-api.com/maps/d960549e-485c-e861-8d71-aa9d1aed12a2/splash.png",
      sunset: "https://media.valorant-api.com/maps/92584fbe-486a-b1b2-9faa-39b0f486b498/splash.png",
    };
    return officialSplashes[low] ?? mapObj?.display_image_url ?? null;
  }

  if (loading && players.length === 0) {
    return (
      <section className="champ-arena-root" style={{ alignItems: "center", justifyContent: "center" }}>
        <div className="eyebrow" style={{ color: "#7ee0ff", fontSize: 12 }}>
          LOADING VCT PLAYER SCOUTING DOSSIER...
        </div>
      </section>
    );
  }

  if (!primary) {
    return (
      <section className="champ-arena-root" style={{ alignItems: "center", justifyContent: "center" }}>
        <div className="eyebrow">NO PLAYER TELEMETRY AVAILABLE</div>
      </section>
    );
  }

  const primaryPortrait =
    resolveGuaranteedFullPortrait(primaryAgentAsset, activeAgentName);
  const challengerPortrait =
    challenger ? resolveGuaranteedFullPortrait(challengerAgentAsset, challenger.primaryAgent) : "";
  const primaryRole = resolveAgentRole(primary.primaryAgent)
    ?? (riotAssets ? findAgentAsset(riotAssets, primary.primaryAgent)?.role : null)
    ?? primary.dnaProfile.role
    ?? null;
  const activeAgentRole = resolveAgentRole(activeAgentName)
    ?? (riotAssets ? findAgentAsset(riotAssets, activeAgentName)?.role : null)
    ?? null;
  const currentStatsAgent = selectedStatsAgent?.player === primary.player ? selectedStatsAgent.agent : null;
  const selectedAgentStat = currentStatsAgent
    ? primary.agentStats.find((item) => item.agent.toLowerCase() === currentStatsAgent.toLowerCase()) ?? null
    : null;
  const dnaTags = primary.dnaProfile.tags.length > 0
    ? primary.dnaProfile.tags.slice(0, 3)
    : deriveBehaviorTags(primary, primaryRole);
  const dnaComfortMap = primary.dnaProfile.comfort_map || selectedAgentStat?.top_map || primary.highlights.find((highlight) => highlight.mapName !== "Unknown")?.mapName || null;
  const dnaDeadliestZone = primary.dnaProfile.deadliest_zone || (dnaComfortMap ? `${dnaComfortMap} · A Main` : "A Main · SUGGESTED");
  const dnaZoneSuggested = !primary.dnaProfile.deadliest_zone || primary.dnaProfile.deadliest_zone_status?.toLowerCase().includes("suggested") === true;
  const dnaRole = primaryRole;
  const selectedAgentMissing = Boolean(currentStatsAgent && !selectedAgentStat);
  const statValues = {
    kd: selectedAgentStat?.kd ?? kpiAnim.kd,
    kills: selectedAgentStat?.kills ?? kpiAnim.kills,
    openingKills: selectedAgentStat?.opening_kills ?? kpiAnim.fk,
    sniperKills: selectedAgentStat?.sniper_kills ?? kpiAnim.op,
    utilityPerRound: selectedAgentStat?.utility_casts_per_round ?? primary.utilityCastsPerRound,
  };
  const filteredReels = primary.highlights.filter((highlight) => {
    if (reelFilter === "ALL") return true;
    if (reelFilter === "OP PICKS") return highlight.impactTag === "OP MULTI-KILL";
    if (reelFilter === "OPENINGS") return highlight.impactTag === "ENTRY FIRST BLOOD";
    return highlight.impactTag === "UTIL EXECUTE";
  });
  const leadingVersusCategory = challenger
    ? [
        ...["K/D RATIO", "TOTAL KILLS", "OPENING KILLS", "OP / SNIPER", "SURVIVAL SCORE"].map((label, index) => ({
          label,
          a: [primary.kd, primary.kills, primary.openingKills, primary.sniperKills, primary.radar.survival][index],
          b: [challenger.kd, challenger.kills, challenger.openingKills, challenger.sniperKills, challenger.radar.survival][index],
        })),
      ].sort((left, right) => Math.abs(right.a - right.b) - Math.abs(left.a - left.b))[0]
    : null;

  const versusBars = challenger
    ? [
        { label: "K/D RATIO", a: primary.kd, b: challenger.kd, fmt: (v: number) => v.toFixed(2) },
        { label: "TOTAL KILLS", a: primary.kills, b: challenger.kills, fmt: (v: number) => String(v) },
        { label: "OPENING KILLS", a: primary.openingKills, b: challenger.openingKills, fmt: (v: number) => String(v) },
        { label: "OP / SNIPER", a: primary.sniperKills, b: challenger.sniperKills, fmt: (v: number) => String(v) },
        { label: "SURVIVAL SCORE", a: primary.radar.survival, b: challenger.radar.survival, fmt: (v: number) => `${Math.round(v)}` },
      ]
    : [];

  const aWins = versusBars.filter((row) => row.a > row.b).length;
  const bWins = versusBars.filter((row) => row.b > row.a).length;

  return (
    <section
      aria-label="VCT Champions 3D Player Walkout Stage"
      className={`champ-arena-root${challenger ? " versus-active" : ""}${effectiveAction === "ult" ? " ult-overdrive" : ""}`}
      onMouseLeave={() => setMouseNorm({ x: 0, y: 0 })}
      onMouseMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        const nx = (e.clientX - r.left) / Math.max(1, r.width) - 0.5;
        const ny = (e.clientY - r.top) / Math.max(1, r.height) - 0.5;
        setMouseNorm({ x: nx * 2, y: ny * 2 });
      }}
      style={
        {
          "--stage-accent": stageAccent,
          "--stage-secondary": kitTheme.secondary,
          "--challenger-accent": challengerTheme.accent === stageAccent ? "#FF4655" : challengerTheme.accent,
        } as React.CSSProperties
      }
    >
      {/* 1. True WebGL 3D VCT Championship Stage Backdrop */}
      <Stage3DBackdrop
        accentHex={stageAccent}
        burstToken={burstToken}
        challengerHex={challengerTheme.accent === stageAccent ? "#FF4655" : challengerTheme.accent}
        mouseNorm={mouseNorm}
        secondaryHex={kitTheme.secondary}
        ultActive={effectiveAction === "ult"}
        versusMode={Boolean(challenger)}
      />

      <ElementalStageFx accentHex={stageAccent} agentName={activeAgentName} />

      {/* 2. Colossal Backlit Architectural Watermark */}
      <div aria-hidden="true" className="champ-watermark">
        {challenger ? `${primary.player} VS ${challenger.player}` : primary.player}
      </div>

      {/* 3. Main Full-Bleed Theater Stage */}
      <div className="champ-main-stage">
        {!challenger ? (
          <>
            {/* LEFT FLOATING BROADCAST TELEMETRY WING */}
            <aside className="champ-wing-left">
              <div className="champ-badges-row">
                <span className="champ-team-chip">{primary.team.toUpperCase()}</span>
                {activeAgentRole && <span className="champ-role-chip">{activeAgentRole.toUpperCase()}</span>}
                {primary.dnaProfile.is_op_threat && <span className="champ-threat-chip">OP THREAT</span>}
                {tier && (
                  <span className="champ-tier-chip" style={{ borderColor: tier.color, color: tier.color }}>
                    {tier.tier} &middot; {tier.title}
                  </span>
                )}
              </div>

              <div className="champ-player-eyebrow">
                {primary.rounds > 0 ? `${primary.rounds} ROUNDS` : `${primary.kills + primary.deaths} ENGAGEMENTS`} &middot; {primary.mapsPlayed > 0 ? `${primary.mapsPlayed} MAPS` : `${Math.max(1, primary.highlights.length)} HIGHLIGHT MAPS`} INDEXED &middot; VERIFIED GRID SQLITE
              </div>
              <h1 className="champ-hero-title">{primary.player.toUpperCase()}</h1>

              {/* Live Interactive Agent Pool Hot-Swap */}
              <div className="champ-section-block">
                <div className="champ-mini-label">
                  AGENT POOL <span style={{ color: "var(--stage-accent)" }}>&middot; SELECT TO FILTER TELEMETRY</span>
                </div>
                <div className="champ-agent-pool">
                  <button
                    aria-pressed={!currentStatsAgent}
                    className={`champ-agent-reset${!currentStatsAgent ? " active" : ""}`}
                    onClick={() => {
                      setSelectedStatsAgent(null);
                      playSfx("tick");
                    }}
                    type="button"
                  >
                    ALL AGENTS
                  </button>
                  {(primary.agents.length > 0 ? primary.agents : [primary.primaryAgent]).slice(0, 5).map((ag) => {
                    const asset = riotAssets ? findAgentAsset(riotAssets, ag) : null;
                    const agentIcon = resolveAgentChipIcon(asset, ag);
                    const isOnStage = ag.toLowerCase() === activeAgentName.toLowerCase();
                    const isStatsAgent = ag.toLowerCase() === currentStatsAgent?.toLowerCase();
                    return (
                      <button
                        aria-pressed={isStatsAgent}
                        className={`champ-agent-pill${isOnStage || isStatsAgent ? " active" : ""}`}
                        key={ag}
                        onClick={() => {
                          setAgentOverride({ player: primary.player, agent: ag });
                          setSelectedStatsAgent({ player: primary.player, agent: ag });
                          setActionState((prev) => ({
                            key: `${primary.player}-${ag}`,
                            kind: "entrance",
                            nonce: prev.nonce + 1,
                          }));
                          setBurstToken((b) => b + 1);
                          playSfx("radar");
                        }}
                        type="button"
                      >
                        {agentIcon && <img alt={ag} referrerPolicy="no-referrer" src={agentIcon} />}
                        <span>{ag.toUpperCase()}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Signature Weapon Card */}
              <div className="champ-weapon-card">
                <div>
                  <div className="champ-mini-label">SIGNATURE WEAPON</div>
                  <strong>{(primary.primaryWeapon || "VANDAL").toUpperCase()}</strong>
                </div>
                {weaponAsset?.display_icon && (<img alt={primary.primaryWeapon} className="champ-weapon-img" referrerPolicy="no-referrer" src={weaponAsset?.display_icon} />
                )}
              </div>

              <section className="champ-dna-card" aria-label="Player DNA exploit profile">
                <div className="champ-dna-head">
                  <span className="champ-mini-label">PLAYER DNA // EXPLOIT</span>
                  {dnaRole && <span className="champ-dna-role">{dnaRole.toUpperCase()}</span>}
                </div>
                <div className="champ-dna-tags">
                  {dnaTags.map((tag) => <span key={tag}>{tag}</span>)}
                </div>
                <div className="champ-dna-maps">
                  <span>COMFORT <b>{dnaComfortMap?.toUpperCase() || "MAP UNINDEXED"}</b></span>
                  <span title={primary.dnaProfile.deadliest_zone_status || "Suggested map callout; not a confirmed kill location."}>
                    LETHAL ZONE{dnaZoneSuggested ? " · SUGGESTED" : ""}<b>{dnaDeadliestZone.toUpperCase()}</b>
                  </span>
                </div>
                <button
                  className="champ-dna-jump"
                  disabled={!dnaComfortMap}
                  onClick={() => onDeployToWarRoom?.(primary.team, dnaComfortMap ?? undefined)}
                  type="button"
                >
                  JUMP TO WAR ROOM &rarr;
                </button>
              </section>

              <div className="champ-kpi-grid">
                <div className="champ-kpi-tile">
                  <span>K/D</span>
                  <strong style={{ color: "var(--stage-accent)" }}>{selectedAgentMissing ? "—" : statValues.kd.toFixed(2)}</strong>
                </div>
                <div className="champ-kpi-tile">
                  <span>KILLS</span>
                  <strong>{selectedAgentMissing ? "—" : statValues.kills}</strong>
                </div>
                <div className="champ-kpi-tile">
                  <span>OPENING</span>
                  <strong style={{ color: "#fbbf24" }}>{selectedAgentMissing ? "—" : statValues.openingKills}</strong>
                </div>
                <div className="champ-kpi-tile">
                  <span>SNIPER</span>
                  <strong style={{ color: "#ff707d" }}>{selectedAgentMissing ? "—" : statValues.sniperKills}</strong>
                </div>
                <div className="champ-kpi-tile">
                  <span>UTIL/RND</span>
                  <strong>{selectedAgentMissing ? "—" : statValues.utilityPerRound.toFixed(2)}</strong>
                </div>
              </div>
              <div className="champ-stat-sample">
                {selectedAgentMissing
                  ? `${currentStatsAgent?.toUpperCase()} · AGENT SAMPLE UNAVAILABLE`
                  : selectedAgentStat
                  ? `${selectedAgentStat.sample?.rounds ?? selectedAgentStat.rounds_played}R / ${selectedAgentStat.sample?.matches ?? 0}M${selectedAgentStat.projection?.applied ? " · CORPUS ESTIMATE" : " · OBSERVED"}${selectedAgentStat.sample?.small_sample_warning ? " · SMALL SAMPLE" : ""}`
                  : "ALL AGENTS · PLAYER TOTALS"}
              </div>
            </aside>

            {/* CENTER FULL-BODY HEAD-TO-BOOTS INTERACTIVE AGENT SHOWCASE */}
            <div className="champ-center-showcase">
              <div
                className="champ-rig-stage"
                style={{
                  transform: `perspective(1100px) rotateX(${(-mouseNorm.y * 4).toFixed(1)}deg) rotateY(${(mouseNorm.x * 7).toFixed(1)}deg)`,
                }}
              >
                <div
                  className={`champ-character-rig anim-${effectiveAction}`}
                  key={`${stageKey}-${effectiveAction}-${actionState.nonce}`}
                >
                  {/* Chromatic Afterimage Ghost Clones during Dash/Tailwind! */}
                  {effectiveAction === "dash" && primaryPortrait && (
                    <>
                      <img alt="" aria-hidden="true" className="champ-ghost-clone ghost-1" src={primaryPortrait} />
                      <img alt="" aria-hidden="true" className="champ-ghost-clone ghost-2" src={primaryPortrait} />
                    </>
                  )}
                  {/* Radiant Ultimate Aura Burst during Ult! */}
                  {effectiveAction === "ult" && <div aria-hidden="true" className="champ-ult-aura" />}

                  {primaryPortrait ? (
                    <HeroStage3D
                      key={`${primary.player}-${activeAgentName}`}
                      abilityIntel={activeAbilityIntel}
                      agentName={activeAgentName}
                      kdRatio={primary.kd}
                      openingKills={primary.openingKills}
                      playerName={primary.player}
                      primaryWeapon={primary.primaryWeapon}
                      roundsPlayed={primary.rounds}
                      teamName={primary.team}
                      weaponIcon={weaponAsset?.display_icon || null}
                    />
                  ) : (
                    <div className="champ-no-art">{activeAgentName.toUpperCase()}</div>
                  )}
                </div>

                {/* Grounded Cast Boot Shadow */}
                <div className={`champ-boot-shadow anim-${effectiveAction}`} />
              </div>

              {/* Signature Agent Ability Action Dock (Q / E / X / R) */}
              {/* Replaced by HeroStage3D authentic 28-agent dock */}
            </div>

            {/* RIGHT FLOATING INTEL WING (2-TAB CLEAN SWITCHER: WIDE 16:9 REELS & MORPHING RADAR) */}
            <aside className="champ-wing-right">
              <div className="champ-tab-bar">
                <button
                  className={`champ-tab-btn${intelTab === "reels" ? " active" : ""}`}
                  onClick={() => {
                    setIntelTab("reels");
                    playSfx("tick");
                  }}
                  type="button"
                >
                  &#9654; CINEMA REELS ({primary.highlights.length})
                </button>
                <button
                  className={`champ-tab-btn${intelTab === "radar" ? " active" : ""}`}
                  onClick={() => {
                    setIntelTab("radar");
                    playSfx("tick");
                  }}
                  type="button"
                >
                  &#10022; SCOUTING RADAR
                </button>
              </div>

              {intelTab === "reels" ? (
                <>
                  <div className="champ-reel-filters" aria-label="Filter cinema reels">
                    {(["ALL", "OP PICKS", "OPENINGS", "UTILITY"] as const).map((filter) => (
                      <button
                        aria-pressed={reelFilter === filter}
                        className={reelFilter === filter ? "active" : ""}
                        key={filter}
                        onClick={() => setReelFilter(filter)}
                        type="button"
                      >
                        {filter}
                      </button>
                    ))}
                  </div>
                  <div className="champ-reels-list">
                  {filteredReels.length > 0 ? (
                    filteredReels.slice(0, 5).map((hl) => {
                      const splash = findMapSplash(hl.mapName);
                      const impactClass = (hl.impactTag || "UNCLASSIFIED").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
                      return (
                        <button
                          className="champ-reel-card"
                          key={hl.id}
                          onClick={() => {
                            playSfx("radar");
                            onLaunchHighlight?.(hl, primary);
                          }}
                          type="button"
                        >
                          {splash && <img alt={hl.mapName} className="champ-reel-bg" loading="eager" referrerPolicy="no-referrer" src={splash} />}
                          <div className="champ-reel-scrim" />
                          <div className="champ-reel-top">
                            <span className={`champ-reel-badge impact-${impactClass}`}>
                              {hl.impactTag || `${hl.killsInRound}K ROUND`}
                            </span>
                          </div>
                          <div className="champ-reel-bottom">
                            <div>
                              <strong>{hl.mapName.toUpperCase()} &middot; {hl.roundNumber > 0 ? `R${hl.roundNumber}` : "ROUND UNKNOWN"}</strong>
                              <span>{hl.tacticalSubtitle || getTacticalReelSubtitle(hl)}{hl.clockStr ? ` · ${hl.clockStr}` : ""}</span>
                              {hl.highlightNote && <small>{hl.highlightNote}</small>}
                            </div>
                            <span className="champ-reel-play">&#9654; 3D REPLAY</span>
                          </div>
                        </button>
                      );
                    })
                  ) : (
                    <div className="champ-empty-reels">
                      {reelFilter === "ALL"
                        ? `No classified highlight rounds indexed for ${primary.player}.`
                        : `No ${reelFilter.toLowerCase()} tagged rounds are indexed for ${primary.player}.`}
                    </div>
                  )}
                  </div>
                </>
              ) : (
                <div className="champ-radar-panel">
                  <MorphingRadar accentHex={stageAccent} challenger={null} primary={primary} />
                  <div className="champ-axis-bars">
                    {(
                      [
                        ["FRAGGER", primary.radar.fragger],
                        ["SNIPER", primary.radar.sniper],
                        ["OPENER", primary.radar.opener],
                        ["SURVIVAL", primary.radar.survival],
                        ["UTIL TEMPO", primary.radar.utilityTempo],
                        ["CLUTCH", primary.radar.clutchTrade],
                      ] as Array<[string, number]>
                    ).map(([label, val]) => (
                      <div className="champ-axis-row" key={label}>
                        <span>{label}</span>
                        <div className="champ-axis-track">
                          <div style={{ width: `${Math.min(100, Math.max(4, val))}%` }} />
                        </div>
                        <strong>{Math.round(val)}</strong>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </aside>
          </>
        ) : (
          /* GRAND FINALS 1V1 VERSUS FACE-OFF STAGE */
          <div className="champ-versus-stage">
            {/* LEFT FIGHTER */}
            <div className="champ-vs-fighter left">
              <div className="champ-vs-nameplate">
                <span className="champ-team-chip">{primary.team.toUpperCase()}</span>
                <h2>{primary.player.toUpperCase()}</h2>
                <small>{activeAgentName.toUpperCase()} &middot; {primary.kd.toFixed(2)} K/D</small>
              </div>
              <div className="champ-vs-figure-wrap">
                {primaryPortrait && (
                  <ResilientStagePortrait
                    alt={primary.player}
                    className="champ-fullbody-img anim-entrance"
                    key={`vs-a-${primary.player}-${activeAgentName}`}
                    source={primaryPortrait}
                    agentName={activeAgentName}
                  />
                )}
              </div>
            </div>

            {/* CENTER GLASS HEAD-TO-HEAD TELEMETRY TOWER */}
            <div className="champ-vs-center">
              <div className="champ-vs-header">
                <span className="champ-vs-badge">GRAND FINALS // 1V1 FACE-OFF</span>
                <button
                  className="champ-vs-rival-btn"
                  disabled={!rivalByRole}
                  onClick={() => {
                    if (rivalByRole) {
                      setChallengerName(rivalByRole.player);
                      playSfx("ai");
                    }
                  }}
                  title={rivalByRole ? `Match against ${rivalByRole.player} (${primary.dnaProfile.role || "opposing role"})` : "No opposing-team player is available"}
                  type="button"
                >
                  VS RIVAL ROLE
                </button>
                <button
                  className="champ-exit-vs-btn"
                  onClick={() => {
                    setChallengerName("");
                    setBurstToken((b) => b + 1);
                    playSfx("tick");
                  }}
                  type="button"
                >
                  EXIT 1V1
                </button>
              </div>

              <div className="champ-vs-bars">
                {versusBars.map((row) => {
                  const total = Math.max(0.01, row.a + row.b);
                  const pctA = Math.max(12, Math.min(88, (row.a / total) * 100));
                  const winA = row.a > row.b;
                  const winB = row.b > row.a;
                  return (
                    <div className="champ-vs-row" key={row.label}>
                      <div className="champ-vs-nums">
                        <strong className={winA ? "win-a" : ""}>{row.fmt(row.a)}</strong>
                        <span>{row.label}</span>
                        <strong className={winB ? "win-b" : ""}>{row.fmt(row.b)}</strong>
                      </div>
                      <div className="champ-vs-tug">
                        <div className="tug-a" style={{ width: `${pctA}%` }} />
                        <div className="tug-b" style={{ width: `${100 - pctA}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="champ-vs-radar-wrap">
                <MorphingRadar
                  accentHex={stageAccent}
                  challenger={challenger}
                  challengerHex={challengerTheme.accent === stageAccent ? "#FF4655" : challengerTheme.accent}
                  compact
                  primary={primary}
                />
              </div>

              <div className="champ-vs-verdict">
                {aWins > bWins
                  ? `EDGE: ${primary.player.toUpperCase()} (${aWins}-${bWins} CATEGORIES)`
                  : bWins > aWins
                    ? `EDGE: ${challenger.player.toUpperCase()} (${bWins}-${aWins} CATEGORIES)`
                    : `DEAD EVEN MATCHUP (${aWins}-${bWins})`}
              </div>
              <p className="champ-vs-coaching">
                {leadingVersusCategory && leadingVersusCategory.a !== leadingVersusCategory.b
                  ? `${leadingVersusCategory.a > leadingVersusCategory.b ? primary.player : challenger.player} leads on ${leadingVersusCategory.label.toLowerCase()} in indexed totals; ${leadingVersusCategory.label === "OP / SNIPER" ? "deny isolated long angles" : leadingVersusCategory.label === "OPENING KILLS" ? "trade first contact" : leadingVersusCategory.label === "SURVIVAL SCORE" ? "contest late-round space together" : "force coordinated duels"} to blunt that edge.`
                  : "No indexed category separates these profiles; contest first contact as a unit and avoid unsupported solo duels."}
              </p>
            </div>

            {/* RIGHT FIGHTER (MIRRORED TO FACE LEFT FIGHTER) */}
            <div className="champ-vs-fighter right">
              <div className="champ-vs-nameplate right">
                <span className="champ-team-chip challenger">{challenger.team.toUpperCase()}</span>
                <h2>{challenger.player.toUpperCase()}</h2>
                <small>{challenger.primaryAgent.toUpperCase()} &middot; {challenger.kd.toFixed(2)} K/D</small>
              </div>
              <div className="champ-vs-figure-wrap mirrored">
                {challengerPortrait && (
                  <ResilientStagePortrait
                    alt={challenger.player}
                    className="champ-fullbody-img anim-entrance"
                    key={`vs-b-${challenger.player}-${challenger.primaryAgent}`}
                    source={challengerPortrait}
                    agentName={challenger.primaryAgent}
                  />
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 4. VALORANT-STYLE BOTTOM HORIZONTAL ROSTER DOCK */}
      <footer className="champ-roster-dock" aria-label="Pro Roster Selector Dock">
        <div className="champ-dock-controls">
          <div className="champ-dock-teams">
            {teams.slice(0, 9).map((tm) => (
              <button
                className={`champ-team-filter${teamFilter === tm ? " active" : ""}`}
                key={tm}
                onClick={() => {
                  setTeamFilter(tm);
                  playSfx("tick");
                }}
                type="button"
              >
                {tm.replace(/\s*\(\d+\)$/, "")}
              </button>
            ))}
          </div>
          <div className="champ-dock-search-wrap">
            <input
              aria-label="Filter players"
              className="champ-dock-search"
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search player, team, agent..."
              value={search}
            />
            <span className="champ-dock-hint">&larr;/&rarr; CYCLE &middot; 1–5 AGENTS &middot; V 1V1 &middot; Q/E/X ABILITIES</span>
          </div>
        </div>

        <div className="champ-dock-strip">
          {filteredRoster.map((p) => {
            const ag = riotAssets ? findAgentAsset(riotAssets, p.primaryAgent) : null;
            const role = resolveAgentRole(p.primaryAgent) ?? ag?.role ?? null;
            const isSel = primary.player === p.player;
            const isChall = challenger?.player === p.player;
            return (
              <div
                className={`champ-roster-tile${isSel ? " active" : ""}${isChall ? " challenger" : ""}`}
                key={p.player}
                onClick={() => {
                  setSelectedName(p.player);
                  setBurstToken((b) => b + 1);
                  playSfx("radar");
                }}
                role="button"
                tabIndex={0}
              >
                <div className="champ-tile-avatar">
                  {ag?.display_icon ? (
                    <img alt={p.primaryAgent} src={ag.display_icon} />
                  ) : (
                    <span>{p.player.slice(0, 2).toUpperCase()}</span>
                  )}
                </div>
                <div className="champ-tile-meta">
                  <strong>{p.player.toUpperCase()}</strong>
                  <div className="champ-tile-detail">
                    <span>{p.team} &middot; {p.kd.toFixed(2)} K/D</span>
                    <span className="champ-tile-pills">
                      {role && <i>{role.toUpperCase()}</i>}
                      {p.dnaProfile.is_op_threat && <b>OP THREAT</b>}
                    </span>
                  </div>
                </div>
                {!isSel && (
                  <button
                    className={`champ-tile-vs${isChall ? " active" : ""}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setChallengerName((prev) => (prev === p.player ? "" : p.player));
                      setBurstToken((b) => b + 1);
                      playSfx("ai");
                    }}
                    title={`Launch 1v1 Grand Finals Face-Off vs ${p.player}`}
                    type="button"
                  >
                    1V1
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </footer>
    </section>
  );
}

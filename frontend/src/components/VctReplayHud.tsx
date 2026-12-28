"use client";
/* eslint-disable @next/next/no-img-element */

import { useMemo } from "react";
import type { RiotAssetBundle, RoundReplay } from "@/lib/api";
import type { HoloTrail } from "@/components/HoloArena3D";

interface VctReplayHudProps {
  replay: RoundReplay | null;
  replayTrails: HoloTrail[];
  playhead: number;
  riotAssets: RiotAssetBundle | null;
}

const OFFICIAL_AGENT_ICONS: Record<string, string> = {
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
  iso: "https://media.valorant-api.com/agents/0e38b510-41a8-5780-5e8f-568b2a4f2d6c/displayicon.png",
  jett: "https://media.valorant-api.com/agents/add6443a-41bd-e414-f6ad-e58d267f4e95/displayicon.png",
  kayo: "https://media.valorant-api.com/agents/601dbbe7-43ce-be57-2a40-4abd24953621/displayicon.png",
  "kay/o": "https://media.valorant-api.com/agents/601dbbe7-43ce-be57-2a40-4abd24953621/displayicon.png",
  killjoy: "https://media.valorant-api.com/agents/1e58de9c-4950-5125-93e9-a0aee9f98746/displayicon.png",
  neon: "https://media.valorant-api.com/agents/bb2a4828-46eb-8cd1-e765-15848195d751/displayicon.png",
  omen: "https://media.valorant-api.com/agents/8e253930-4c05-31dd-1b6c-968525494517/displayicon.png",
  phoenix: "https://media.valorant-api.com/agents/eb93336a-449b-9c1b-0a54-a891f7921d69/displayicon.png",
  raze: "https://media.valorant-api.com/agents/f94c3b30-42be-e959-889c-5aa313dba261/displayicon.png",
  reyna: "https://media.valorant-api.com/agents/a3bfb853-43b2-7238-a4f1-ad90e9e46bcc/displayicon.png",
  sage: "https://media.valorant-api.com/agents/569fdd95-4d10-43ab-ca70-79becc718b46/displayicon.png",
  skye: "https://media.valorant-api.com/agents/6f2a04ca-43e0-be17-7f36-b3908627744d/displayicon.png",
  sova: "https://media.valorant-api.com/agents/320b2a48-4d9b-a075-30f1-1f93a9b638fa/displayicon.png",
  tejo: "https://media.valorant-api.com/agents/b444168c-4e35-8076-db47-ef9bf368f384/displayicon.png",
  viper: "https://media.valorant-api.com/agents/707eab51-4836-f488-046a-cda6bf494859/displayicon.png",
  vyse: "https://media.valorant-api.com/agents/efba5359-4016-a1e5-7626-b1ae76895940/displayicon.png",
  waylay: "https://media.valorant-api.com/agents/df1cb487-4902-002e-5c17-d28e83e78588/displayicon.png",
  yoru: "https://media.valorant-api.com/agents/7f94d92c-4234-0a36-9646-3a87eb8b5c89/displayicon.png",
};

interface HudSlot {
  player: string;
  team: string;
  isAttack: boolean;
  agent: string | null;
  deathTime: number | null;
}

interface ReplayTickerItem {
  id: string;
  time: number;
  label: string;
  count: number;
  deployableKey: string | null;
}

function resolveAgentIcon(riotAssets: RiotAssetBundle | null, agentName: string | null): string | null {
  if (!agentName) return null;
  const low = agentName.trim().toLowerCase();
  if (OFFICIAL_AGENT_ICONS[low]) return OFFICIAL_AGENT_ICONS[low];
  const rawAgents = (riotAssets as unknown as { agents?: unknown } | null)?.agents;
  const list: Array<Record<string, string | undefined>> = Array.isArray(rawAgents)
    ? (rawAgents as Array<Record<string, string | undefined>>)
    : rawAgents && typeof rawAgents === "object"
      ? Object.values(rawAgents as Record<string, Record<string, string | undefined>>)
      : [];
  const hit = list.find((a) => (a?.name || a?.display_name || "").toLowerCase() === low);
  return hit?.display_icon || null;
}

export default function VctReplayHud({
  replay,
  replayTrails,
  playhead,
  riotAssets,
}: VctReplayHudProps) {
  const hud = useMemo(() => {
    if (!replay) return null;

    const rec = replay as unknown as Record<string, string | undefined>;
    let slots: HudSlot[] = replayTrails.map((t) => ({
      player: t.player,
      team: t.team,
      isAttack: t.isAttack,
      agent: t.agent,
      deathTime: t.deathTime,
    }));

    // Fallback: build 5v5 roster directly from replay.timeline if replayTrails is empty
    if (slots.length === 0 && Array.isArray(replay.timeline)) {
      const byPlayer = new Map<string, HudSlot>();
      const atkName = (rec.attack_team || "").toLowerCase();
      let firstTeam = atkName;
      for (const ev of replay.timeline) {
        const er = ev as unknown as Record<string, string | number | undefined>;
        if (ev.type === "kill") {
          const kName = String(ev.killer || "").trim();
          const vName = String(ev.victim || "").trim();
          const kTeam = String(er.killer_team || er.team || "").trim();
          const vTeam = String(er.victim_team || "").trim();
          if (!firstTeam && kTeam) firstTeam = kTeam.toLowerCase();
          if (kName && !byPlayer.has(kName.toLowerCase())) {
            byPlayer.set(kName.toLowerCase(), {
              player: kName,
              team: kTeam || "ATK",
              isAttack: firstTeam ? kTeam.toLowerCase() === firstTeam : true,
              agent: (er.killer_agent as string | undefined) || null,
              deathTime: null,
            });
          }
          if (vName) {
            const key = vName.toLowerCase();
            const existing = byPlayer.get(key);
            if (existing) {
              if (typeof ev.clock_seconds === "number" && Number.isFinite(ev.clock_seconds)) {
                existing.deathTime = ev.clock_seconds;
              }
            } else {
              byPlayer.set(key, {
                player: vName,
                team: vTeam || "DEF",
                isAttack: firstTeam ? vTeam.toLowerCase() === firstTeam : false,
                agent: (er.victim_agent as string | undefined) || null,
                deathTime: typeof ev.clock_seconds === "number" && Number.isFinite(ev.clock_seconds) ? ev.clock_seconds : null,
              });
            }
          }
        }
      }
      slots = Array.from(byPlayer.values());
    }

    if (slots.length === 0) return null;

    const atkRoster = slots.filter((t) => t.isAttack).slice(0, 5);
    const defRoster = slots.filter((t) => !t.isAttack).slice(0, 5);

    const isAlive = (tr: HudSlot) => tr.deathTime === null || playhead < tr.deathTime;
    const atkAlive = atkRoster.filter(isAlive).length;
    const defAlive = defRoster.filter(isAlive).length;

    const atkTeam = atkRoster[0]?.team || rec.attack_team || "ATTACK";
    const defTeam = defRoster[0]?.team || rec.defense_team || "DEFENSE";

    const diff = atkAlive - defAlive;
    const atkWinPct = Math.max(6, Math.min(94, Math.round(50 + diff * 18.5)));

    const totalSec = Math.max(0, Math.floor(playhead));
    const mm = String(Math.floor(totalSec / 60)).padStart(2, "0");
    const ss = String(totalSec % 60).padStart(2, "0");

    return {
      atkRoster,
      defRoster,
      atkAlive,
      defAlive,
      atkTeam,
      defTeam,
      atkWinPct,
      clockText: `${mm}:${ss}`,
      mapLabel: (replay.map_name || "MAP").toUpperCase(),
      roundNum: replay.round_number,
    };
  }, [replay, replayTrails, playhead]);

  const ticker = useMemo(() => {
    if (!replay) return [];

    const ordered = replay.timeline
      .map((event, index) => ({ event, index }))
      .filter(({ event }) => typeof event.clock_seconds === "number" && Number.isFinite(event.clock_seconds) && event.clock_seconds <= playhead)
      .map(({ event, index }) => {
        const time = event.clock_seconds as number;
        if (event.type === "kill") {
          return {
            id: `kill-${index}`,
            time,
            label: `${event.killer} → ${event.victim} · ${(event.weapon_name || "WEAPON UNRECORDED").toUpperCase()}`,
            count: 1,
            deployableKey: null,
          } satisfies ReplayTickerItem;
        }
        if (event.type === "ability_cast") {
          const ability = event.ability_name.trim();
          if (!ability) return null;
          const normalizedAbility = ability.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
          const deployableKey = /sensor|spycam|camera|trap|tripwire|cage|nanoswarm|alarmbot|turret|barrier mesh|haunt|recon bolt|molly|snake bite|swarm/.test(normalizedAbility)
            ? `${(event.player || "").toLowerCase()}|${normalizedAbility}`
            : null;
          return {
            id: `ability-${index}`,
            time,
            label: `${event.player} · ${(event.agent || "AGENT").toUpperCase()} · ${ability.toUpperCase()}`,
            count: 1,
            deployableKey,
          } satisfies ReplayTickerItem;
        }
        if (event.type === "round_outcome") {
          return {
            id: `outcome-${index}`,
            time,
            label: `ROUND RESULT · ${(event.winner || "UNRECORDED").toUpperCase()}`,
            count: 1,
            deployableKey: null,
          } satisfies ReplayTickerItem;
        }
        return null;
      })
      .filter((item): item is ReplayTickerItem => item !== null)
      .sort((a, b) => a.time - b.time);

    const grouped: ReplayTickerItem[] = [];
    const lastDeployableIndex = new Map<string, number>();
    for (const item of ordered) {
      const previousIndex = item.deployableKey ? lastDeployableIndex.get(item.deployableKey) : undefined;
      const previous = previousIndex === undefined ? undefined : grouped[previousIndex];
      if (item.deployableKey && previous && item.time - previous.time <= 6) {
        previous.count += 1;
        previous.time = item.time;
        previous.id = item.id;
      } else {
        grouped.push({ ...item });
        if (item.deployableKey) lastDeployableIndex.set(item.deployableKey, grouped.length - 1);
      }
    }
    return grouped.sort((a, b) => a.time - b.time).slice(-5).reverse();
  }, [replay, playhead]);

  if (!hud && ticker.length === 0) return null;

  return (
    <div aria-label={hud ? "VCT Live 5v5 Broadcast Scoreboard and Recent Events" : "Recent replay events"} className="vct-replay-hud">
      {hud && (
        <>
      <div className="vct-hud-side atk">
        <div className="vct-hud-team-meta">
          <span className="vct-hud-side-tag atk">ATK</span>
          <strong>{hud.atkTeam.toUpperCase()}</strong>
          <span className="vct-hud-alive-num">{hud.atkAlive}</span>
        </div>
        <div className="vct-hud-slots">
          {hud.atkRoster.map((tr) => {
            const dead = tr.deathTime !== null && playhead >= tr.deathTime;
            const icon = resolveAgentIcon(riotAssets, tr.agent);
            return (
              <div className={`vct-hud-slot${dead ? " dead" : ""}`} key={`atk-${tr.player}`}>
                <div className="vct-slot-icon">
                  {icon ? (
                    <img alt={tr.agent || tr.player} referrerPolicy="no-referrer" src={icon} />
                  ) : (
                    <span>{tr.player.slice(0, 2).toUpperCase()}</span>
                  )}
                  {dead && <span className="vct-slot-x">&#10005;</span>}
                </div>
                <span className="vct-slot-name">{tr.player}</span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="vct-hud-center">
        <div className="vct-hud-round-row">
          <span className="vct-hud-map">{hud.mapLabel} &middot; R{hud.roundNum}</span>
          <strong className="vct-hud-clock">{hud.clockText}</strong>
          <span className="vct-hud-ratio">{hud.atkAlive}v{hud.defAlive}</span>
        </div>
        <div className="vct-hud-winbar" title={`Live Man-Advantage Win Probability: ${hud.atkWinPct}% ATK`}>
          <div className="vct-win-atk" style={{ width: `${hud.atkWinPct}%` }} />
          <div className="vct-win-def" style={{ width: `${100 - hud.atkWinPct}%` }} />
        </div>
        <div className="vct-hud-win-labels">
          <span style={{ color: "#38BDF8" }}>ATK {hud.atkWinPct}%</span>
          <span>LIVE WIN PROB</span>
          <span style={{ color: "#FF6B78" }}>DEF {100 - hud.atkWinPct}%</span>
        </div>
      </div>

      <div className="vct-hud-side def">
        <div className="vct-hud-team-meta right">
          <span className="vct-hud-alive-num def">{hud.defAlive}</span>
          <strong>{hud.defTeam.toUpperCase()}</strong>
          <span className="vct-hud-side-tag def">DEF</span>
        </div>
        <div className="vct-hud-slots right">
          {hud.defRoster.map((tr) => {
            const dead = tr.deathTime !== null && playhead >= tr.deathTime;
            const icon = resolveAgentIcon(riotAssets, tr.agent);
            return (
              <div className={`vct-hud-slot${dead ? " dead" : ""}`} key={`def-${tr.player}`}>
                <div className="vct-slot-icon">
                  {icon ? (
                    <img alt={tr.agent || tr.player} referrerPolicy="no-referrer" src={icon} />
                  ) : (
                    <span>{tr.player.slice(0, 2).toUpperCase()}</span>
                  )}
                  {dead && <span className="vct-slot-x">&#10005;</span>}
                </div>
                <span className="vct-slot-name">{tr.player}</span>
              </div>
            );
          })}
        </div>
      </div>
        </>
      )}
      {ticker.length > 0 && (
        <aside aria-label="Recent replay events" className="vct-event-ticker">
          <span className="vct-event-ticker-title">ROUND FEED</span>
          {ticker.map((item) => {
            const totalSeconds = Math.floor(item.time);
            const clock = `${String(Math.floor(totalSeconds / 60)).padStart(2, "0")}:${String(totalSeconds % 60).padStart(2, "0")}`;
            return (
              <div className="vct-event-ticker-row" key={item.id}>
                <time>{clock}</time>
                <span>{item.label}</span>
                {item.count > 1 && <b aria-label={`${item.count} repeated events`}>×{item.count}</b>}
              </div>
            );
          })}
        </aside>
      )}
    </div>
  );
}
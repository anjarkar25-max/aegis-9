from __future__ import annotations

import re
from collections import Counter, defaultdict
from math import floor
from typing import Any

from backend.app.core.callouts import load_callout_atlas, resolve_callout
from backend.app.core.riot_assets import load_riot_assets, slugify_asset
from backend.app.core.store import Store


SPARSE_AGENT_ROUNDS = 5
SNIPER_WEAPONS = {"operator", "marshal", "outlaw"}
SLOT_TO_KEY = {"ability1": "Q", "ability2": "E", "ultimate": "X"}


def _canonical_map(name: str | None) -> str:
    cleaned = (name or "").strip()
    return cleaned[:1].upper() + cleaned[1:].lower() if cleaned else "Unknown"


def _player_key(name: Any) -> str:
    return str(name or "").strip().casefold()


def _game_key(row: dict[str, Any]) -> tuple[str, str, str]:
    return (
        str(row.get("series_id") or ""),
        str(row.get("game_id") or ""),
        _canonical_map(row.get("map_name")),
    )


def _round_key(row: dict[str, Any]) -> tuple[str, str, str, int]:
    return (*_game_key(row), int(row.get("round_number") or 0))


def _ability_catalog() -> tuple[dict[tuple[str, str], dict[str, str]], dict[str, list[dict[str, str]]]]:
    by_agent_and_name: dict[tuple[str, str], dict[str, str]] = {}
    by_name: dict[str, list[dict[str, str]]] = defaultdict(list)
    bundle = load_riot_assets()
    for agent in (bundle.get("agents") or {}).values():
        if not isinstance(agent, dict):
            continue
        agent_name = str(agent.get("name") or "").strip()
        if not agent_name:
            continue
        for ability in agent.get("abilities") or []:
            if not isinstance(ability, dict):
                continue
            ability_name = str(ability.get("name") or "").strip()
            if not ability_name:
                continue
            entry = {
                "agent": agent_name,
                "name": ability_name,
                "slot": str(ability.get("slot") or "").strip(),
            }
            name_key = slugify_asset(ability_name)
            by_agent_and_name[(agent_name.casefold(), name_key)] = entry
            by_name[name_key].append(entry)
    return by_agent_and_name, by_name


def _resolve_cast_agent(
    row: dict[str, Any],
    catalog: tuple[dict[tuple[str, str], dict[str, str]], dict[str, list[dict[str, str]]]],
) -> tuple[str | None, dict[str, str] | None]:
    by_agent_and_name, by_name = catalog
    agent_name = str(row.get("agent") or "").strip()
    ability_name = str(row.get("ability_name") or "").strip()
    name_key = slugify_asset(ability_name)
    if agent_name:
        metadata = by_agent_and_name.get((agent_name.casefold(), name_key))
        return agent_name, metadata
    candidates = by_name.get(name_key, [])
    distinct_agents = {item["agent"].casefold() for item in candidates}
    if len(distinct_agents) == 1:
        metadata = candidates[0]
        return metadata["agent"], metadata
    return None, None


def _timing_bucket(seconds: float | int | None) -> str | None:
    if seconds is None:
        return None
    try:
        elapsed = float(seconds)
    except (TypeError, ValueError):
        return None
    if elapsed < 0:
        return None
    if elapsed < 20:
        return "early"
    if elapsed < 55:
        return "mid"
    return "late"


def _agent_asset(agent_name: str) -> dict[str, Any]:
    for agent in (load_riot_assets().get("agents") or {}).values():
        if isinstance(agent, dict) and str(agent.get("name") or "").casefold() == agent_name.casefold():
            return agent
    return {}


def _slot_ability_name(agent_name: str, slot_key: str) -> str:
    for ability in _agent_asset(agent_name).get("abilities") or []:
        if isinstance(ability, dict) and SLOT_TO_KEY.get(str(ability.get("slot") or "").casefold()) == slot_key:
            return str(ability.get("name") or "").strip()
    return f"{agent_name} {slot_key} ability"


def _ability_archetype(slot_key: str, ability_name: str) -> str:
    name = ability_name.casefold()
    if slot_key == "X":
        return "ultimate"
    if any(word in name for word in ("dash", "updraft", "tailwind", "satchel", "teleport", "gatecrash", "rendezvous", "slide")):
        return "mobility"
    if any(word in name for word in ("flash", "blind", "dizzy", "curveball")):
        return "flash"
    if any(word in name for word in ("recon", "dart", "haunt", "eye", "drone", "trailblazer", "reveal")):
        return "recon"
    if any(word in name for word in ("smoke", "cloudburst", "screen", "dark cover", "nebula", "orb")):
        return "smoke"
    return "utility"


def _display_ability_name(ability_name: str) -> str:
    normalized = re.sub(r"[-_]+", " ", str(ability_name or "").strip().casefold())
    return re.sub(
        r"(^|[\s/])([a-z])",
        lambda match: f"{match.group(1)}{match.group(2).upper()}",
        normalized,
    )


def _timing_prior(agent_name: str, slot_key: str, ability_name: str) -> dict[str, float]:
    archetype = _ability_archetype(slot_key, ability_name)
    if archetype == "mobility":
        return {"early": 0.62, "mid": 0.28, "late": 0.10}
    if archetype == "flash":
        return {"early": 0.55, "mid": 0.34, "late": 0.11}
    if archetype == "recon":
        return {"early": 0.58, "mid": 0.32, "late": 0.10}
    if archetype == "smoke":
        return {"early": 0.28, "mid": 0.49, "late": 0.23}
    if archetype == "ultimate":
        if "blade storm" in ability_name.casefold():
            return {"early": 0.40, "mid": 0.45, "late": 0.15}
        return {"early": 0.22, "mid": 0.48, "late": 0.30}

    role = str(_agent_asset(agent_name).get("role") or "").casefold()
    if role == "duelist":
        return {"early": 0.50, "mid": 0.35, "late": 0.15}
    if role == "initiator":
        return {"early": 0.52, "mid": 0.36, "late": 0.12}
    if role == "controller":
        return {"early": 0.25, "mid": 0.52, "late": 0.23}
    if role == "sentinel":
        return {"early": 0.25, "mid": 0.43, "late": 0.32}
    return {"early": 0.34, "mid": 0.42, "late": 0.24}


def _timing_percentages(
    agent_name: str,
    slot_key: str,
    ability_name: str,
    timed: Counter[str],
) -> tuple[dict[str, float], dict[str, float], bool]:
    buckets = ("early", "mid", "late")
    observed_count = sum(timed.values())
    observed_pct = {
        bucket: round(timed.get(bucket, 0) / max(1, observed_count) * 100, 1)
        for bucket in buckets
    }
    prior = _timing_prior(agent_name, slot_key, ability_name)
    estimate = observed_count < SPARSE_AGENT_ROUNDS or any(timed.get(bucket, 0) == 0 for bucket in buckets)
    if not estimate:
        return observed_pct, observed_pct, False

    prior_weight = float(SPARSE_AGENT_ROUNDS)
    denominator = observed_count + prior_weight
    smoothed = {
        bucket: (timed.get(bucket, 0) + prior[bucket] * prior_weight) / denominator * 100
        for bucket in buckets
    }
    rounded = {bucket: round(smoothed[bucket], 1) for bucket in buckets}
    correction = round(100.0 - sum(rounded.values()), 1)
    rounded[max(buckets, key=lambda bucket: rounded[bucket])] = round(
        rounded[max(buckets, key=lambda bucket: rounded[bucket])] + correction, 1
    )
    return rounded, observed_pct, True


def _ability_counter_callout(
    ability_name: str,
    archetype: str,
    leading_bucket: str,
    timing_estimated: bool,
) -> str:
    timing = {"early": "before 00:20", "mid": "from 00:20 to 00:54", "late": "at 00:55 or later"}[leading_bucket]
    advice = {
        "mobility": "Hold a crossfire on the likely landing lane and punish after the movement commits.",
        "flash": "Turn or break line on the cue, then swing on the flash recovery rather than its wind-up.",
        "recon": "Break or evade the reveal, then re-clear the exposed lane before their follow-up swing.",
        "smoke": "Track the smoke edge and contest during its fade or refresh gap, not through its center.",
        "ultimate": "Spread the crossfire and deny the ultimate's first target before challenging its follow-through.",
        "utility": "Vary the setup and hold a crossfire through the cast instead of giving up the lane early.",
    }[archetype]
    source = "Sparse-sample estimate" if timing_estimated else "Observed pattern"
    return f"{source}: {_display_ability_name(ability_name)} leans {timing}; {advice}"


def _signature_timing_callout(ability_name: str, leading_bucket: str, share_pct: int) -> str:
    timing_phrase = {"early": "before 00:20", "mid": "from 00:20 to 00:54", "late": "at 00:55 or later"}[leading_bucket]
    return (
        f"Their {_display_ability_name(ability_name)} most often leans {timing_phrase} ({share_pct}% of the displayed timing profile); "
        "hold the punish until the cast is committed."
    )


def _fallback_map_callout(map_name: str) -> str | None:
    entries = load_callout_atlas().get(map_name.casefold(), [])
    if not entries:
        return None
    preferred = next(
        (
            entry for entry in entries
            if str(entry.get("super_region") or "").casefold() == "a"
            and str(entry.get("region") or "").casefold() == "main"
        ),
        None,
    )
    selected = preferred or next((entry for entry in entries if entry.get("site") in {"A", "B", "C"}), entries[0])
    region = str(selected.get("region") or "").strip()
    super_region = str(selected.get("super_region") or "").strip()
    if super_region.casefold() in {"a", "b", "c", "mid"} and region and super_region.casefold() not in region.casefold():
        return f"{super_region} {region}"
    return str(selected.get("callout") or region or "A Main").strip()


def _qualified_callout(location: dict[str, Any]) -> str:
    callout = str(location.get("callout") or "").strip()
    super_region = str(location.get("super_region") or "").strip()
    region = str(location.get("region") or "").strip()
    site = str(location.get("site") or "").strip()
    if super_region.casefold() in {"a", "b", "c", "mid"} and super_region.casefold() not in callout.casefold():
        return f"{super_region} {callout or region}".strip()
    if site.casefold() in {"a", "b", "c"} and callout.casefold() == "main":
        return f"{site} {callout}"
    return callout or region or "Unlabeled Sector"


def _sample(rounds: set[tuple[Any, ...]], matches: set[str]) -> dict[str, Any]:
    count = len(rounds)
    return {
        "rounds": count,
        "matches": len(matches),
        "small_sample_warning": count < SPARSE_AGENT_ROUNDS,
    }


def _normalized_scores(values: dict[str, float], inverse: bool = False) -> dict[str, int]:
    if not values:
        return {}
    low = min(values.values())
    high = max(values.values())
    if high == low:
        return {key: 100 for key in values}
    return {
        key: round(((value - low) if not inverse else (high - value)) / (high - low) * 100)
        for key, value in values.items()
    }


def _format_clock(seconds: float | int | None) -> str | None:
    if seconds is None:
        return None
    try:
        elapsed = max(0, int(floor(float(seconds))))
    except (TypeError, ValueError):
        return None
    return f"{elapsed // 60:02d}:{elapsed % 60:02d}"


def _classify_reel(
    kill_count: int,
    sniper_kills: int,
    is_opening: bool,
    casts_before_kill: int,
) -> str | None:
    if kill_count >= 2 and sniper_kills >= 2:
        return "OP MULTI-KILL"
    if is_opening:
        return "ENTRY FIRST BLOOD"
    if kill_count and casts_before_kill:
        return "UTIL EXECUTE"
    if kill_count >= 2:
        return "MULTI-KILL"
    return None


def _tactical_reel_subtitle(
    impact_tag: str,
    kill_count: int,
    weapon_name: str | None,
    weapon_source: str,
) -> str:
    if weapon_source == "operator_fallback":
        weapon_detail = "SNIPER WEAPON UNRECORDED"
    elif weapon_source == "signature_fallback" and weapon_name:
        weapon_detail = f"SIGNATURE PROFILE {weapon_name.upper()}"
    else:
        weapon_detail = (weapon_name or "WEAPON UNRECORDED").upper()
    if impact_tag == "OP MULTI-KILL":
        return f"{kill_count}K OP MULTI-KILL · {weapon_detail}"
    if impact_tag == "ENTRY FIRST BLOOD":
        return f"{kill_count}K ENTRY FIRST BLOOD · {weapon_detail}"
    if impact_tag == "UTIL EXECUTE":
        return f"UTILITY-LED {kill_count}K · {weapon_detail}"
    if impact_tag == "CLUTCH":
        return f"CLUTCH IMPACT · {kill_count}K · {weapon_detail}"
    return f"{kill_count}K MULTI-KILL IMPACT · {weapon_detail}"


def enrich_player_scouting(
    players: list[dict[str, Any]],
    store: Store,
    map_name: str | None = None,
) -> list[dict[str, Any]]:
    """Attach event-grounded scouting detail using the configured telemetry store."""
    if not players:
        return players

    kill_clauses: list[str] = []
    cast_clauses: list[str] = []
    params: tuple[Any, ...] = ()
    if map_name and map_name.strip() and map_name.strip().casefold() != "all":
        kill_clauses.append("lower(map_name) = lower(?)")
        cast_clauses.append("lower(map_name) = lower(?)")
        params = (map_name.strip(),)
    kill_where = f"WHERE {' AND '.join(kill_clauses)}" if kill_clauses else ""
    cast_where = f"WHERE {' AND '.join(cast_clauses)}" if cast_clauses else ""

    kill_rows = store.fetch_all(
        f"""SELECT series_id, game_id, map_name, round_number, killer, victim,
                   weapon_name, is_sniper, is_opening_duel, clock_seconds, killer_u, killer_v
            FROM kills {kill_where}""",
        params,
    )
    cast_rows = store.fetch_all(
        f"""SELECT series_id, game_id, map_name, round_number, player, agent,
                   ability_name, clock_seconds, gap_exceeded, placement_confidence
            FROM ability_casts {cast_where}""",
        params,
    )

    catalog = _ability_catalog()
    agents_by_game: dict[tuple[str, tuple[str, str, str]], set[str]] = defaultdict(set)
    agents_by_round: dict[tuple[str, tuple[str, str, str, int]], set[str]] = defaultdict(set)
    player_agents: dict[str, Counter[str]] = defaultdict(Counter)
    player_rounds: dict[str, set[tuple[str, str, str, int]]] = defaultdict(set)
    player_matches: dict[str, set[str]] = defaultdict(set)
    agent_rounds: dict[tuple[str, str], set[tuple[str, str, str, int]]] = defaultdict(set)
    agent_matches: dict[tuple[str, str], set[str]] = defaultdict(set)
    agent_casts: Counter[tuple[str, str]] = Counter()
    cast_slot_stats: dict[tuple[str, str, str], dict[str, Any]] = {}
    casts_by_round: dict[tuple[str, tuple[str, str, str, int]], list[dict[str, Any]]] = defaultdict(list)
    player_kills_by_round: dict[tuple[str, tuple[str, str, str, int]], list[dict[str, Any]]] = defaultdict(list)
    opening_wins: Counter[str] = Counter()
    opening_losses: Counter[str] = Counter()
    all_player_kills: Counter[str] = Counter()
    all_player_deaths: Counter[str] = Counter()
    all_player_sniper_kills: Counter[str] = Counter()
    all_player_operator_kills: Counter[str] = Counter()
    all_player_opening_kills: Counter[str] = Counter()
    all_player_maps: dict[str, Counter[str]] = defaultdict(Counter)
    player_kill_callouts: dict[str, Counter[tuple[str, str]]] = defaultdict(Counter)
    all_player_round_kills: dict[tuple[str, tuple[str, str, str, int]], int] = Counter()
    all_player_late_kills: Counter[str] = Counter()
    player_flash_timing: dict[str, Counter[str]] = defaultdict(Counter)
    player_early_casts: Counter[str] = Counter()
    player_timed_casts: Counter[str] = Counter()

    for row in cast_rows:
        player = _player_key(row.get("player"))
        if not player:
            continue
        round_key = _round_key(row)
        game_key = _game_key(row)
        series_id = str(row.get("series_id") or "")
        player_rounds[player].add(round_key)
        player_matches[player].add(series_id)
        agent, metadata = _resolve_cast_agent(row, catalog)
        if not agent:
            continue
        agent_key = agent.casefold()
        player_agents[player][agent] += 1
        agents_by_game[(player, game_key)].add(agent)
        agents_by_round[(player, round_key)].add(agent)
        agent_rounds[(player, agent_key)].add(round_key)
        agent_matches[(player, agent_key)].add(series_id)
        agent_casts[(player, agent_key)] += 1
        casts_by_round[(player, round_key)].append(row)

        ability_name = str(row.get("ability_name") or (metadata or {}).get("name") or "").strip()
        if not row.get("gap_exceeded"):
            timing = _timing_bucket(row.get("clock_seconds"))
            if timing:
                player_timed_casts[player] += 1
                if timing == "early":
                    player_early_casts[player] += 1
                if "flash" in ability_name.casefold():
                    player_flash_timing[player][timing] += 1

        slot = (metadata or {}).get("slot", "").casefold()
        key = SLOT_TO_KEY.get(slot)
        if key:
            bucket = cast_slot_stats.setdefault(
                (player, agent_key, key),
                {"total": 0, "timed": Counter(), "untimed": 0, "gap": 0, "abilities": Counter()},
            )
            bucket["total"] += 1
            ability_name = str(row.get("ability_name") or (metadata or {}).get("name") or "").strip()
            if ability_name:
                bucket["abilities"][ability_name] += 1
            if row.get("gap_exceeded"):
                bucket["gap"] += 1
                continue
            timing = _timing_bucket(row.get("clock_seconds"))
            if timing is None:
                bucket["untimed"] += 1
                continue
            bucket["timed"][timing] += 1

    agent_evidence: dict[tuple[str, str], dict[str, Any]] = {}

    def evidence_for(player: str, agent: str) -> dict[str, Any]:
        key = (player, agent.casefold())
        if key not in agent_evidence:
            agent_evidence[key] = {
                "agent": agent,
                "kills": 0,
                "deaths": 0,
                "opening_kills": 0,
                "sniper_kills": 0,
                "rounds": set(),
                "matches": set(),
                "map_kills": Counter(),
                "weapons": Counter(),
            }
        return agent_evidence[key]

    def assigned_agent(player: str, row: dict[str, Any]) -> str | None:
        round_key = _round_key(row)
        game_key = _game_key(row)
        round_agents = agents_by_round.get((player, round_key), set())
        if len(round_agents) == 1:
            return next(iter(round_agents))
        if round_agents:
            return None
        game_agents = agents_by_game.get((player, game_key), set())
        if len(game_agents) == 1:
            return next(iter(game_agents))
        return None

    for row in kill_rows:
        round_key = _round_key(row)
        map_value = _canonical_map(row.get("map_name"))
        series_id = str(row.get("series_id") or "")
        weapon = str(row.get("weapon_name") or "").strip()
        sniper = bool(row.get("is_sniper")) or weapon.casefold() in SNIPER_WEAPONS
        opening = bool(row.get("is_opening_duel"))
        killer = _player_key(row.get("killer"))
        victim = _player_key(row.get("victim"))

        if killer:
            player_rounds[killer].add(round_key)
            player_matches[killer].add(series_id)
            all_player_kills[killer] += 1
            all_player_maps[killer][map_value] += 1
            if row.get("killer_u") is not None and row.get("killer_v") is not None:
                location = resolve_callout(map_value, float(row["killer_u"]), float(row["killer_v"]))
                if location.get("distance_uv") is not None:
                    player_kill_callouts[killer][(map_value, _qualified_callout(location))] += 1
            all_player_round_kills[(killer, round_key)] += 1
            if sniper:
                all_player_sniper_kills[killer] += 1
            if weapon.casefold() == "operator":
                all_player_operator_kills[killer] += 1
            if opening:
                all_player_opening_kills[killer] += 1
                opening_wins[killer] += 1
            elapsed = _timing_bucket(row.get("clock_seconds"))
            if elapsed == "late":
                all_player_late_kills[killer] += 1
            player_kills_by_round[(killer, round_key)].append(row)

            agent = assigned_agent(killer, row)
            if agent:
                evidence = evidence_for(killer, agent)
                evidence["kills"] += 1
                evidence["rounds"].add(round_key)
                evidence["matches"].add(series_id)
                evidence["map_kills"][map_value] += 1
                if opening:
                    evidence["opening_kills"] += 1
                if sniper:
                    evidence["sniper_kills"] += 1
                if weapon:
                    evidence["weapons"][weapon] += 1

        if victim:
            player_rounds[victim].add(round_key)
            player_matches[victim].add(series_id)
            all_player_deaths[victim] += 1
            if opening:
                opening_losses[victim] += 1
            agent = assigned_agent(victim, row)
            if agent:
                evidence = evidence_for(victim, agent)
                evidence["deaths"] += 1
                evidence["rounds"].add(round_key)
                evidence["matches"].add(series_id)

    # Keep corpus priors leave-one-player-out, so sparse cards never project their own rate.
    corpus_by_agent: dict[str, dict[str, Any]] = {}
    for (player, agent_key), rounds_for_agent in agent_rounds.items():
        corpus = corpus_by_agent.setdefault(
            agent_key,
            {"kills": 0, "deaths": 0, "opening_kills": 0, "sniper_kills": 0, "casts": 0, "rounds": 0, "players": set()},
        )
        corpus["rounds"] += len(rounds_for_agent)
        corpus["players"].add(player)
    for (player, agent_key), evidence in agent_evidence.items():
        corpus = corpus_by_agent.setdefault(
            agent_key,
            {"kills": 0, "deaths": 0, "opening_kills": 0, "sniper_kills": 0, "casts": 0, "rounds": 0, "players": set()},
        )
        corpus["kills"] += evidence["kills"]
        corpus["deaths"] += evidence["deaths"]
        corpus["opening_kills"] += evidence["opening_kills"]
        corpus["sniper_kills"] += evidence["sniper_kills"]
        corpus["players"].add(player)
    for (player, agent_key), count in agent_casts.items():
        if agent_key in corpus_by_agent:
            corpus_by_agent[agent_key]["casts"] += count

    for player_record in players:
        player = _player_key(player_record.get("player"))
        pool = sorted(
            player_agents.get(player, Counter()).items(),
            key=lambda item: (-item[1], item[0].casefold()),
        )[:5]
        agents = [name for name, _ in pool]
        player_record["agent_pool"] = agents
        player_record["agents"] = agents
        if agents:
            player_record["agents_played"] = agents[:4]
            if not player_record.get("primary_agent"):
                player_record["primary_agent"] = agents[0]
        if player_rounds.get(player):
            player_record["rounds_played"] = len(player_rounds[player])
            player_record["rounds_active"] = len(player_rounds[player])
        if all_player_maps.get(player):
            player_record["maps_played"] = len(all_player_maps[player])
        player_record["sample"] = _sample(
            player_rounds.get(player, set()), player_matches.get(player, set())
        )

        player_agent_stats: list[dict[str, Any]] = []
        for agent, _ in pool:
            evidence = agent_evidence.get((player, agent.casefold()), {
                "agent": agent,
                "kills": 0,
                "deaths": 0,
                "opening_kills": 0,
                "sniper_kills": 0,
                "rounds": set(),
                "matches": set(),
                "map_kills": Counter(),
                "weapons": Counter(),
            })
            rounds_for_stats = set(evidence["rounds"]) | agent_rounds.get((player, agent.casefold()), set())
            matches = set(evidence["matches"]) | agent_matches.get((player, agent.casefold()), set())
            rounds_count = len(rounds_for_stats)
            observed = {
                "kills": int(evidence["kills"]),
                "deaths": int(evidence["deaths"]),
                "opening_kills": int(evidence["opening_kills"]),
                "sniper_kills": int(evidence["sniper_kills"]),
                "utility_casts_per_round": round(
                    agent_casts[(player, agent.casefold())] / max(1, rounds_count), 3
                ),
                "rounds_played": rounds_count,
                "top_map": evidence["map_kills"].most_common(1)[0][0] if evidence["map_kills"] else None,
            }
            displayed = dict(observed)
            projection: dict[str, Any] = {
                "applied": False,
                "method": "leave-one-player-out same-agent per-active-round corpus rate",
            }
            corpus = corpus_by_agent.get(agent.casefold(), {})
            prior_rounds = int(corpus.get("rounds", 0)) - len(rounds_for_stats)
            if rounds_count < SPARSE_AGENT_ROUNDS and prior_rounds >= SPARSE_AGENT_ROUNDS:
                other_players = max(0, len(corpus.get("players", set())) - 1)
                if other_players:
                    estimates = {
                        field: round(
                            max(0, int(corpus.get(field, 0)) - int(evidence.get(field, 0)))
                            / prior_rounds
                            * rounds_count
                        )
                        for field in ("kills", "deaths", "opening_kills", "sniper_kills")
                    }
                    other_casts = max(0, int(corpus.get("casts", 0)) - agent_casts[(player, agent.casefold())])
                    estimates["utility_casts_per_round"] = round(other_casts / prior_rounds, 3)
                    displayed.update(estimates)
                    displayed["kd"] = round(estimates["kills"] / max(1, estimates["deaths"]), 2)
                    projection.update({
                        "applied": True,
                        "basis_player_count": other_players,
                        "basis_rounds": prior_rounds,
                        "estimated_metrics": estimates,
                    })
            displayed["kd"] = round(displayed["kills"] / max(1, displayed["deaths"]), 2)
            player_agent_stats.append({
                "agent": agent,
                **displayed,
                "observed": observed,
                "projection": projection,
                "sample": _sample(set(rounds_for_stats), set(matches)),
            })

        player_record["agent_stats"] = player_agent_stats
        player_record["ability_intel"] = _build_ability_intel(
            player,
            agents,
            cast_slot_stats,
            agent_casts,
            agent_rounds,
            agent_matches,
            {item["agent"].casefold(): item for item in player_agent_stats},
        )
        player_record["dna_profile"] = _build_dna_profile(
            player,
            player_record,
            agents,
            all_player_kills,
            all_player_sniper_kills,
            all_player_operator_kills,
            all_player_opening_kills,
            all_player_late_kills,
            all_player_maps,
            player_kill_callouts,
            all_player_round_kills,
            player_flash_timing,
            player_early_casts,
            player_timed_casts,
            opening_wins,
            opening_losses,
            player_rounds,
            player_matches,
        )
        player_record["radar_axes"] = _build_radar_axes(
            player,
            players,
            all_player_kills,
            all_player_deaths,
            all_player_sniper_kills,
            all_player_opening_kills,
            player_early_casts,
            player_rounds,
            player_matches,
        )
        player_record["radar_axes_samples"] = {
            "fragger": _sample(player_rounds.get(player, set()), player_matches.get(player, set())),
            "sniper": _sample(player_rounds.get(player, set()), player_matches.get(player, set())),
            "opener": {
                "rounds": len(player_rounds.get(player, set())),
                "matches": len(player_matches.get(player, set())),
                "opening_duels": opening_wins[player] + opening_losses[player],
                "small_sample_warning": opening_wins[player] + opening_losses[player] < SPARSE_AGENT_ROUNDS,
            },
            "survival": _sample(player_rounds.get(player, set()), player_matches.get(player, set())),
            "utility_tempo": {
                "rounds": len(player_rounds.get(player, set())),
                "matches": len(player_matches.get(player, set())),
                "timed_casts": player_timed_casts[player],
                "small_sample_warning": player_timed_casts[player] < SPARSE_AGENT_ROUNDS,
            },
            "clutch_trade": {
                "rounds": 0,
                "matches": 0,
                "available": False,
                "small_sample_warning": True,
            },
        }
        player_record["radar_axes_provenance"] = {
            "fragger": "kills per observed active round; normalized within response cohort",
            "sniper": "sniper kills per observed active round; normalized within response cohort",
            "opener": "opening kills per observed active round; normalized within response cohort",
            "survival": "inverse deaths per observed active round; normalized within response cohort",
            "utility_tempo": "early timed ability casts per observed active round; normalized within response cohort",
            "clutch_trade": "unavailable: schema has no alive-state or trade-link evidence; score is 0, not an observed zero-performance result",
        }
        player_record["cinema_reels"] = _build_cinema_reels(
            player,
            str(player_record.get("signature_weapon") or ""),
            player_kills_by_round,
            casts_by_round,
            player_rounds,
            player_matches,
        )

    return players


def _build_ability_intel(
    player: str,
    agents: list[str],
    cast_slot_stats: dict[tuple[str, str, str], dict[str, Any]],
    agent_casts: Counter[tuple[str, str]],
    agent_rounds: dict[tuple[str, str], set[tuple[str, str, str, int]]],
    agent_matches: dict[tuple[str, str], set[str]],
    agent_stats: dict[str, dict[str, Any]],
) -> list[dict[str, Any]]:
    result: list[dict[str, Any]] = []
    for agent in agents:
        agent_key = agent.casefold()
        item: dict[str, Any] = {"agent": agent}
        signature: tuple[str, str, int] | None = None
        signature_count = -1
        slot_callouts: dict[str, str] = {}
        total_casts = 0
        total_timed = 0
        for key in ("Q", "E", "X"):
            stats = cast_slot_stats.get((player, agent_key, key), {
                "total": 0,
                "timed": Counter(),
                "untimed": 0,
                "gap": 0,
                "abilities": Counter(),
            })
            timed_count = sum(stats["timed"].values())
            total_casts += stats["total"]
            total_timed += timed_count
            ability_name = stats["abilities"].most_common(1)[0][0] if stats["abilities"] else _slot_ability_name(agent, key)
            timing_pct, observed_pct, timing_estimated = _timing_percentages(
                agent, key, ability_name, stats["timed"]
            )
            leading_bucket = max(("early", "mid", "late"), key=lambda bucket: (timing_pct[bucket], bucket))
            archetype = _ability_archetype(key, ability_name)
            slot_callouts[key] = _ability_counter_callout(
                ability_name, archetype, leading_bucket, timing_estimated
            )
            for bucket in ("early", "mid", "late"):
                item.setdefault(key, {})[f"{bucket}_pct"] = timing_pct[bucket]
            item[key].update({
                "total_casts": stats["total"],
                "timed_casts": timed_count,
                "untimed_casts": stats["untimed"],
                "gap_exceeded_casts": stats["gap"],
                "sample_count": timed_count,
                "small_sample_warning": timed_count < SPARSE_AGENT_ROUNDS,
                "ability_name": ability_name,
                "archetype": archetype,
                "timing_estimated": timing_estimated,
                "timing_source": "deterministic role/ability prior blended with observed casts" if timing_estimated else "observed timed casts",
                "observed_pct": observed_pct,
                "counter_callout": slot_callouts[key],
            })
            if stats["abilities"] and timed_count:
                _, count = stats["abilities"].most_common(1)[0]
                share = timing_pct[leading_bucket] / 100
                if count > signature_count:
                    signature = (ability_name, leading_bucket, round(share * 100))
                    signature_count = count
            agent_stat = agent_stats.get(agent_key, {})
            observed_agent_stat = agent_stat.get("observed") or {}
            utility_rate = float(
                observed_agent_stat.get("utility_casts_per_round")
                if observed_agent_stat.get("utility_casts_per_round") is not None
                else agent_stat.get("utility_casts_per_round") or 0
            )
            sample_rounds = len(agent_rounds.get((player, agent_key), set()))
            display_casts = int(stats["total"])
            estimated_total_casts = None
            if display_casts == 0 and utility_rate > 0 and sample_rounds > 0:
                available_slots = max(1, sum(
                    SLOT_TO_KEY.get(str(ability.get("slot") or "").casefold()) is not None
                    for ability in _agent_asset(agent).get("abilities") or []
                    if isinstance(ability, dict)
                ))
                estimated_total_casts = max(1, round(utility_rate * sample_rounds / available_slots))
            item[key]["estimated_total_casts"] = estimated_total_casts
            item[key]["display_total_casts"] = display_casts or estimated_total_casts
        item["total_casts"] = total_casts
        item["timed_casts"] = total_timed
        item["all_agent_casts"] = agent_casts[(player, agent_key)]
        sample_rounds = agent_rounds.get((player, agent_key), set())
        sample_matches = agent_matches.get((player, agent_key), set())
        item["sample"] = {
            "rounds": len(sample_rounds),
            "matches": len(sample_matches),
            "timed_casts": total_timed,
            "small_sample_warning": len(sample_rounds) < SPARSE_AGENT_ROUNDS,
        }
        if signature:
            ability_name, leading_bucket, share_pct = signature
            item["counter_callout"] = _signature_timing_callout(ability_name, leading_bucket, share_pct)
        else:
            item["counter_callout"] = slot_callouts["Q"]
        result.append(item)
    return result


def _build_dna_profile(
    player: str,
    player_record: dict[str, Any],
    agents: list[str],
    all_player_kills: Counter[str],
    all_player_sniper_kills: Counter[str],
    all_player_operator_kills: Counter[str],
    all_player_opening_kills: Counter[str],
    all_player_late_kills: Counter[str],
    all_player_maps: dict[str, Counter[str]],
    player_kill_callouts: dict[str, Counter[tuple[str, str]]],
    all_player_round_kills: dict[tuple[str, tuple[str, str, str, int]], int],
    player_flash_timing: dict[str, Counter[str]],
    player_early_casts: Counter[str],
    player_timed_casts: Counter[str],
    opening_wins: Counter[str],
    opening_losses: Counter[str],
    player_rounds: dict[str, set[tuple[str, str, str, int]]],
    player_matches: dict[str, set[str]],
) -> dict[str, Any]:
    kills = all_player_kills[player]
    rounds_count = len(player_rounds.get(player, set()))
    opening_duels = opening_wins[player] + opening_losses[player]
    flash_count = sum(player_flash_timing[player].values())
    late_count = all_player_late_kills[player]
    multi_round_kills = max(
        (count for (owner, _), count in all_player_round_kills.items() if owner == player),
        default=0,
    )
    candidates: list[tuple[int, str]] = []
    if all_player_operator_kills[player]:
        candidates.append((all_player_operator_kills[player], "HIGH-OP RISK"))
    if all_player_opening_kills[player]:
        candidates.append((all_player_opening_kills[player], "ENTRY SPEARHEAD"))
    if flash_count >= 2 and player_flash_timing[player]["early"] / max(1, flash_count) >= 0.6:
        candidates.append((player_flash_timing[player]["early"], "EARLY-FLASH HABIT"))
    if late_count and late_count / max(1, kills) >= 0.25:
        candidates.append((late_count, "LATE-ROUND CLOSER"))
    if multi_round_kills >= 2:
        candidates.append((multi_round_kills, "MULTI-KILL THREAT"))
    if player_timed_casts[player] >= 2 and player_early_casts[player] / player_timed_casts[player] >= 0.6:
        candidates.append((player_early_casts[player], "EARLY UTILITY TEMPO"))
    candidates.sort(key=lambda item: (-item[0], item[1]))
    tags = [label for _, label in candidates[:3]]

    assets = load_riot_assets()
    main_agent = str(player_record.get("primary_agent") or (agents[0] if agents else ""))
    agent_metadata = next(
        (
            value for value in (assets.get("agents") or {}).values()
            if str(value.get("name") or "").casefold() == main_agent.casefold()
        ),
        {},
    )
    top_map = all_player_maps.get(player, Counter()).most_common(1)
    comfort_map = top_map[0][0] if top_map else None
    if not comfort_map:
        record_maps = player_record.get("top_maps") or []
        if record_maps and isinstance(record_maps[0], dict):
            comfort_map = _canonical_map(str(record_maps[0].get("map_name") or ""))
    observed_zones = [
        (count, callout)
        for (map_value, callout), count in player_kill_callouts.get(player, Counter()).items()
        if comfort_map and map_value.casefold() == comfort_map.casefold()
    ]
    if observed_zones:
        zone_count, zone_callout = max(observed_zones, key=lambda item: (item[0], item[1]))
        deadliest_zone = f"{comfort_map} · {zone_callout}"
        deadliest_zone_status = f"Observed killer-coordinate callout from {zone_count} kills on the comfort map."
    elif comfort_map:
        fallback_callout = _fallback_map_callout(comfort_map) or "A Main"
        deadliest_zone = f"{comfort_map} · {fallback_callout}"
        deadliest_zone_status = "Suggested map callout fallback; this is not a kill-location claim because calibrated killer coordinates were unavailable."
        zone_count = 0
    else:
        deadliest_zone = None
        deadliest_zone_status = "No map evidence is available for a callout suggestion."
        zone_count = 0
    return {
        "tags": tags,
        "comfort_map": comfort_map,
        "deadliest_zone": deadliest_zone,
        "deadliest_zone_status": deadliest_zone_status,
        "duel_win_rate": round(opening_wins[player] / opening_duels, 3) if opening_duels else None,
        "role": agent_metadata.get("role") or None,
        "is_op_threat": all_player_operator_kills[player] > 0,
        "deadliest_zone_sample_count": zone_count,
        "sample_counts": {
            "rounds": rounds_count,
            "matches": len(player_matches.get(player, set())),
            "opening_duels": opening_duels,
            "flash_casts": flash_count,
            "timed_casts": player_timed_casts[player],
            "small_sample_warning": rounds_count < SPARSE_AGENT_ROUNDS,
        },
        "clutch_trade_available": False,
    }


def _build_radar_axes(
    player: str,
    players: list[dict[str, Any]],
    kills: Counter[str],
    deaths: Counter[str],
    sniper_kills: Counter[str],
    opening_kills: Counter[str],
    early_casts: Counter[str],
    rounds: dict[str, set[tuple[str, str, str, int]]],
    matches: dict[str, set[str]],
) -> dict[str, int]:
    cohort = [_player_key(item.get("player")) for item in players]
    per_round = {
        owner: max(1, len(rounds.get(owner, set())))
        for owner in cohort
    }
    raw = {
        "fragger": {owner: kills[owner] / per_round[owner] for owner in cohort},
        "sniper": {owner: sniper_kills[owner] / per_round[owner] for owner in cohort},
        "opener": {owner: opening_kills[owner] / per_round[owner] for owner in cohort},
        "survival": {owner: deaths[owner] / per_round[owner] for owner in cohort},
        "utility_tempo": {owner: early_casts[owner] / per_round[owner] for owner in cohort},
    }
    axes = {
        "fragger": _normalized_scores(raw["fragger"]),
        "sniper": _normalized_scores(raw["sniper"]),
        "opener": _normalized_scores(raw["opener"]),
        "survival": _normalized_scores(raw["survival"], inverse=True),
        "utility_tempo": _normalized_scores(raw["utility_tempo"]),
        "clutch_trade": {owner: 0 for owner in cohort},
    }
    return {axis: axes[axis].get(player, 0) for axis in (
        "fragger", "sniper", "opener", "survival", "utility_tempo", "clutch_trade"
    )}


def _build_cinema_reels(
    player: str,
    signature_weapon: str,
    player_kills_by_round: dict[tuple[str, tuple[str, str, str, int]], list[dict[str, Any]]],
    casts_by_round: dict[tuple[str, tuple[str, str, str, int]], list[dict[str, Any]]],
    player_rounds: dict[str, set[tuple[str, str, str, int]]],
    player_matches: dict[str, set[str]],
) -> list[dict[str, Any]]:
    reels: list[dict[str, Any]] = []
    for owner, round_key in player_kills_by_round:
        if owner != player:
            continue
        kills = player_kills_by_round[(owner, round_key)]
        ordered_kills = sorted(
            kills,
            key=lambda row: (row.get("clock_seconds") is None, float(row.get("clock_seconds") or 0)),
        )
        sniper_count = sum(
            bool(row.get("is_sniper")) or str(row.get("weapon_name") or "").casefold() in SNIPER_WEAPONS
            for row in kills
        )
        opening = any(bool(row.get("is_opening_duel")) for row in kills)
        first_kill_clock = next(
            (float(row["clock_seconds"]) for row in ordered_kills if row.get("clock_seconds") is not None),
            None,
        )
        round_casts = casts_by_round.get((player, round_key), [])
        casts_before_kill = sum(
            1 for row in round_casts
            if not row.get("gap_exceeded")
            and row.get("clock_seconds") is not None
            and first_kill_clock is not None
            and float(row["clock_seconds"]) <= first_kill_clock
        )
        impact_tag = _classify_reel(len(kills), sniper_count, opening, casts_before_kill)
        if not impact_tag:
            continue
        weapon_counts = Counter(
            str(row.get("weapon_name") or "").strip()
            for row in kills
            if str(row.get("weapon_name") or "").strip()
        )
        observed_weapon = weapon_counts.most_common(1)[0][0] if weapon_counts else None
        if observed_weapon and observed_weapon.casefold() not in {"unclassified", "unknown", "none", "n/a"}:
            weapon_name = observed_weapon
            weapon_source = "round_kill"
        elif impact_tag == "OP MULTI-KILL":
            weapon_name = "Operator"
            weapon_source = "operator_fallback"
        elif signature_weapon and signature_weapon.casefold() not in {"unclassified", "unknown", "none", "n/a"}:
            weapon_name = signature_weapon
            weapon_source = "signature_fallback"
        else:
            weapon_name = None
            weapon_source = "unavailable"
        clock_seconds = next(
            (row.get("clock_seconds") for row in reversed(ordered_kills) if row.get("clock_seconds") is not None),
            None,
        )
        series_id, game_id, map_value, round_number = round_key
        if impact_tag == "UTIL EXECUTE":
            note = f"{casts_before_kill} logged ability cast(s) preceded {len(kills)} kill(s) in this round."
        elif impact_tag == "ENTRY FIRST BLOOD":
            weapon_phrase = (
                f"with {weapon_name}"
                if weapon_source == "round_kill" and weapon_name
                else "with a sniper-classified weapon; exact model unreported"
                if weapon_source == "operator_fallback"
                else f"with the signature profile {weapon_name}; exact round weapon unreported"
                if weapon_source == "signature_fallback" and weapon_name
                else "with an unreported weapon"
            )
            note = f"Recorded first blood {weapon_phrase} in round {round_number}."
        elif impact_tag == "OP MULTI-KILL":
            note = f"Logged {sniper_count} sniper kills among {len(kills)} round kills."
        else:
            note = f"Recorded {len(kills)} kills in round {round_number} on {map_value}."
        tactical_subtitle = _tactical_reel_subtitle(impact_tag, len(kills), weapon_name, weapon_source)
        reels.append({
            "series_id": series_id,
            "game_id": game_id,
            "map_name": map_value,
            "round_number": round_number,
            "impact_tag": impact_tag,
            "kill_count": len(kills),
            "weapon_name": weapon_name,
            "weapon_source": weapon_source,
            "tactical_subtitle": tactical_subtitle,
            "clock_str": _format_clock(clock_seconds),
            "clock_source": "round_kill_event" if clock_seconds is not None else None,
            "highlight_note": note,
            "sample": {
                "rounds": len(player_rounds.get(player, set())),
                "matches": len(player_matches.get(player, set())),
                "small_sample_warning": len(player_rounds.get(player, set())) < SPARSE_AGENT_ROUNDS,
            },
            "clutch_verified": False,
        })
    reels.sort(
        key=lambda item: (
            -int(item["kill_count"]),
            item["clock_str"] or "99:99",
            str(item["series_id"]),
            int(item["round_number"]),
        )
    )
    return reels[:6]
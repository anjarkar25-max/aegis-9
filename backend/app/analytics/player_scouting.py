from __future__ import annotations

from collections import Counter, defaultdict
from math import floor
from typing import Any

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
                   weapon_name, is_sniper, is_opening_duel, clock_seconds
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
            player, agents, cast_slot_stats, agent_casts, agent_rounds, agent_matches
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
) -> list[dict[str, Any]]:
    result: list[dict[str, Any]] = []
    for agent in agents:
        agent_key = agent.casefold()
        item: dict[str, Any] = {"agent": agent}
        signature: tuple[str, str, int] | None = None
        signature_count = -1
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
            for bucket in ("early", "mid", "late"):
                item.setdefault(key, {})[f"{bucket}_pct"] = round(
                    stats["timed"].get(bucket, 0) / max(1, timed_count) * 100, 1
                )
            item[key].update({
                "total_casts": stats["total"],
                "timed_casts": timed_count,
                "untimed_casts": stats["untimed"],
                "gap_exceeded_casts": stats["gap"],
                "sample_count": timed_count,
                "small_sample_warning": timed_count < SPARSE_AGENT_ROUNDS,
            })
            if stats["abilities"] and timed_count:
                ability_name, count = stats["abilities"].most_common(1)[0]
                leading_bucket = max(
                    ("early", "mid", "late"),
                    key=lambda bucket: (stats["timed"].get(bucket, 0), bucket),
                )
                share = stats["timed"].get(leading_bucket, 0) / max(1, timed_count)
                if count > signature_count:
                    signature = (ability_name, leading_bucket, round(share * 100))
                    signature_count = count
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
        if signature and total_timed:
            ability_name, leading_bucket, share_pct = signature
            timing_phrase = {"early": "before 00:20", "mid": "from 00:20 to 00:54", "late": "at 00:55 or later"}[leading_bucket]
            item["counter_callout"] = (
                f"Their {ability_name} is most often logged {timing_phrase} ({share_pct}% of timed casts); "
                "hold the punish until the cast is committed."
            )
        else:
            item["counter_callout"] = "No timed Q/E/X cast pattern is available; confirm the cast before committing a counter."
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
    main_agent = agents[0] if agents else str(player_record.get("primary_agent") or "")
    agent_metadata = next(
        (
            value for value in (assets.get("agents") or {}).values()
            if str(value.get("name") or "").casefold() == main_agent.casefold()
        ),
        {},
    )
    top_map = all_player_maps.get(player, Counter()).most_common(1)
    return {
        "tags": tags,
        "comfort_map": top_map[0][0] if top_map else None,
        "deadliest_zone": None,
        "deadliest_zone_status": "Unavailable: stored kills have no named-zone attribution.",
        "duel_win_rate": round(opening_wins[player] / opening_duels, 3) if opening_duels else None,
        "role": agent_metadata.get("role") or None,
        "is_op_threat": all_player_operator_kills[player] > 0,
        "deadliest_zone_sample_count": 0,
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
        weapon_name = weapon_counts.most_common(1)[0][0] if weapon_counts else None
        clock_seconds = next(
            (row.get("clock_seconds") for row in reversed(ordered_kills) if row.get("clock_seconds") is not None),
            None,
        )
        series_id, game_id, map_value, round_number = round_key
        if impact_tag == "UTIL EXECUTE":
            note = f"{casts_before_kill} logged ability cast(s) preceded {len(kills)} kill(s) in this round."
        elif impact_tag == "ENTRY FIRST BLOOD":
            note = f"Recorded first blood with {weapon_name or 'an unreported weapon'} in round {round_number}."
        elif impact_tag == "OP MULTI-KILL":
            note = f"Logged {sniper_count} sniper kills among {len(kills)} round kills."
        else:
            note = f"Recorded {len(kills)} kills in round {round_number} on {map_value}."
        reels.append({
            "series_id": series_id,
            "game_id": game_id,
            "map_name": map_value,
            "round_number": round_number,
            "impact_tag": impact_tag,
            "kill_count": len(kills),
            "weapon_name": weapon_name,
            "clock_str": _format_clock(clock_seconds),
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
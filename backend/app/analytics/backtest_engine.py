from __future__ import annotations

import math
import re
import unicodedata
from collections import Counter, defaultdict
from datetime import datetime, timezone
from typing import Any

from backend.app.core.callouts import load_callout_atlas, resolve_callout
from backend.app.core.store import Store


_UNKNOWN_WEAPONS = {"", "unknown", "unclassified", "none", "n/a"}


def _normalize_team_name(name: str | None) -> str:
    value = unicodedata.normalize("NFKD", str(name or "")).encode("ascii", "ignore").decode("ascii")
    value = re.sub(r"\s*\(\d+\)\s*$", "", value).strip().lower()
    return re.sub(r"\s+", " ", value)


def _parse_scheduled_start(value: Any) -> datetime | None:
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(str(value).strip().replace("Z", "+00:00"))
    except (TypeError, ValueError):
        return None
    if parsed.tzinfo is None:
        return parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def _round_key(row: dict[str, Any]) -> tuple[str, str, str, int] | None:
    if row.get("round_number") is None:
        return None
    return (
        str(row.get("series_id") or ""),
        str(row.get("game_id") or ""),
        str(row.get("map_name") or "").casefold(),
        int(row["round_number"]),
    )


def _game_key(row: dict[str, Any]) -> tuple[str, str]:
    return str(row["series_id"]), str(row["game_id"])


def _valid_uv(u: Any, v: Any) -> tuple[float, float] | None:
    try:
        x, y = float(u), float(v)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(x) or not math.isfinite(y) or not (0.0 <= x <= 1.0 and 0.0 <= y <= 1.0):
        return None
    return x, y


def _zone_for(map_name: str, u: float, v: float) -> tuple[str, float, float]:
    atlas = load_callout_atlas()
    if atlas.get(map_name.casefold()):
        callout = resolve_callout(map_name, u, v)
        return str(callout["callout"]), u, v
    column = min(3, int(u * 4.0))
    row = min(3, int(v * 4.0))
    return f"Grid R{row + 1}C{column + 1}", (column + 0.5) / 4.0, (row + 0.5) / 4.0


def _event_side(event: dict[str, Any], round_row: dict[str, Any], team_field: str, team: str) -> str | None:
    raw_side = str(event.get("side") or "").strip().casefold()
    if raw_side in {"attack", "attacker", "attacking"}:
        return "attack"
    if raw_side in {"defense", "defender", "defending"}:
        return "defense"
    event_team = _normalize_team_name(event.get(team_field) or team)
    if event_team and event_team == _normalize_team_name(round_row.get("attacking_team")):
        return "attack"
    if event_team and event_team == _normalize_team_name(round_row.get("defending_team")):
        return "defense"
    return None


def _macro_sector(zone: str | None) -> str | None:
    if not zone or zone.casefold().startswith("grid "):
        return None
    name = re.sub(r"[^a-z0-9]+", " ", zone.casefold()).strip()
    if re.search(r"\bmid(?:dle)?\b", name):
        return "Mid"
    if re.search(r"\bspawn\b", name):
        return "Spawn/Other"
    for sector in ("a", "b", "c"):
        if re.search(rf"\b{sector}\b", name):
            return sector.upper()
    return "Spawn/Other"


def _available_backtests(store: Store) -> list[dict[str, Any]]:
    rows = store.fetch_all(
        """SELECT r.series_id, r.game_id, r.map_name, r.attacking_team, r.defending_team,
                  s.scheduled_start
           FROM rounds r JOIN series s ON s.series_id = r.series_id
           WHERE r.game_id IS NOT NULL AND s.scheduled_start IS NOT NULL
           ORDER BY r.map_name, r.series_id, r.game_id, r.attacking_team, r.defending_team"""
    )
    pairs: dict[tuple[str, str], dict[str, Any]] = {}
    for row in rows:
        if _parse_scheduled_start(row.get("scheduled_start")) is None:
            continue
        map_name = str(row.get("map_name") or "").strip()
        if not map_name:
            continue
        game = (str(row["series_id"]), str(row["game_id"]))
        for raw_team in (row.get("attacking_team"), row.get("defending_team")):
            team_name = str(raw_team or "").strip()
            normalized = _normalize_team_name(team_name)
            if not normalized:
                continue
            key = normalized, map_name.casefold()
            entry = pairs.setdefault(key, {"team": team_name, "map_name": map_name, "games": set()})
            if team_name.casefold() < entry["team"].casefold():
                entry["team"] = team_name
            if map_name.casefold() < entry["map_name"].casefold():
                entry["map_name"] = map_name
            entry["games"].add(game)
    return [
        {"team": item["team"], "map_name": item["map_name"], "games_count": len(item["games"])}
        for _, item in sorted(pairs.items())
        if len(item["games"]) >= 2
    ]


def _team_games(store: Store, team: str, map_name: str) -> list[dict[str, Any]]:
    target = _normalize_team_name(team)
    rows = store.fetch_all(
        """SELECT DISTINCT r.series_id, r.game_id, r.map_name, r.attacking_team,
                  r.defending_team, s.teams, s.event, s.scheduled_start
           FROM rounds r JOIN series s ON s.series_id = r.series_id
           WHERE lower(r.map_name) = lower(?) AND r.game_id IS NOT NULL
           ORDER BY s.scheduled_start, r.series_id, r.game_id, r.attacking_team, r.defending_team""",
        (map_name,),
    )
    games: dict[tuple[str, str], dict[str, Any]] = {}
    for row in rows:
        teams = (row.get("attacking_team"), row.get("defending_team"))
        matching = [str(value) for value in teams if _normalize_team_name(value) == target]
        if not matching:
            continue
        key = _game_key(row)
        game = games.setdefault(key, {
            "series_id": key[0],
            "game_id": key[1],
            "map_name": str(row.get("map_name") or map_name),
            "team": matching[0],
            "teams": str(row.get("teams") or ""),
            "event": row.get("event"),
            "scheduled_start": row.get("scheduled_start"),
            "_scheduled": _parse_scheduled_start(row.get("scheduled_start")),
            "_opponents": set(),
        })
        for value in teams:
            if value and _normalize_team_name(value) != target:
                game["_opponents"].add(str(value))

    valid: list[dict[str, Any]] = []
    for game in games.values():
        if game["_scheduled"] is None:
            continue
        opponents = sorted(game["_opponents"], key=str.casefold)
        game["opponent"] = " / ".join(opponents) if opponents else None
        valid.append(game)
    return sorted(valid, key=lambda item: (item["_scheduled"], item["series_id"], item["game_id"]))


def _public_game(game: dict[str, Any]) -> dict[str, Any]:
    return {
        key: game.get(key)
        for key in ("series_id", "game_id", "opponent", "scheduled_start", "event")
    }


def _load_evidence(
    store: Store,
    games: list[dict[str, Any]],
    team: str,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]]]:
    if not games:
        return [], [], []
    series_ids = sorted({game["series_id"] for game in games})
    placeholders = ",".join("?" for _ in series_ids)
    map_name = str(games[0]["map_name"])
    game_map = {_game_key(game): game for game in games}
    target = _normalize_team_name(team)

    rounds = store.fetch_all(
        f"""SELECT * FROM rounds WHERE series_id IN ({placeholders}) AND lower(map_name) = lower(?)
            ORDER BY series_id, game_id, round_number""",
        (*series_ids, map_name),
    )
    rounds = [
        row for row in rounds
        if _game_key(row) in game_map
        and any(_normalize_team_name(row.get(value)) == target for value in ("attacking_team", "defending_team"))
    ]
    round_by_key = {key: row for row in rounds if (key := _round_key(row)) is not None}

    raw_kills = store.fetch_all(
        f"""SELECT * FROM kills WHERE series_id IN ({placeholders}) AND lower(map_name) = lower(?)
            ORDER BY series_id, game_id, round_number, clock_seconds, kill_id""",
        (*series_ids, map_name),
    )
    kills: list[dict[str, Any]] = []
    for row in raw_kills:
        key = _round_key(row)
        game = game_map.get(_game_key(row))
        if game is None or key not in round_by_key or _normalize_team_name(row.get("killer_team")) != target:
            continue
        position = _valid_uv(row.get("killer_u"), row.get("killer_v"))
        zone, u, v = _zone_for(map_name, *position) if position else (None, None, None)
        round_row = round_by_key[key]
        kills.append({
            **row,
            "zone": zone,
            "u": u,
            "v": v,
            "_game": game,
            "_round_key": key,
            "_side": _event_side(row, round_row, "killer_team", team),
        })

    raw_casts = store.fetch_all(
        f"""SELECT * FROM ability_casts WHERE series_id IN ({placeholders}) AND lower(map_name) = lower(?)
            ORDER BY series_id, game_id, round_number, clock_seconds, cast_id""",
        (*series_ids, map_name),
    )
    utility: list[dict[str, Any]] = []
    for row in raw_casts:
        key = _round_key(row)
        game = game_map.get(_game_key(row))
        try:
            clock = float(row["clock_seconds"]) if row.get("clock_seconds") is not None else None
        except (TypeError, ValueError):
            clock = None
        confidence = str(row.get("placement_confidence") or "").casefold()
        position = _valid_uv(row.get("u"), row.get("v"))
        if (
            game is None or key not in round_by_key
            or _normalize_team_name(row.get("team")) != target
            or bool(row.get("gap_exceeded"))
            or clock is None or not math.isfinite(clock) or not (0.0 <= clock <= 35.0)
            or confidence not in {"cast_origin", "confirmed_placement"}
            or position is None
        ):
            continue
        zone, u, v = _zone_for(map_name, *position)
        utility.append({
            **row,
            "clock_seconds": clock,
            "zone": zone,
            "u": u,
            "v": v,
            "_game": game,
            "_round_key": key,
            "_side": _event_side(row, round_by_key[key], "team", team),
        })
    return rounds, kills, utility


def _event_weight(event: dict[str, Any], held_out_start: datetime, half_life_days: float) -> float:
    start = event["_game"]["_scheduled"]
    age_days = max(0.0, (held_out_start - start).total_seconds() / 86400.0)
    return math.exp(-math.log(2.0) * age_days / half_life_days)


def _rank_zones(
    events: list[dict[str, Any]],
    held_out_start: datetime,
    half_life_days: float,
) -> tuple[list[str], list[str], list[dict[str, Any]]]:
    weighted: Counter[str] = Counter()
    unweighted: Counter[str] = Counter()
    locations: dict[str, list[tuple[float, float]]] = defaultdict(list)
    for event in events:
        zone = event.get("zone")
        if not zone:
            continue
        weight = _event_weight(event, held_out_start, half_life_days)
        weighted[str(zone)] += weight
        unweighted[str(zone)] += 1
        position = _valid_uv(event.get("u"), event.get("v"))
        if position:
            locations[str(zone)].append(position)
        elif str(zone).startswith("Grid "):
            match = re.fullmatch(r"Grid R([1-4])C([1-4])", str(zone))
            if match:
                row, column = int(match.group(1)) - 1, int(match.group(2)) - 1
                locations[str(zone)].append(((column + 0.5) / 4.0, (row + 0.5) / 4.0))
    recency_order = sorted(weighted, key=lambda zone: (-weighted[zone], zone.casefold()))
    naive_order = sorted(unweighted, key=lambda zone: (-unweighted[zone], zone.casefold()))
    total_weight = sum(weighted.values())
    total_count = sum(unweighted.values())
    hotspots = [
        {
            "zone": zone,
            "recency_weight": round(weighted[zone], 6),
            "recency_share_pct": round(weighted[zone] * 100.0 / total_weight, 2) if total_weight else None,
            "naive_share_pct": round(unweighted[zone] * 100.0 / total_count, 2) if total_count else None,
            "center": {
                "u": round(sum(point[0] for point in locations[zone]) / len(locations[zone]), 5),
                "v": round(sum(point[1] for point in locations[zone]) / len(locations[zone]), 5),
            } if locations[zone] else None,
        }
        for zone in recency_order[:3]
    ]
    return recency_order[:3], naive_order[:3], hotspots


def _habit_observations(
    training_games: list[dict[str, Any]],
    kill_events: list[dict[str, Any]],
    utility_events: list[dict[str, Any]],
    held_out_start: datetime | None = None,
    half_life_days: float = 45.0,
) -> dict[str, Any]:
    ordered = sorted(training_games, key=lambda game: (game["_scheduled"], game["series_id"], game["game_id"]))
    if len(ordered) < 2:
        return {"rising": [], "dropped": [], "split": {"older_games": len(ordered), "recent_games": 0}}
    middle = len(ordered) // 2
    older_keys = {_game_key(game) for game in ordered[:middle]}
    recent_keys = {_game_key(game) for game in ordered[middle:]}
    counts: dict[str, dict[str, Counter[str]]] = {
        "kill_zone": {"older": Counter(), "recent": Counter()},
        "utility_zone": {"older": Counter(), "recent": Counter()},
        "weapon": {"older": Counter(), "recent": Counter()},
    }
    totals: dict[str, Counter[str]] = {kind: Counter() for kind in counts}
    decay_weights: dict[str, dict[str, Counter[str]]] = {
        kind: {"older": Counter(), "recent": Counter()} for kind in counts
    }
    for event in kill_events:
        cohort = "older" if _game_key(event["_game"]) in older_keys else "recent"
        zone = event.get("zone")
        weapon = str(event.get("weapon_name") or "").strip()
        if zone:
            counts["kill_zone"][cohort][str(zone)] += 1
            totals["kill_zone"][cohort] += 1
            if held_out_start is not None:
                decay_weights["kill_zone"][cohort][str(zone)] += _event_weight(event, held_out_start, half_life_days)
        if weapon.casefold() not in _UNKNOWN_WEAPONS:
            counts["weapon"][cohort][weapon] += 1
            totals["weapon"][cohort] += 1
            if held_out_start is not None:
                decay_weights["weapon"][cohort][weapon] += _event_weight(event, held_out_start, half_life_days)
    for event in utility_events:
        cohort = "older" if _game_key(event["_game"]) in older_keys else "recent"
        zone = event.get("zone")
        if zone:
            counts["utility_zone"][cohort][str(zone)] += 1
            totals["utility_zone"][cohort] += 1
            if held_out_start is not None:
                decay_weights["utility_zone"][cohort][str(zone)] += _event_weight(event, held_out_start, half_life_days)

    rising: list[dict[str, Any]] = []
    dropped: list[dict[str, Any]] = []
    for kind in counts:
        habits = set(counts[kind]["older"]) | set(counts[kind]["recent"])
        for habit in habits:
            older_count = counts[kind]["older"][habit]
            recent_count = counts[kind]["recent"][habit]
            older_share = older_count / totals[kind]["older"] if totals[kind]["older"] else 0.0
            recent_share = recent_count / totals[kind]["recent"] if totals[kind]["recent"] else 0.0
            delta = (recent_share - older_share) * 100.0
            if abs(delta) < 1.5:
                continue
            item = {
                "kind": kind,
                "habit": habit,
                "older_count": older_count,
                "recent_count": recent_count,
                "older_share_pct": round(older_share * 100.0, 2),
                "recent_share_pct": round(recent_share * 100.0, 2),
                "delta_pct_points": round(delta, 2),
                "older_recency_weight": round(decay_weights[kind]["older"][habit], 6),
                "recent_recency_weight": round(decay_weights[kind]["recent"][habit], 6),
            }
            (rising if delta > 0 else dropped).append(item)
    sort_key = lambda item: (-abs(float(item["delta_pct_points"])), item["kind"], item["habit"].casefold())
    return {
        "rising": sorted(rising, key=sort_key)[:8],
        "dropped": sorted(dropped, key=sort_key)[:8],
        "split": {"older_games": len(older_keys), "recent_games": len(recent_keys)},
    }


def detect_habit_shifts(
    training_games: list[dict[str, Any]],
    kill_events: list[dict[str, Any]],
    utility_events: list[dict[str, Any]] | None = None,
    held_out_scheduled_start: datetime | str | None = None,
    half_life_days: float = 45.0,
) -> dict[str, Any]:
    """Compare event-share changes between the older and recent training-game halves."""
    held_out_start = (
        held_out_scheduled_start
        if isinstance(held_out_scheduled_start, datetime)
        else _parse_scheduled_start(held_out_scheduled_start)
    )
    return _habit_observations(training_games, kill_events, utility_events or [], held_out_start, half_life_days)


def _accuracy(hits: int, total: int) -> float | None:
    return round(hits * 100.0 / total, 2) if total else None


def _score_metrics(
    recency_hits: int,
    naive_hits: int,
    total: int,
    sample_rounds: int | None = None,
) -> dict[str, Any]:
    recency_accuracy = _accuracy(recency_hits, total)
    naive_accuracy = _accuracy(naive_hits, total)
    lift = None
    if recency_accuracy is not None and naive_accuracy is not None:
        lift = round((recency_accuracy - naive_accuracy) * 100.0 / naive_accuracy, 2) if naive_accuracy else (0.0 if recency_accuracy == 0 else None)
    sample_matches = 1 if total else 0
    round_count = total if sample_rounds is None else sample_rounds
    sample_warning = round_count < 10 or sample_matches < 2
    return {
        "recency_model": {
            "hits": recency_hits, "total": total, "accuracy_pct": recency_accuracy, "lift_pct": lift,
            "sample_rounds": round_count, "sample_matches": sample_matches, "small_sample_warning": sample_warning,
        },
        "naive_baseline": {
            "hits": naive_hits, "total": total, "accuracy_pct": naive_accuracy, "lift_pct": 0.0 if total else None,
            "sample_rounds": round_count, "sample_matches": sample_matches, "small_sample_warning": sample_warning,
        },
    }


def _empty_metrics() -> dict[str, Any]:
    return {
        "kill_zones": _score_metrics(0, 0, 0),
        "early_utility_zones": _score_metrics(0, 0, 0),
        "macro_sector": {**_score_metrics(0, 0, 0), "label": "Top-2 sectors", "top_k": 2},
        "combined": _score_metrics(0, 0, 0),
    }


def _rank_sectors(
    events: list[dict[str, Any]],
    held_out_start: datetime,
    half_life_days: float,
    top_k: int = 2,
) -> tuple[list[str], list[str]]:
    weighted: Counter[str] = Counter()
    unweighted: Counter[str] = Counter()
    for event in events:
        sector = _macro_sector(event.get("zone"))
        if sector is None:
            continue
        weighted[sector] += _event_weight(event, held_out_start, half_life_days)
        unweighted[sector] += 1
    recency_order = sorted(weighted, key=lambda sector: (-weighted[sector], sector.casefold()))
    naive_order = sorted(unweighted, key=lambda sector: (-unweighted[sector], sector.casefold()))
    return recency_order[:top_k], naive_order[:top_k]


def _side_rankings(
    events: list[dict[str, Any]],
    held_out_start: datetime,
    half_life_days: float,
    *,
    sectors: bool = False,
) -> tuple[dict[str, tuple[list[str], list[str]]], dict[str, str]]:
    rankings: dict[str, tuple[list[str], list[str]]] = {}
    sources: dict[str, str] = {}
    rank = _rank_sectors if sectors else _rank_zones
    for side in ("attack", "defense"):
        side_events = [event for event in events if event.get("_side") == side]
        source = side if side_events else "all_sides_fallback"
        selected_events = side_events or events
        if sectors:
            rankings[side] = rank(selected_events, held_out_start, half_life_days)
        else:
            recency, naive, _ = rank(selected_events, held_out_start, half_life_days)
            rankings[side] = recency, naive
        sources[side] = source
    all_recency, all_naive, _ = _rank_zones(events, held_out_start, half_life_days)
    rankings["all"] = (all_recency, all_naive)
    sources["all"] = "all_sides_fallback"
    return rankings, sources


def _evaluate_rounds(
    rounds: list[dict[str, Any]],
    held_kills: list[dict[str, Any]],
    held_utility: list[dict[str, Any]],
    predictions: dict[str, dict[str, tuple[list[str], list[str]]]],
    prediction_sources: dict[str, dict[str, str]],
    macro_predictions: dict[str, tuple[list[str], list[str]]],
    macro_sources: dict[str, str],
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    by_kill_round: dict[tuple[str, str, str, int], list[dict[str, Any]]] = defaultdict(list)
    by_utility_round: dict[tuple[str, str, str, int], list[dict[str, Any]]] = defaultdict(list)
    for event in held_kills:
        if event.get("zone"):
            by_kill_round[event["_round_key"]].append(event)
    for event in held_utility:
        by_utility_round[event["_round_key"]].append(event)
    round_map = {key: row for row in rounds if (key := _round_key(row)) is not None}
    verdicts: list[dict[str, Any]] = []
    totals = {"kill_zones": [0, 0], "early_utility_zones": [0, 0], "macro_sector": [0, 0]}

    for task, groups in (("kill_zones", by_kill_round), ("early_utility_zones", by_utility_round)):
        for key in sorted(groups):
            events = groups[key]
            round_row = round_map.get(key, {})
            if task == "kill_zones":
                eligible = sorted(
                    events,
                    key=lambda row: (
                        -(int(bool(row.get("is_sniper"))) + int(bool(row.get("is_opening_duel")))),
                        -int(bool(row.get("is_sniper"))),
                        -int(bool(row.get("is_opening_duel"))),
                        float(row.get("clock_seconds") if row.get("clock_seconds") is not None else math.inf),
                        str(row.get("killer") or "").casefold(),
                    ),
                )
                actual = eligible[0]
                actual_player = actual.get("killer")
                actual_weapon = actual.get("weapon_name")
                actual_ability = None
                confidence = None
            else:
                zone_counts = Counter(str(row["zone"]) for row in events)
                actual_zone = min(zone_counts, key=lambda zone: (-zone_counts[zone], zone.casefold()))
                eligible = sorted(
                    (row for row in events if str(row["zone"]) == actual_zone),
                    key=lambda row: (float(row["clock_seconds"]), str(row.get("cast_id") or "")),
                )
                actual = eligible[0]
                actual_player = actual.get("player")
                actual_weapon = None
                actual_ability = actual.get("ability_name")
                confidence = actual.get("placement_confidence")
            zone = str(actual["zone"])
            side = actual.get("_side")
            side_key = side if side in {"attack", "defense"} else "all"
            recency_zones, naive_zones = predictions[task][side_key]
            recency_hit, naive_hit = zone in recency_zones, zone in naive_zones
            totals[task][0] += int(recency_hit)
            totals[task][1] += int(naive_hit)
            verdict = {
                "task": task,
                "round_number": int(round_row.get("round_number") or key[3]),
                "side": side or "unknown",
                "predicted_zones": {"recency_model": recency_zones, "naive_baseline": naive_zones},
                "prediction_source": {
                    "recency_model": prediction_sources[task][side_key],
                    "naive_baseline": prediction_sources[task][side_key],
                },
                "actual_zone": zone,
                "actual_player": actual_player,
                "actual_weapon": actual_weapon,
                "actual_ability": actual_ability,
                "placement_confidence": confidence,
                "recency_hit": recency_hit,
                "naive_hit": naive_hit,
            }
            if task == "kill_zones":
                actual_sector = _macro_sector(zone)
                sector_key = side if side in {"attack", "defense"} else "all"
                sector_recency, sector_naive = macro_predictions[sector_key]
                if actual_sector is not None:
                    sector_recency_hit = actual_sector in sector_recency
                    sector_naive_hit = actual_sector in sector_naive
                    totals["macro_sector"][0] += int(sector_recency_hit)
                    totals["macro_sector"][1] += int(sector_naive_hit)
                    verdict.update({
                        "actual_macro_sector": actual_sector,
                        "predicted_macro_sectors": {
                            "recency_model": sector_recency,
                            "naive_baseline": sector_naive,
                        },
                        "macro_sector_hit": {
                            "recency_model": sector_recency_hit,
                            "naive_baseline": sector_naive_hit,
                        },
                        "macro_sector_prediction_source": macro_sources.get(sector_key, "all_sides_fallback"),
                    })
                else:
                    verdict.update({
                        "actual_macro_sector": None,
                        "predicted_macro_sectors": {"recency_model": sector_recency, "naive_baseline": sector_naive},
                        "macro_sector_hit": {"recency_model": None, "naive_baseline": None},
                        "macro_sector_prediction_source": macro_sources.get(sector_key, "all_sides_fallback"),
                    })
            verdicts.append(verdict)
    verdicts.sort(key=lambda item: (item["round_number"], item["task"]))
    kill_recency, kill_naive = totals["kill_zones"]
    util_recency, util_naive = totals["early_utility_zones"]
    kill_total = sum(1 for item in verdicts if item["task"] == "kill_zones")
    util_total = sum(1 for item in verdicts if item["task"] == "early_utility_zones")
    macro_total = sum(
        1 for item in verdicts
        if item["task"] == "kill_zones" and item.get("actual_macro_sector") is not None
    )
    combined_rounds = len({int(item["round_number"]) for item in verdicts})
    metrics = {
        "kill_zones": _score_metrics(kill_recency, kill_naive, kill_total),
        "early_utility_zones": _score_metrics(util_recency, util_naive, util_total),
        "macro_sector": {
            **_score_metrics(totals["macro_sector"][0], totals["macro_sector"][1], macro_total),
            "label": "Top-2 sectors",
            "top_k": 2,
        },
        "combined": _score_metrics(
            kill_recency + util_recency,
            kill_naive + util_naive,
            kill_total + util_total,
            sample_rounds=combined_rounds,
        ),
    }
    return verdicts, metrics


def run_held_out_backtest(
    store: Store,
    team: str,
    map_name: str,
    half_life_days: float = 45.0,
) -> dict[str, Any]:
    if not math.isfinite(float(half_life_days)) or float(half_life_days) <= 0.0:
        raise ValueError("half_life_days must be greater than zero")
    half_life_days = float(half_life_days)
    options = _available_backtests(store)
    games = _team_games(store, team, map_name)
    held_out = games[-1] if games else None
    # Equal timestamps are not chronologically prior even when IDs sort earlier.
    training_games = [game for game in games if held_out and game["_scheduled"] < held_out["_scheduled"]]

    base: dict[str, Any] = {
        "status": "insufficient_history" if held_out is None or not training_games else "ok",
        "team": team,
        "map_name": map_name,
        "half_life_days": half_life_days,
        "held_out_game": _public_game(held_out) if held_out else None,
        "training_games": [_public_game(game) for game in training_games],
        "held_out_match": None,
        "metrics": _empty_metrics(),
        "predicted_hotspots": {"kill_zones": [], "early_utility_zones": []},
        "naive_predicted_zones": {"kill_zones": [], "early_utility_zones": []},
        "habit_shifts": {"rising": [], "dropped": [], "split": {"older_games": 0, "recent_games": 0}},
        "round_verdicts": [],
        "available_backtests": options,
    }
    if held_out is None or not training_games:
        base["reason"] = "At least one strictly earlier dated game is required before a game can be held out."
        return base

    rounds, kills, utility = _load_evidence(store, [*training_games, held_out], team)
    held_key = _game_key(held_out)
    training_keys = {_game_key(game) for game in training_games}
    training_rounds = [row for row in rounds if _game_key(row) in training_keys]
    held_rounds = [row for row in rounds if _game_key(row) == held_key]
    train_kills = [row for row in kills if _game_key(row["_game"]) in training_keys]
    held_kills = [row for row in kills if _game_key(row["_game"]) == held_key]
    train_utility = [row for row in utility if _game_key(row["_game"]) in training_keys]
    held_utility = [row for row in utility if _game_key(row["_game"]) == held_key]
    held_out_start = held_out["_scheduled"]

    kill_recency, kill_naive, kill_hotspots = _rank_zones(train_kills, held_out_start, half_life_days)
    util_recency, util_naive, util_hotspots = _rank_zones(train_utility, held_out_start, half_life_days)
    kill_side_predictions, kill_prediction_sources = _side_rankings(
        train_kills, held_out_start, half_life_days
    )
    utility_side_predictions, utility_prediction_sources = _side_rankings(
        train_utility, held_out_start, half_life_days
    )
    macro_predictions: dict[str, tuple[list[str], list[str]]] = {}
    macro_sources: dict[str, str] = {}
    for side in ("attack", "defense"):
        side_kills = [row for row in train_kills if row.get("_side") == side]
        source = side if side_kills else "all_sides_fallback"
        macro_predictions[side] = _rank_sectors(side_kills or train_kills, held_out_start, half_life_days)
        macro_sources[side] = source
    macro_predictions["all"] = _rank_sectors(train_kills, held_out_start, half_life_days)
    macro_sources["all"] = "all_sides_fallback"
    verdicts, metrics = _evaluate_rounds(
        held_rounds,
        held_kills,
        held_utility,
        {
            "kill_zones": kill_side_predictions,
            "early_utility_zones": utility_side_predictions,
        },
        {
            "kill_zones": kill_prediction_sources,
            "early_utility_zones": utility_prediction_sources,
        },
        macro_predictions,
        macro_sources,
    )
    base.update({
        "metrics": metrics,
        "predicted_hotspots": {"kill_zones": kill_hotspots, "early_utility_zones": util_hotspots},
        "naive_predicted_zones": {"kill_zones": kill_naive, "early_utility_zones": util_naive},
        "habit_shifts": detect_habit_shifts(
            training_games, train_kills, train_utility, held_out_start, half_life_days
        ),
        "round_verdicts": verdicts,
        "held_out_match": {
            **_public_game(held_out),
            "training_games_count": len(training_games),
            "training_rounds_count": len({key for row in training_rounds if (key := _round_key(row)) is not None}),
            "held_out_rounds_count": len({key for row in held_rounds if (key := _round_key(row)) is not None}),
            "excluded_held_out_kills_without_valid_zone": sum(1 for row in kills if _game_key(row["_game"]) == held_key and not row.get("zone")),
            "included_early_utility_casts": len(held_utility),
        },
    })
    return base
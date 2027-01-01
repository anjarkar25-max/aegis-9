from __future__ import annotations

import math
from collections import defaultdict
from datetime import datetime
from typing import Any

from backend.app.analytics.backtest_engine import (
    _macro_sector,
    _normalize_team_name,
    _parse_scheduled_start,
    _round_key,
    _valid_uv,
    _zone_for,
)
from backend.app.core.store import Store


_CLOCK_WINDOWS = {"early", "mid", "late", "all"}
_SIDES = {"all", "attack", "defense"}
_SMALL_SAMPLE_ROUNDS = 5


def _clock_in_window(clock: Any, window: str) -> bool:
    if window == "all":
        return True
    try:
        seconds = float(clock)
    except (TypeError, ValueError):
        return False
    if not math.isfinite(seconds):
        return False
    if window == "early":
        return seconds <= 35.0
    if window == "mid":
        return 35.0 < seconds <= 70.0
    return seconds > 70.0


def _team_round_side(round_row: dict[str, Any], normalized_team: str) -> str | None:
    attacking = _normalize_team_name(round_row.get("attacking_team"))
    defending = _normalize_team_name(round_row.get("defending_team"))
    if attacking == normalized_team and defending != normalized_team:
        return "attack"
    if defending == normalized_team and attacking != normalized_team:
        return "defense"
    return None


def _truthy_database_flag(value: Any) -> bool:
    return str(value or "0").strip().casefold() in {"1", "true", "yes"}


def _zone_center(records: list[dict[str, Any]]) -> tuple[float, float]:
    return (
        round(sum(float(row["u"]) for row in records) / len(records), 5),
        round(sum(float(row["v"]) for row in records) / len(records), 5),
    )


def predict_unseen_teammates(
    store: Store,
    team: str,
    map_name: str,
    side: str = "all",
    spotted_u: float | None = None,
    spotted_v: float | None = None,
    spotted_zone: str | None = None,
    clock_window: str = "early",
    half_life_days: float = 45.0,
) -> dict[str, Any]:
    normalized_team = _normalize_team_name(team)
    if not normalized_team:
        raise ValueError("team must not be empty")
    if not str(map_name or "").strip():
        raise ValueError("map_name must not be empty")
    normalized_side = str(side or "all").strip().casefold()
    if normalized_side not in _SIDES:
        raise ValueError("side must be all, attack, or defense")
    normalized_window = str(clock_window or "early").strip().casefold()
    if normalized_window not in _CLOCK_WINDOWS:
        raise ValueError("clock_window must be early, mid, late, or all")
    try:
        half_life = float(half_life_days)
    except (TypeError, ValueError) as exc:
        raise ValueError("half_life_days must be a positive finite number") from exc
    if not math.isfinite(half_life) or half_life <= 0.0:
        raise ValueError("half_life_days must be a positive finite number")

    has_u = spotted_u is not None
    has_v = spotted_v is not None
    if has_u != has_v:
        raise ValueError("spotted_u and spotted_v must be provided together")
    spot_position = _valid_uv(spotted_u, spotted_v) if has_u else None
    if has_u and spot_position is None:
        raise ValueError("spotted coordinates must be finite values between 0 and 1")
    direct_zone = str(spotted_zone or "").strip() or None
    if not direct_zone and spot_position is None:
        has_spot = False
    else:
        has_spot = True

    round_rows = store.fetch_all(
        """SELECT r.series_id, r.game_id, r.map_name, r.round_number,
                  r.attacking_team, r.defending_team, s.scheduled_start
           FROM rounds r JOIN series s ON s.series_id = r.series_id
           WHERE lower(r.map_name) = lower(?)""",
        (map_name.strip(),),
    )
    round_by_key: dict[tuple[str, str, str, int], dict[str, Any]] = {}
    for row in round_rows:
        key = _round_key(row)
        if key is None or _team_round_side(row, normalized_team) is None:
            continue
        scheduled = _parse_scheduled_start(row.get("scheduled_start"))
        if scheduled is None:
            continue
        round_by_key[key] = {**row, "_scheduled": scheduled}

    latest_dates: list[datetime] = []
    latest_rows = store.fetch_all(
        """SELECT r.attacking_team, r.defending_team, s.scheduled_start
           FROM rounds r JOIN series s ON s.series_id = r.series_id
           WHERE s.scheduled_start IS NOT NULL"""
    )
    for row in latest_rows:
        if _team_round_side(row, normalized_team) is None:
            continue
        scheduled = _parse_scheduled_start(row.get("scheduled_start"))
        if scheduled is not None:
            latest_dates.append(scheduled)
    latest_match = max(latest_dates) if latest_dates else None

    casts = store.fetch_all(
        """SELECT series_id, game_id, map_name, round_number, team, side, player,
                  agent, gap_exceeded, clock_seconds, placement_confidence, u, v
           FROM ability_casts WHERE lower(map_name) = lower(?)""",
        (map_name.strip(),),
    )
    kills = store.fetch_all(
        """SELECT series_id, game_id, map_name, round_number, killer, victim,
                  killer_team, victim_team, clock_seconds, killer_u, killer_v,
                  victim_u, victim_v
           FROM kills WHERE lower(map_name) = lower(?)""",
        (map_name.strip(),),
    )

    presence: dict[tuple[str, str, str, int], list[dict[str, Any]]] = defaultdict(list)

    def add_presence(
        round_row: dict[str, Any],
        player: Any,
        agent: Any,
        u_value: Any,
        v_value: Any,
        clock: Any,
    ) -> None:
        key = _round_key(round_row)
        if key is None or key not in round_by_key or not _clock_in_window(clock, normalized_window):
            return
        position = _valid_uv(u_value, v_value)
        if position is None:
            return
        round_side = _team_round_side(round_by_key[key], normalized_team)
        if normalized_side != "all" and round_side != normalized_side:
            return
        zone, _, _ = _zone_for(map_name.strip(), *position)
        player_name = str(player or "").strip()
        if not player_name:
            return
        presence[key].append({
            "player": player_name,
            "player_key": player_name.casefold(),
            "agent": str(agent).strip() if agent else None,
            "zone": zone,
            "u": position[0],
            "v": position[1],
            "side": round_side,
        })

    for event in casts:
        key = _round_key(event)
        round_row = round_by_key.get(key) if key else None
        if round_row is None:
            continue
        if _normalize_team_name(event.get("team")) != normalized_team:
            continue
        if _truthy_database_flag(event.get("gap_exceeded")):
            continue
        confidence = str(event.get("placement_confidence") or "").casefold()
        if confidence not in {"cast_origin", "confirmed_placement"}:
            continue
        add_presence(
            round_row,
            event.get("player"),
            event.get("agent"),
            event.get("u"),
            event.get("v"),
            event.get("clock_seconds"),
        )

    for event in kills:
        key = _round_key(event)
        round_row = round_by_key.get(key) if key else None
        if round_row is None or not _clock_in_window(event.get("clock_seconds"), normalized_window):
            continue
        if _normalize_team_name(event.get("killer_team")) == normalized_team:
            add_presence(
                round_row,
                event.get("killer"),
                None,
                event.get("killer_u"),
                event.get("killer_v"),
                event.get("clock_seconds"),
            )
        if _normalize_team_name(event.get("victim_team")) == normalized_team:
            add_presence(
                round_row,
                event.get("victim"),
                None,
                event.get("victim_u"),
                event.get("victim_v"),
                event.get("clock_seconds"),
            )

    scoped_keys = sorted(presence)
    hot_zone_rounds: dict[str, set[tuple[str, str, str, int]]] = defaultdict(set)
    hot_zone_points: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for key in scoped_keys:
        seen_zones: set[str] = set()
        for record in presence[key]:
            hot_zone_points[record["zone"]].append(record)
            seen_zones.add(record["zone"])
        for zone in seen_zones:
            hot_zone_rounds[zone].add(key)

    available_hot_zones: list[dict[str, Any]] = []
    for zone in sorted(hot_zone_rounds, key=lambda value: (-len(hot_zone_rounds[value]), value.casefold()))[:6]:
        center_u, center_v = _zone_center(hot_zone_points[zone])
        available_hot_zones.append({
            "zone": zone,
            "u": center_u,
            "v": center_v,
            "round_count": len(hot_zone_rounds[zone]),
        })

    resolved_zone = direct_zone
    if not resolved_zone and spot_position is not None:
        resolved_zone = _zone_for(map_name.strip(), *spot_position)[0]
    matched_records: dict[tuple[str, str, str, int], list[dict[str, Any]]] = {}
    spotted_players: dict[tuple[str, str, str, int], set[str]] = {}
    if has_spot:
        for key in scoped_keys:
            rows = presence[key]
            if direct_zone:
                hits = [row for row in rows if row["zone"].casefold() == direct_zone.casefold()]
            else:
                assert spot_position is not None
                hits = [
                    row for row in rows
                    if math.hypot(row["u"] - spot_position[0], row["v"] - spot_position[1]) <= 0.11
                ]
            if hits:
                matched_records[key] = rows
                spotted_players[key] = {row["player_key"] for row in hits}

    matched_keys = sorted(matched_records)
    matched_count = len(matched_keys)
    round_weights: dict[tuple[str, str, str, int], float] = {}
    total_matched_weight = 0.0
    for key in matched_keys:
        scheduled = round_by_key[key]["_scheduled"]
        if latest_match is None:
            weight = 1.0
        else:
            age_days = max(0.0, (latest_match - scheduled).total_seconds() / 86400.0)
            weight = math.exp(-math.log(2.0) * age_days / half_life)
        round_weights[key] = weight
        total_matched_weight += weight

    # Distinct teammate/player and zone evidence is counted once per round.
    zone_rounds: dict[str, set[tuple[str, str, str, int]]] = defaultdict(set)
    zone_points: dict[str, list[dict[str, Any]]] = defaultdict(list)
    zone_players: dict[str, dict[str, dict[str, Any]]] = defaultdict(dict)
    for key in matched_keys:
        excluded = spotted_players[key]
        seen_player_zones: set[tuple[str, str]] = set()
        for record in matched_records[key]:
            if record["player_key"] in excluded:
                continue
            pair = (record["player_key"], record["zone"])
            if pair in seen_player_zones:
                continue
            seen_player_zones.add(pair)
            zone = record["zone"]
            zone_rounds[zone].add(key)
            zone_points[zone].append(record)
            entry = zone_players[zone].setdefault(record["player_key"], {
                "player": record["player"],
                "agent": record["agent"],
                "count": 0,
            })
            entry["count"] += 1
            if entry["agent"] is None and record["agent"]:
                entry["agent"] = record["agent"]

    ranked_zones: list[dict[str, Any]] = []
    for zone in zone_rounds:
        zone_keys = zone_rounds[zone]
        raw_probability = len(zone_keys) / matched_count if matched_count else 0.0
        weighted_rounds = sum(round_weights[key] for key in zone_keys)
        weighted_probability = weighted_rounds / total_matched_weight if total_matched_weight else 0.0
        center_u, center_v = _zone_center(zone_points[zone])
        proof_keys = sorted(
            zone_keys,
            key=lambda key: (-round_weights[key], round_by_key[key]["_scheduled"], key[0], key[3]),
        )[:6]
        top_players = sorted(
            zone_players[zone].values(),
            key=lambda item: (-int(item["count"]), str(item["player"]).casefold()),
        )[:3]
        ranked_zones.append({
            "zone": zone,
            "u": center_u,
            "v": center_v,
            "probability_pct": round(weighted_probability * 100.0, 2),
            "raw_probability_pct": round(raw_probability * 100.0, 2),
            "matched_rounds": len(zone_keys),
            "top_players": top_players,
            "evidence_rounds": [
                {
                    "series_id": key[0],
                    "map_name": str(round_by_key[key]["map_name"]),
                    "round_number": key[3],
                }
                for key in proof_keys
            ],
        })
    ranked_zones.sort(key=lambda item: (-float(item["probability_pct"]), -int(item["matched_rounds"]), item["zone"].casefold()))
    predicted_teammates = ranked_zones[:5]

    spotted_sector = _macro_sector(resolved_zone)
    lurk_alert = next(
        (
            zone for zone in ranked_zones
            if spotted_sector in {"A", "B", "C", "Mid"}
            and _macro_sector(str(zone["zone"])) in {"A", "B", "C", "Mid"}
            and _macro_sector(str(zone["zone"])) != spotted_sector
        ),
        None,
    )

    status = "no_matches" if matched_count == 0 else "sparse" if matched_count < _SMALL_SAMPLE_ROUNDS else "ok"
    return {
        "status": status,
        "team": team.strip(),
        "map_name": map_name.strip(),
        "side": normalized_side,
        "clock_window": normalized_window,
        "spotted": {
            "zone": resolved_zone,
            "u": spot_position[0] if spot_position else None,
            "v": spot_position[1] if spot_position else None,
            "matched_rounds": matched_count,
            "total_scoped_rounds": len(scoped_keys),
            "small_sample_warning": matched_count < _SMALL_SAMPLE_ROUNDS,
        },
        "predicted_teammates": predicted_teammates,
        "lurk_alert": lurk_alert,
        "available_hot_zones": available_hot_zones,
    }
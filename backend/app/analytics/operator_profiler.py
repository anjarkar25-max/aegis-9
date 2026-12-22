from __future__ import annotations

import math
from typing import Any

from backend.app.analytics.common import (
    canonical_tier,
    evidence_rounds,
    in_clock_bucket,
    spatial_clusters,
    statistical_rigor,
    team_rounds,
    validate_clock_bucket,
    validate_side,
)
from backend.app.core.callouts import resolve_callout, summarize_site_bias
from backend.app.core.store import Store, get_store


SNIPERS = ("operator", "marshal", "outlaw")
SNIPER_CLUSTER_EPS = 0.11
SNIPER_CLUSTER_MIN_SAMPLES = 2


def _extract_winner(row: dict[str, Any]) -> str:
    for key in ("winner_team", "winning_team", "winner"):
        value = row.get(key)
        if value:
            return str(value).casefold()
    return ""


def _enrich_danger_zones(
    zones: list[dict[str, Any]],
    sniper_kills: list[dict[str, Any]],
    sampled_rounds: list[dict[str, Any]],
    team: str,
) -> list[dict[str, Any]]:
    target = team.casefold()
    round_win_map: dict[tuple[str, str, int], bool] = {}
    for row in sampled_rounds:
        winner = _extract_winner(row)
        if winner and row.get("round_number") is not None:
            key = (str(row["series_id"]), str(row["map_name"]), int(row["round_number"]))
            round_win_map[key] = winner == target

    enriched: list[dict[str, Any]] = []
    for zone in zones:
        center_u = float(zone["center"]["u"])
        center_v = float(zone["center"]["v"])
        zone_round_keys = {
            (str(item["series_id"]), str(item["map_name"]), int(item["round_number"]))
            for item in zone.get("evidence_rounds", [])
        }
        dists = [
            math.hypot(float(row["killer_u"]) - center_u, float(row["killer_v"]) - center_v)
            for row in sniper_kills
            if row.get("killer_u") is not None
            and row.get("killer_v") is not None
            and (str(row["series_id"]), str(row["map_name"]), int(row["round_number"])) in zone_round_keys
        ]
        near_dists = [d for d in dists if d <= SNIPER_CLUSTER_EPS * 1.5]
        radius_uv = round(max(0.055, min(0.12, (max(near_dists) if near_dists else 0.055) + 0.02)), 4)

        outcomes = [round_win_map[key] for key in zone_round_keys if key in round_win_map]
        round_win_rate = round(sum(outcomes) / len(outcomes), 4) if outcomes else None
        location = resolve_callout(str(zone["map_name"]), center_u, center_v)

        enriched.append({
            **zone,
            "radius_uv": radius_uv,
            "round_win_rate": round_win_rate,
            "round_wins": sum(outcomes) if outcomes else None,
            "callout": location["callout"],
            "region": location["region"],
            "super_region": location["super_region"],
            "site": location["site"],
        })

    return sorted(
        enriched,
        key=lambda item: (-int(item.get("sample_count", 0)), -int(item.get("cluster_rounds", 0))),
    )


def get_operator_profile(
    team: str,
    player: str | None = None,
    map_name: str | None = None,
    side: str = "all",
    economy_tier: str = "all",
    clock_bucket: str = "all",
    store: Store | None = None,
) -> dict[str, Any]:
    side = validate_side(side)
    economy_tier = canonical_tier(economy_tier)
    clock_bucket = validate_clock_bucket(clock_bucket)
    store = store or get_store()
    eligible_rounds = team_rounds(store, team, map_name, side, economy_tier)
    clauses = ["(lower(k.killer_team) = lower(?) OR lower(k.victim_team) = lower(?))"]
    params: list[Any] = [team, team]
    if map_name:
        clauses.append("lower(k.map_name) = lower(?)")
        params.append(map_name)
    if player:
        clauses.append(
            "((lower(k.killer_team) = lower(?) AND lower(k.killer) = lower(?)) OR "
            "(lower(k.victim_team) = lower(?) AND lower(k.victim) = lower(?)))"
        )
        params.extend([team, player, team, player])
    rows = store.fetch_all(
        """SELECT k.*, r.attacking_team, r.defending_team,
                  r.attack_economy_tier, r.defense_economy_tier
           FROM kills k LEFT JOIN rounds r
             ON r.series_id = k.series_id AND r.game_id = k.game_id
            AND r.round_number = k.round_number
           WHERE """ + " AND ".join(clauses) + " ORDER BY k.occurred_at, k.kill_id",
        tuple(params),
    )

    filtered: list[dict[str, Any]] = []
    for row in rows:
        attacking = (row.get("attacking_team") or "").casefold()
        defending = (row.get("defending_team") or "").casefold()
        target = team.casefold()
        team_side = "attack" if target == attacking else "defense" if target == defending else None
        team_economy = (
            row.get("attack_economy_tier") if team_side == "attack"
            else row.get("defense_economy_tier") if team_side == "defense"
            else "unknown"
        )
        row["team_side"] = team_side
        row["team_economy_tier"] = team_economy
        if side != "all" and team_side != side:
            continue
        if economy_tier != "all" and team_economy != economy_tier:
            continue
        if not in_clock_bucket(row.get("clock_seconds"), clock_bucket):
            continue
        filtered.append(row)

    target = team.casefold()
    team_kills = [row for row in filtered if (row.get("killer_team") or "").casefold() == target]
    team_deaths = [row for row in filtered if (row.get("victim_team") or "").casefold() == target]
    sampled_rounds = eligible_rounds
    if player or clock_bucket != "all":
        observed_rounds = {
            (str(row["series_id"]), row.get("game_id"), row.get("round_number"))
            for row in filtered
        }
        sampled_rounds = [
            row for row in eligible_rounds
            if (str(row["series_id"]), row.get("game_id"), row.get("round_number")) in observed_rounds
        ]
    sampled_round_keys = {
        (str(row["series_id"]), row.get("game_id"), row.get("round_number"))
        for row in sampled_rounds
    }
    matches = {str(row[0]) for row in sampled_round_keys}
    sample_rounds = len(sampled_round_keys)
    sample_matches = len(matches)
    rigor = statistical_rigor(sample_rounds, sample_matches)

    weapon_splits = []
    for weapon in ("Operator", "Marshal", "Outlaw"):
        name = weapon.casefold()
        kills = [row for row in team_kills if (row.get("weapon_name") or "").casefold() == name]
        deaths = [row for row in team_deaths if (row.get("weapon_name") or "").casefold() == name]
        weapon_splits.append({
            "weapon": weapon,
            "kills": len(kills),
            "deaths": len(deaths),
            "kill_death_ratio": len(kills) / len(deaths) if deaths else None,
            "kill_rounds": len({(row["series_id"], row["map_name"], row["round_number"]) for row in kills}),
            "sample_rounds": sample_rounds,
            "sample_matches": sample_matches,
            "small_sample_warning": rigor["small_sample_warning"],
            "evidence_rounds": evidence_rounds(kills, limit=20),
        })

    opening_kills = [row for row in team_kills if row["is_opening_duel"]]
    opening_deaths = [row for row in team_deaths if row["is_opening_duel"]]
    opening_attempts = len(opening_kills) + len(opening_deaths)
    sniper_kills = [row for row in team_kills if row["is_sniper"]]
    sniper_deaths = [row for row in team_deaths if row["is_sniper"]]

    ordered_kills = sorted(
        (
            row for row in team_kills
            if all(row.get(key) is not None for key in ("killer_u", "killer_v", "victim_u", "victim_v"))
        ),
        key=lambda row: (0 if row.get("is_sniper") else 1),
    )[:250]

    sightlines = [
        {
            "killer_u": row["killer_u"],
            "killer_v": row["killer_v"],
            "victim_u": row["victim_u"],
            "victim_v": row["victim_v"],
            "weapon_name": row["weapon_name"],
            "is_sniper": bool(row.get("is_sniper")),
            "killer": row["killer"],
            "victim": row["victim"],
            "callout": resolve_callout(str(row["map_name"]), float(row["killer_u"]), float(row["killer_v"]))["callout"],
            "series_id": row["series_id"],
            "map_name": row["map_name"],
            "round_number": row["round_number"],
        }
        for row in ordered_kills
    ]

    raw_danger_zones = spatial_clusters(
        sniper_kills,
        "killer_u",
        "killer_v",
        "weapon_name",
        sample_rounds=sample_rounds,
        sample_matches=sample_matches,
        eps=SNIPER_CLUSTER_EPS,
        min_samples=SNIPER_CLUSTER_MIN_SAMPLES,
    )
    if not raw_danger_zones and len(sniper_kills) >= SNIPER_CLUSTER_MIN_SAMPLES:
        pooled_snipers = [{**row, "weapon_name": "Sniper (Mixed)"} for row in sniper_kills]
        raw_danger_zones = spatial_clusters(
            pooled_snipers,
            "killer_u",
            "killer_v",
            "weapon_name",
            sample_rounds=sample_rounds,
            sample_matches=sample_matches,
            eps=SNIPER_CLUSTER_EPS,
            min_samples=SNIPER_CLUSTER_MIN_SAMPLES,
        )

    danger_zones = _enrich_danger_zones(raw_danger_zones, sniper_kills, sampled_rounds, team)
    site_bias = summarize_site_bias(sniper_kills if sniper_kills else team_kills, "killer_u", "killer_v")

    return {
        "team": team,
        "filters": {
            "player": player,
            "map_name": map_name,
            "side": side,
            "economy_tier": economy_tier,
            "clock_bucket": clock_bucket,
        },
        **rigor,
        "sample_size": {"rounds": sample_rounds, "matches": sample_matches},
        "weapon_splits": weapon_splits,
        "opening_duels": {
            "opening_kills": len(opening_kills),
            "opening_deaths": len(opening_deaths),
            "duel_rounds": opening_attempts,
            "win_rate": len(opening_kills) / opening_attempts if opening_attempts else None,
            "sample_rounds": sample_rounds,
            "sample_matches": sample_matches,
            "small_sample_warning": rigor["small_sample_warning"],
            "evidence_rounds": evidence_rounds(opening_kills + opening_deaths),
        },
        "sniper_rates": {
            "sniper_kills": len(sniper_kills),
            "sniper_deaths": len(sniper_deaths),
            "kill_death_ratio": len(sniper_kills) / len(sniper_deaths) if sniper_deaths else None,
            "kill_rounds": len({(row["series_id"], row["map_name"], row["round_number"]) for row in sniper_kills}),
            "sample_rounds": sample_rounds,
            "sample_matches": sample_matches,
            "small_sample_warning": rigor["small_sample_warning"],
            "evidence_rounds": evidence_rounds(sniper_kills + sniper_deaths),
        },
        "danger_zones": danger_zones,
        "site_bias": site_bias,
        "sightline_vectors": sightlines,
        "evidence_rounds": evidence_rounds(filtered),
    }


profile_operator = get_operator_profile

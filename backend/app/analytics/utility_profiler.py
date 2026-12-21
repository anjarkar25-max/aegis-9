from __future__ import annotations

import json
from collections import defaultdict
from typing import Any

import numpy as np

from backend.app.analytics.common import (
    evidence_rounds,
    spatial_clusters,
    statistical_rigor,
    team_rounds,
    validate_side,
)
from backend.app.core.store import Store, get_store


def get_utility_profile(
    team: str,
    map_name: str | None = None,
    side: str = "all",
    agent: str | None = None,
    ability_name: str | None = None,
    store: Store | None = None,
) -> dict[str, Any]:
    side = validate_side(side)
    store = store or get_store()
    eligible_rounds = team_rounds(store, team, map_name, side)
    clauses = ["lower(team) = lower(?)"]
    params: list[Any] = [team]
    if map_name:
        clauses.append("lower(map_name) = lower(?)")
        params.append(map_name)
    if side != "all":
        clauses.append("lower(side) = lower(?)")
        params.append(side)
    if agent:
        clauses.append("lower(agent) = lower(?)")
        params.append(agent)
    if ability_name:
        clauses.append("lower(ability_name) = lower(?)")
        params.append(ability_name)
    casts = store.fetch_all(
        "SELECT * FROM ability_casts WHERE " + " AND ".join(clauses)
        + " ORDER BY occurred_at, cast_id",
        tuple(params),
    )
    rounds_count = len(eligible_rounds)
    matches_count = len({str(row["series_id"]) for row in eligible_rounds})
    rigor = statistical_rigor(rounds_count, matches_count)

    seconds = [float(row["clock_seconds"]) for row in casts if row.get("clock_seconds") is not None]
    cadence = {
        "early": [row for row in casts if row.get("clock_seconds") is not None and 0 <= row["clock_seconds"] < 30],
        "mid": [row for row in casts if row.get("clock_seconds") is not None and 30 <= row["clock_seconds"] < 70],
        "late": [row for row in casts if row.get("clock_seconds") is not None and row["clock_seconds"] >= 70],
    }
    cadence_stats = {
        name: {
            "casts": len(items),
            "cast_rounds": len({(row["series_id"], row["map_name"], row["round_number"]) for row in items}),
            "sample_rounds": rounds_count,
            "sample_matches": matches_count,
            "small_sample_warning": rigor["small_sample_warning"],
        }
        for name, items in cadence.items()
    }

    casts_by_round: dict[tuple[str, str, int], list[dict[str, Any]]] = defaultdict(list)
    for row in casts:
        if row.get("round_number") is not None and row.get("clock_seconds") is not None:
            key = (str(row["series_id"]), str(row["map_name"]), int(row["round_number"]))
            casts_by_round[key].append(row)
    intervals: list[tuple[float, dict[str, Any], dict[str, Any]]] = []
    for events in casts_by_round.values():
        events.sort(key=lambda row: (row["clock_seconds"], row["cast_id"]))
        for start, end in zip(events, events[1:]):
            intervals.append((float(end["clock_seconds"] - start["clock_seconds"]), start, end))
    gaps = [item[0] for item in intervals]
    gap_q3 = float(np.percentile(gaps, 75)) if gaps else 0.0
    gap_iqr = float(np.percentile(gaps, 75) - np.percentile(gaps, 25)) if gaps else 0.0
    gap_threshold = max(20.0, gap_q3 + 1.5 * gap_iqr)
    exploitable_gaps = [
        {
            "duration_seconds": duration,
            "from_clock_seconds": float(start["clock_seconds"]),
            "to_clock_seconds": float(end["clock_seconds"]),
            "series_id": start["series_id"],
            "map_name": start["map_name"],
            "round_number": start["round_number"],
        }
        for duration, start, end in intervals
        if duration > gap_threshold
    ]
    placement_counts = {
        confidence: sum(row["placement_confidence"] == confidence for row in casts)
        for confidence in ("confirmed_placement", "cast_origin", "aim_inferred")
    }
    placement_metrics = []
    for confidence, count in placement_counts.items():
        confidence_rows = [row for row in casts if row["placement_confidence"] == confidence]
        placement_metrics.append({
            "placement_confidence": confidence,
            "casts": count,
            "cast_rounds": len({(row["series_id"], row["map_name"], row["round_number"]) for row in confidence_rows}),
            "sample_rounds": rounds_count,
            "sample_matches": matches_count,
            "small_sample_warning": rigor["small_sample_warning"],
            "evidence_rounds": evidence_rounds(confidence_rows),
        })
    gap_exceeded_rows = [row for row in casts if row["gap_exceeded"]]
    gap_exceeded_rounds = len({
        (row["series_id"], row["map_name"], row["round_number"])
        for row in gap_exceeded_rows
    })
    gap_rounds = {
        (str(item["series_id"]), str(item["map_name"]), int(item["round_number"]))
        for item in exploitable_gaps
    }
    points = [
        {
            "u": row["u"],
            "v": row["v"],
            "placement_confidence": row["placement_confidence"],
            "agent": row["agent"],
            "ability_name": row["ability_name"],
            "player": row["player"],
            "series_id": row["series_id"],
            "map_name": row["map_name"],
            "round_number": row["round_number"],
            "clock_seconds": row["clock_seconds"],
        }
        for row in casts
        if row.get("u") is not None and row.get("v") is not None
    ][:1000]
    vectors = []
    for row in casts:
        aim = {key: row.get(f"aim_{key}") for key in ("x", "y", "z")}
        orientation = json.loads(row["orientation_json"]) if row.get("orientation_json") else None
        if any(value is not None for value in aim.values()) or orientation:
            vectors.append({
                "origin": {"u": row["u"], "v": row["v"]},
                "aim_vector": aim if any(value is not None for value in aim.values()) else None,
                "orientation": orientation,
                "placement_confidence": row["placement_confidence"],
                "series_id": row["series_id"],
                "map_name": row["map_name"],
                "round_number": row["round_number"],
            })

    return {
        "team": team,
        "filters": {
            "map_name": map_name,
            "side": side,
            "agent": agent,
            "ability_name": ability_name,
        },
        **rigor,
        "sample_size": {"rounds": rounds_count, "matches": matches_count},
        "cast_count": len(casts),
        "placement_confidence_counts": placement_counts,
        "placement_confidence_metrics": placement_metrics,
        "minimap_points": points,
        "cast_to_aim_vectors": vectors[:500],
        "spatial_clusters": spatial_clusters(
            points,
            "u",
            "v",
            "placement_confidence",
            sample_rounds=rounds_count,
            sample_matches=matches_count,
        ),
        "timing_consistency": {
            "median_round_clock_seconds": float(np.median(seconds)) if seconds else None,
            "iqr_spread_seconds": float(np.percentile(seconds, 75) - np.percentile(seconds, 25)) if seconds else None,
            "cadence": cadence_stats,
            "gap_exceeded_casts": sum(bool(row["gap_exceeded"]) for row in casts),
            "gap_exceeded_metric": {
                "casts": len(gap_exceeded_rows),
                "cast_rounds": gap_exceeded_rounds,
                "sample_rounds": rounds_count,
                "sample_matches": matches_count,
                "small_sample_warning": rigor["small_sample_warning"],
                "evidence_rounds": evidence_rounds(gap_exceeded_rows),
            },
            "exploitable_timing_gaps": exploitable_gaps[:100],
            "exploitable_timing_gap_metric": {
                "gaps": len(exploitable_gaps),
                "gap_rounds": len(gap_rounds),
                "sample_rounds": rounds_count,
                "sample_matches": matches_count,
                "small_sample_warning": rigor["small_sample_warning"],
                "evidence_rounds": evidence_rounds(exploitable_gaps),
            },
            "gap_threshold_seconds": gap_threshold if intervals else None,
            "sample_rounds": rounds_count,
            "sample_matches": matches_count,
            "small_sample_warning": rigor["small_sample_warning"],
        },
        "evidence_rounds": evidence_rounds(casts),
    }


profile_utility = get_utility_profile
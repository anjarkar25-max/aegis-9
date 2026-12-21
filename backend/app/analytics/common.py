from __future__ import annotations

from collections.abc import Iterable
from typing import Any

import numpy as np
from sklearn.cluster import DBSCAN

from backend.app.core.store import Store


def canonical_tier(value: str) -> str:
    normalized = value.casefold().replace("_buy", "")
    aliases = {"all": "all", "full": "full", "half": "half", "force": "force", "eco": "eco"}
    if normalized not in aliases:
        raise ValueError("economy_tier must be full, half, force, eco, or all")
    return aliases[normalized]


def validate_side(side: str) -> str:
    normalized = side.casefold()
    if normalized not in {"attack", "defense", "all"}:
        raise ValueError("side must be attack, defense, or all")
    return normalized


def validate_clock_bucket(bucket: str) -> str:
    normalized = bucket.casefold()
    if normalized not in {"early", "mid", "late", "all"}:
        raise ValueError("clock_bucket must be early, mid, late, or all")
    return normalized


def in_clock_bucket(value: float | None, bucket: str) -> bool:
    if bucket == "all":
        return True
    if value is None:
        return False
    if bucket == "early":
        return 0 <= value < 30
    if bucket == "mid":
        return 30 <= value < 70
    return value >= 70


def team_rounds(
    store: Store,
    team: str,
    map_name: str | None = None,
    side: str = "all",
    economy_tier: str = "all",
) -> list[dict[str, Any]]:
    clauses = ["(lower(attacking_team) = lower(?) OR lower(defending_team) = lower(?))"]
    params: list[Any] = [team, team]
    if map_name:
        clauses.append("lower(map_name) = lower(?)")
        params.append(map_name)
    if side != "all":
        clauses.append(
            "((lower(attacking_team) = lower(?) AND ? = 'attack') OR "
            "(lower(defending_team) = lower(?) AND ? = 'defense'))"
        )
        params.extend([team, side, team, side])
    if economy_tier != "all":
        clauses.append(
            "((lower(attacking_team) = lower(?) AND attack_economy_tier = ?) OR "
            "(lower(defending_team) = lower(?) AND defense_economy_tier = ?))"
        )
        params.extend([team, economy_tier, team, economy_tier])
    sql = "SELECT * FROM rounds WHERE " + " AND ".join(clauses) + " ORDER BY series_id, map_name, round_number"
    return store.fetch_all(sql, tuple(params))


def evidence_rounds(rows: Iterable[dict[str, Any]], limit: int = 50) -> list[dict[str, Any]]:
    unique = {
        (str(row["series_id"]), str(row["map_name"]), int(row["round_number"]))
        for row in rows
        if row.get("round_number") is not None
    }
    return [
        {"series_id": series_id, "map_name": map_name, "round_number": number}
        for series_id, map_name, number in sorted(unique)[:limit]
    ]


def statistical_rigor(sample_rounds: int, sample_matches: int) -> dict[str, Any]:
    if sample_rounds >= 20 and sample_matches >= 3:
        confidence = "high"
    elif sample_rounds >= 10 and sample_matches >= 2:
        confidence = "medium"
    else:
        confidence = "low_sample"
    return {
        "sample_rounds": sample_rounds,
        "sample_matches": sample_matches,
        "single_match_spike": sample_matches == 1,
        "confidence_label": confidence,
        "small_sample_warning": confidence == "low_sample",
    }


def spatial_clusters(
    rows: list[dict[str, Any]],
    x_key: str,
    y_key: str,
    group_key: str,
    sample_rounds: int | None = None,
    sample_matches: int | None = None,
    eps: float = 0.06,
    min_samples: int = 3,
) -> list[dict[str, Any]]:
    grouped: dict[tuple[str, str], list[dict[str, Any]]] = {}
    for row in rows:
        x, y = row.get(x_key), row.get(y_key)
        group = row.get(group_key)
        map_name = row.get("map_name")
        if x is None or y is None or group is None or map_name is None:
            continue
        grouped.setdefault((str(map_name), str(group)), []).append(row)

    clusters: list[dict[str, Any]] = []
    for (map_name, group), members in sorted(grouped.items()):
        points = np.asarray([[row[x_key], row[y_key]] for row in members], dtype=float)
        labels = DBSCAN(eps=eps, min_samples=min_samples).fit_predict(points)
        for label in sorted(set(labels) - {-1}):
            cluster_rows = [row for row, item_label in zip(members, labels) if item_label == label]
            cluster_rounds = {
                (str(row["series_id"]), str(row["map_name"]), int(row["round_number"]))
                for row in cluster_rows
                if row.get("round_number") is not None
            }
            cluster_matches = {series_id for series_id, _, _ in cluster_rounds}
            rounds_count = sample_rounds if sample_rounds is not None else len(cluster_rounds)
            matches_count = sample_matches if sample_matches is not None else len(cluster_matches)
            rigor = statistical_rigor(len(cluster_rounds), len(cluster_matches))
            clusters.append({
                "map_name": map_name,
                group_key: group,
                "center": {
                    "u": float(np.mean([row[x_key] for row in cluster_rows])),
                    "v": float(np.mean([row[y_key] for row in cluster_rows])),
                },
                "sample_count": len(cluster_rows),
                "cluster_rounds": len(cluster_rounds),
                "sample_rounds": rounds_count,
                "sample_matches": matches_count,
                "cluster_matches": len(cluster_matches),
                "single_match_spike": rigor["single_match_spike"],
                "confidence_label": rigor["confidence_label"],
                "small_sample_warning": rigor["small_sample_warning"],
                "evidence_rounds": evidence_rounds(cluster_rows, limit=20),
            })
    return clusters
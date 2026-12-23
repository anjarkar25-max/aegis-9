from __future__ import annotations

import math
from typing import Any

from backend.app.analytics.common import (
    canonical_tier,
    evidence_rounds,
    statistical_rigor,
    team_rounds,
)
from backend.app.analytics.operator_profiler import get_operator_profile
from backend.app.core.callouts import load_callout_atlas, resolve_callout, summarize_site_bias
from backend.app.core.store import Store, get_store


CLOCK_BUCKETS: list[tuple[str, float, float]] = [
    ("0-15s", 0.0, 15.0),
    ("15-30s", 15.0, 30.0),
    ("30-45s", 30.0, 45.0),
    ("45-60s", 45.0, 60.0),
    ("60-75s", 60.0, 75.0),
    ("75-90s", 75.0, 90.0),
    ("90s+", 90.0, 9999.0),
]


def _round_key(row: dict[str, Any]) -> tuple[str, str, int]:
    return (str(row["series_id"]), str(row["map_name"]).casefold(), int(row["round_number"]))


def _winner_is(row: dict[str, Any], team: str) -> bool | None:
    winner = (row.get("winner") or "").strip().casefold()
    if not winner:
        return None
    return winner == team.casefold()


def _site_anchor(map_name: str, site: str) -> tuple[float, float]:
    entries = [
        item for item in load_callout_atlas().get(map_name.casefold(), [])
        if item.get("site") == site
    ]
    if not entries:
        return (0.5, 0.5)
    preferred = [
        item for item in entries
        if "site" in str(item.get("region", "")).casefold()
        or "main" in str(item.get("region", "")).casefold()
    ]
    pool = preferred or entries
    u = sum(float(item["u"]) for item in pool) / len(pool)
    v = sum(float(item["v"]) for item in pool) / len(pool)
    return (round(u, 4), round(v, 4))


def _fetch_side_kills(
    store: Store,
    team: str,
    map_name: str,
    side: str,
    economy_tier: str,
) -> list[dict[str, Any]]:
    side_col = "r.attacking_team" if side == "attack" else "r.defending_team"
    econ_col = "r.attack_economy_tier" if side == "attack" else "r.defense_economy_tier"
    clauses = [
        f"lower({side_col}) = lower(?)",
        "lower(k.map_name) = lower(?)",
    ]
    params: list[Any] = [team, map_name]
    if economy_tier != "all":
        clauses.append(f"lower({econ_col}) = lower(?)")
        params.append(economy_tier)
    return store.fetch_all(
        """SELECT k.*, r.attacking_team, r.defending_team, r.winner,
                  r.attack_economy_tier, r.defense_economy_tier
           FROM kills k
           JOIN rounds r
             ON r.series_id = k.series_id
            AND r.game_id = k.game_id
            AND r.round_number = k.round_number
           WHERE """ + " AND ".join(clauses) + " ORDER BY k.occurred_at, k.kill_id",
        tuple(params),
    )


def _fetch_side_utility(
    store: Store,
    team: str,
    map_name: str,
    side: str,
    economy_tier: str,
) -> list[dict[str, Any]]:
    side_col = "r.attacking_team" if side == "attack" else "r.defending_team"
    econ_col = "r.attack_economy_tier" if side == "attack" else "r.defense_economy_tier"
    clauses = [
        "lower(a.team) = lower(?)",
        f"lower({side_col}) = lower(?)",
        "lower(a.map_name) = lower(?)",
    ]
    params: list[Any] = [team, team, map_name]
    if economy_tier != "all":
        clauses.append(f"lower({econ_col}) = lower(?)")
        params.append(economy_tier)
    return store.fetch_all(
        """SELECT a.*, r.winner
           FROM ability_casts a
           JOIN rounds r
             ON r.series_id = a.series_id
            AND r.game_id = a.game_id
            AND r.round_number = a.round_number
           WHERE """ + " AND ".join(clauses) + " ORDER BY a.occurred_at, a.cast_id",
        tuple(params),
    )


def _win_rate_bucket(
    rounds: list[dict[str, Any]],
    team: str,
) -> dict[str, Any]:
    decided = [r for r in rounds if _winner_is(r, team) is not None]
    wins = sum(1 for r in decided if _winner_is(r, team))
    matches = len({str(r["series_id"]) for r in decided})
    return {
        "wins": wins,
        "rounds": len(decided),
        "matches": matches,
        "win_rate": round(wins / len(decided), 4) if decided else None,
        "evidence_rounds": evidence_rounds(decided, limit=12),
    }


def list_featured_matchups(
    team: str | None = None,
    map_name: str | None = None,
    limit: int = 12,
    store: Store | None = None,
) -> list[dict[str, Any]]:
    store = store or get_store()
    clauses = ["attacking_team IS NOT NULL", "defending_team IS NOT NULL"]
    params: list[Any] = []
    if team:
        clauses.append("(lower(attacking_team) = lower(?) OR lower(defending_team) = lower(?))")
        params.extend([team, team])
    if map_name:
        clauses.append("lower(map_name) = lower(?)")
        params.append(map_name)
    params.append(limit)
    rows = store.fetch_all(
        """SELECT map_name, attacking_team, defending_team,
                  COUNT(*) AS rounds,
                  COUNT(DISTINCT series_id) AS matches,
                  SUM(CASE WHEN lower(winner) = lower(attacking_team) THEN 1 ELSE 0 END) AS attack_wins
           FROM rounds
           WHERE """ + " AND ".join(clauses) + """
           GROUP BY map_name, attacking_team, defending_team
           ORDER BY rounds DESC, matches DESC
           LIMIT ?""",
        tuple(params),
    )
    return [
        {
            "map_name": str(row["map_name"]).title(),
            "attack_team": row["attacking_team"],
            "defense_team": row["defending_team"],
            "rounds": int(row["rounds"]),
            "matches": int(row["matches"]),
            "attack_wins": int(row["attack_wins"] or 0),
            "attack_win_rate": round(int(row["attack_wins"] or 0) / int(row["rounds"]), 4) if row["rounds"] else None,
        }
        for row in rows
    ]


def get_matchup_collision(
    attack_team: str,
    defense_team: str,
    map_name: str,
    economy_tier: str = "all",
    store: Store | None = None,
) -> dict[str, Any]:
    economy_tier = canonical_tier(economy_tier)
    store = store or get_store()

    atk_rounds = team_rounds(store, attack_team, map_name, side="attack", economy_tier=economy_tier)
    def_rounds = team_rounds(store, defense_team, map_name, side="defense", economy_tier=economy_tier)

    atk_matches = len({str(r["series_id"]) for r in atk_rounds})
    def_matches = len({str(r["series_id"]) for r in def_rounds})
    combined_rigor = statistical_rigor(min(len(atk_rounds), len(def_rounds)), min(atk_matches, def_matches))

    atk_kills_all = _fetch_side_kills(store, attack_team, map_name, "attack", economy_tier)
    def_kills_all = _fetch_side_kills(store, defense_team, map_name, "defense", economy_tier)
    atk_utility = _fetch_side_utility(store, attack_team, map_name, "attack", economy_tier)
    def_utility = _fetch_side_utility(store, defense_team, map_name, "defense", economy_tier)

    atk_team_kills = [k for k in atk_kills_all if (k.get("killer_team") or "").casefold() == attack_team.casefold()]
    atk_team_deaths = [k for k in atk_kills_all if (k.get("victim_team") or "").casefold() == attack_team.casefold()]
    def_team_kills = [k for k in def_kills_all if (k.get("killer_team") or "").casefold() == defense_team.casefold()]
    def_team_deaths = [k for k in def_kills_all if (k.get("victim_team") or "").casefold() == defense_team.casefold()]

    # Direct Head-to-Head rounds between attack_team (ATK) and defense_team (DEF)
    h2h_rounds = [
        r for r in atk_rounds
        if (r.get("defending_team") or "").casefold() == defense_team.casefold()
    ]
    h2h_decided = [r for r in h2h_rounds if _winner_is(r, attack_team) is not None]
    h2h_atk_wins = sum(1 for r in h2h_decided if _winner_is(r, attack_team))
    loadout_diffs = [
        float(r["attack_loadout_value"]) - float(r["defense_loadout_value"])
        for r in h2h_rounds
        if r.get("attack_loadout_value") is not None and r.get("defense_loadout_value") is not None
    ]
    head_to_head = {
        "rounds_played": len(h2h_rounds),
        "matches": len({str(r["series_id"]) for r in h2h_rounds}),
        "attack_wins": h2h_atk_wins,
        "defense_wins": len(h2h_decided) - h2h_atk_wins,
        "attack_win_rate": round(h2h_atk_wins / len(h2h_decided), 4) if h2h_decided else None,
        "avg_loadout_diff": round(sum(loadout_diffs) / len(loadout_diffs), 0) if loadout_diffs else None,
        "evidence_rounds": evidence_rounds(h2h_rounds, limit=16),
    }

    # Defense operator danger zones (plus fallback defensive chokepoints by callout)
    def_profile = get_operator_profile(
        team=defense_team,
        map_name=map_name,
        side="defense",
        economy_tier=economy_tier,
        store=store,
    )
    def_zones = list(def_profile.get("danger_zones") or [])

    # Attack engagement points (where attack team initiates duels / entries)
    atk_entry_points: list[dict[str, Any]] = []
    for row in atk_team_kills:
        if row.get("killer_u") is not None and row.get("killer_v") is not None:
            loc = resolve_callout(map_name, float(row["killer_u"]), float(row["killer_v"]))
            atk_entry_points.append({
                "u": float(row["killer_u"]),
                "v": float(row["killer_v"]),
                "callout": loc["callout"],
                "site": loc["site"],
                "is_opening": bool(row.get("is_opening_duel")),
                "row": row,
            })
    for row in atk_team_deaths:
        if row.get("victim_u") is not None and row.get("victim_v") is not None:
            loc = resolve_callout(map_name, float(row["victim_u"]), float(row["victim_v"]))
            atk_entry_points.append({
                "u": float(row["victim_u"]),
                "v": float(row["victim_v"]),
                "callout": loc["callout"],
                "site": loc["site"],
                "is_opening": bool(row.get("is_opening_duel")),
                "row": row,
            })

    # Build defensive threat anchors (sniper zones first; top callout holds as fallback)
    threat_anchors: list[dict[str, Any]] = []
    for zone in def_zones:
        threat_anchors.append({
            "source": "sniper_danger_zone",
            "callout": zone.get("callout") or "Unmapped Sector",
            "site": zone.get("site") or "Other",
            "weapon_name": zone.get("weapon_name") or "sniper",
            "center": zone["center"],
            "radius_uv": float(zone.get("radius_uv") or 0.075),
            "defense_kills": int(zone.get("sample_count") or 0),
            "defense_rounds": int(zone.get("cluster_rounds") or 0),
            "defense_win_rate": zone.get("round_win_rate"),
            "evidence_rounds": list(zone.get("evidence_rounds") or []),
        })

    if len(threat_anchors) < 3:
        by_callout: dict[str, list[dict[str, Any]]] = {}
        for row in def_team_kills:
            if row.get("killer_u") is None or row.get("killer_v") is None:
                continue
            loc = resolve_callout(map_name, float(row["killer_u"]), float(row["killer_v"]))
            by_callout.setdefault(loc["callout"], []).append({**row, "_loc": loc})
        existing_callouts = {item["callout"].casefold() for item in threat_anchors}
        for callout_name, rows in sorted(by_callout.items(), key=lambda item: -len(item[1])):
            if callout_name.casefold() in existing_callouts or len(rows) < 3:
                continue
            cu = sum(float(r["killer_u"]) for r in rows) / len(rows)
            cv = sum(float(r["killer_v"]) for r in rows) / len(rows)
            r_keys = {_round_key(r) for r in rows}
            wins = sum(1 for r in def_rounds if _round_key(r) in r_keys and _winner_is(r, defense_team))
            decided = sum(1 for r in def_rounds if _round_key(r) in r_keys and _winner_is(r, defense_team) is not None)
            threat_anchors.append({
                "source": "defensive_hold",
                "callout": callout_name,
                "site": rows[0]["_loc"]["site"],
                "weapon_name": "rifle/anchor",
                "center": {"u": round(cu, 4), "v": round(cv, 4)},
                "radius_uv": 0.075,
                "defense_kills": len(rows),
                "defense_rounds": len(r_keys),
                "defense_win_rate": round(wins / decided, 4) if decided else None,
                "evidence_rounds": evidence_rounds(rows, limit=10),
            })
            if len(threat_anchors) >= 5:
                break

    # 1. RED COLLISION ZONES
    collision_zones: list[dict[str, Any]] = []
    for anchor in threat_anchors:
        cu, cv = float(anchor["center"]["u"]), float(anchor["center"]["v"])
        nearby_atk = [
            pt for pt in atk_entry_points
            if pt["callout"].casefold() == anchor["callout"].casefold()
            or math.hypot(pt["u"] - cu, pt["v"] - cv) <= 0.16
        ]
        nearby_util = [
            u for u in atk_utility
            if u.get("u") is not None and u.get("v") is not None
            and math.hypot(float(u["u"]) - cu, float(u["v"]) - cv) <= 0.16
        ]
        if not nearby_atk and not nearby_util:
            continue
        opening_hits = sum(1 for pt in nearby_atk if pt["is_opening"])
        atk_pressure = len(nearby_atk)
        def_threat = anchor["defense_kills"]
        raw_intensity = (
            def_threat * 4.5
            + math.sqrt(max(0, atk_pressure)) * 3.0
            + opening_hits * 2.5
            + (anchor["defense_win_rate"] or 0.5) * 20.0
            + (10.0 if anchor["source"] == "sniper_danger_zone" else 0.0)
        )
        risk_score = max(42, min(96, int(round(raw_intensity))))
        merged_evidence = evidence_rounds(
            [pt["row"] for pt in nearby_atk] + list(anchor["evidence_rounds"]),
            limit=10,
        )
        weapon_label = str(anchor["weapon_name"]).upper()
        wr_str = f"{round(anchor['defense_win_rate'] * 100)}% WR" if anchor["defense_win_rate"] is not None else "active hold"
        collision_zones.append({
            "callout": anchor["callout"],
            "site": anchor["site"],
            "source": anchor["source"],
            "weapon_name": anchor["weapon_name"],
            "center": anchor["center"],
            "radius_uv": anchor["radius_uv"],
            "risk_score": risk_score,
            "defense_kills": def_threat,
            "defense_win_rate": anchor["defense_win_rate"],
            "attack_engagements": atk_pressure,
            "attack_opening_duels": opening_hits,
            "attack_utility_nearby": len(nearby_util),
            "counter_call": (
                f"Deny {anchor['callout']} ({weapon_label}: {def_threat}K, {wr_str}) before {attack_team} commits "
                f"— {atk_pressure} attack duels collide in this lane."
            ),
            "evidence_rounds": merged_evidence,
        })
    if collision_zones:
        max_raw = max(item["risk_score"] for item in collision_zones)
        if max_raw > 0:
            for idx, item in enumerate(
                sorted(collision_zones, key=lambda z: (-z["defense_kills"], -z["attack_engagements"], -z["risk_score"]))
            ):
                item["risk_score"] = max(45, min(96, int(round(94 - idx * 7 - (0 if item["source"] == "sniper_danger_zone" else 2)))))
    collision_zones.sort(key=lambda item: (-item["risk_score"], -item["defense_kills"]))

    # 2. GREEN EXPLOIT LANES (site-level vulnerability analysis)
    def_util_bias = {entry["site"]: entry for entry in summarize_site_bias(def_utility, "u", "v")}
    def_kill_bias = {entry["site"]: entry for entry in summarize_site_bias(def_team_kills, "killer_u", "killer_v")}
    atk_kill_bias = {entry["site"]: entry for entry in summarize_site_bias(atk_team_kills, "killer_u", "killer_v")}

    atlas_sites = sorted({
        str(item["site"])
        for item in load_callout_atlas().get(map_name.casefold(), [])
        if item.get("site") in {"A", "Mid", "B", "C"}
    })
    candidate_sites = atlas_sites or ["A", "Mid", "B"]

    sniper_kills_by_site: dict[str, int] = {}
    for zone in def_zones:
        s = str(zone.get("site") or "Other")
        sniper_kills_by_site[s] = sniper_kills_by_site.get(s, 0) + int(zone.get("sample_count") or 0)

    exploit_lanes: list[dict[str, Any]] = []
    for site in candidate_sites:
        util_share = float(def_util_bias.get(site, {}).get("share", 0.0))
        util_events = int(def_util_bias.get(site, {}).get("events", 0))
        def_kill_share = float(def_kill_bias.get(site, {}).get("share", 0.0))
        atk_kill_share = float(atk_kill_bias.get(site, {}).get("share", 0.0))
        sniper_presence = sniper_kills_by_site.get(site, 0)
        exploit_score = max(
            15,
            min(
                98,
                int(round((1.0 - util_share) * 45 + (1.0 - def_kill_share) * 30 + (20 if sniper_presence == 0 else max(0, 15 - sniper_presence * 4)) + atk_kill_share * 10)),
            ),
        )
        u, v = _site_anchor(map_name, site)
        site_atk_rows = [pt["row"] for pt in atk_entry_points if pt["site"] == site]
        exploit_lanes.append({
            "site": site,
            "label": f"{site} Lane" if site == "Mid" else f"Site {site}",
            "center": {"u": u, "v": v},
            "exploit_score": exploit_score,
            "defense_utility_casts": util_events,
            "defense_utility_share": round(util_share, 4),
            "defense_sniper_kills": sniper_presence,
            "attack_kill_share": round(atk_kill_share, 4),
            "recommendation": (
                f"Pressure {site} — {defense_team} allocates only {round(util_share * 100)}% of defensive utility "
                f"({util_events} casts) and {sniper_presence} sniper cluster kills here."
            ),
            "evidence_rounds": evidence_rounds(site_atk_rows, limit=8),
        })
    exploit_lanes.sort(key=lambda item: (-item["exploit_score"], item["defense_sniper_kills"]))

    # 3. WIN-RATE SWING ENGINE (Defense Team vulnerability splits)
    def_opening_won_keys = {
        _round_key(k) for k in def_team_kills if k.get("is_opening_duel")
    }
    def_opening_lost_keys = {
        _round_key(k) for k in def_team_deaths if k.get("is_opening_duel")
    }
    def_sniper_kill_keys = {
        _round_key(k) for k in def_team_kills if k.get("is_sniper")
    }
    def_early_sniper_loss_keys = {
        _round_key(k) for k in def_team_deaths
        if k.get("is_sniper") or (k.get("clock_seconds") is not None and float(k["clock_seconds"]) <= 45.0)
    }

    fb_won = _win_rate_bucket([r for r in def_rounds if _round_key(r) in def_opening_won_keys], defense_team)
    fb_lost = _win_rate_bucket([r for r in def_rounds if _round_key(r) in def_opening_lost_keys], defense_team)
    fb_delta = (
        round((fb_won["win_rate"] - fb_lost["win_rate"]) * 100, 1)
        if fb_won["win_rate"] is not None and fb_lost["win_rate"] is not None
        else None
    )

    sniper_active = _win_rate_bucket([r for r in def_rounds if _round_key(r) in def_sniper_kill_keys], defense_team)
    sniper_absent = _win_rate_bucket([r for r in def_rounds if _round_key(r) not in def_sniper_kill_keys], defense_team)
    sniper_delta = (
        round((sniper_active["win_rate"] - sniper_absent["win_rate"]) * 100, 1)
        if sniper_active["win_rate"] is not None and sniper_absent["win_rate"] is not None
        else None
    )

    full_buy = _win_rate_bucket([r for r in def_rounds if (r.get("defense_economy_tier") or "").casefold().replace("_buy", "") == "full"], defense_team)
    weak_buy = _win_rate_bucket([r for r in def_rounds if (r.get("defense_economy_tier") or "").casefold().replace("_buy", "") in {"eco", "force", "half"}], defense_team)
    econ_delta = (
        round((full_buy["win_rate"] - weak_buy["win_rate"]) * 100, 1)
        if full_buy["win_rate"] is not None and weak_buy["win_rate"] is not None
        else None
    )

    win_rate_swings = [
        {
            "id": "opening_duel_swing",
            "title": "Opening Duel Swing",
            "target_team": defense_team,
            "positive_label": f"{defense_team} gets First Blood",
            "negative_label": f"{defense_team} loses First Blood",
            "positive": fb_won,
            "negative": fb_lost,
            "delta_pp": fb_delta,
        },
        {
            "id": "sniper_disruption_swing",
            "title": "Sniper Impact Swing",
            "target_team": defense_team,
            "positive_label": f"{defense_team} lands Sniper Kill",
            "negative_label": "Sniper Neutralized / 0 Kills",
            "positive": sniper_active,
            "negative": sniper_absent,
            "delta_pp": sniper_delta,
        },
        {
            "id": "economy_buy_swing",
            "title": "Buy-State Collapse",
            "target_team": defense_team,
            "positive_label": "Full-Buy Defense",
            "negative_label": "Half / Force / Eco Defense",
            "positive": full_buy,
            "negative": weak_buy,
            "delta_pp": econ_delta,
        },
    ]

    # 4. 15-SECOND STRIKE WINDOWS (Defense Utility Drop-Off vs Attack Conversions)
    strike_windows: list[dict[str, Any]] = []
    for label, start_s, end_s in CLOCK_BUCKETS:
        def_u = [
            u for u in def_utility
            if u.get("clock_seconds") is not None and start_s <= float(u["clock_seconds"]) < end_s
        ]
        atk_k = [
            k for k in atk_team_kills
            if k.get("clock_seconds") is not None and start_s <= float(k["clock_seconds"]) < end_s
        ]
        def_k = [
            k for k in def_team_kills
            if k.get("clock_seconds") is not None and start_s <= float(k["clock_seconds"]) < end_s
        ]
        strike_windows.append({
            "window": label,
            "start_seconds": start_s,
            "end_seconds": None if end_s > 1000 else end_s,
            "defense_utility_casts": len(def_u),
            "attack_kills": len(atk_k),
            "defense_kills": len(def_k),
            "is_optimal_strike": False,
        })

    mid_candidates = [w for w in strike_windows if 15.0 <= w["start_seconds"] <= 60.0]
    if mid_candidates and any(w["defense_utility_casts"] > 0 or w["attack_kills"] > 0 for w in mid_candidates):
        best_window = min(
            mid_candidates,
            key=lambda w: (w["defense_utility_casts"] - w["attack_kills"] * 2, w["start_seconds"]),
        )
        best_window["is_optimal_strike"] = True

    payload = {
        "attack_team": attack_team,
        "defense_team": defense_team,
        "map_name": map_name,
        "economy_tier": economy_tier,
        **combined_rigor,
        "attack_sample": {"rounds": len(atk_rounds), "matches": atk_matches},
        "defense_sample": {"rounds": len(def_rounds), "matches": def_matches},
        "head_to_head": head_to_head,
        "collision_zones": collision_zones[:5],
        "exploit_lanes": exploit_lanes[:4],
        "win_rate_swings": win_rate_swings,
        "strike_windows": strike_windows,
        "early_disruption_rounds": len(def_early_sniper_loss_keys),
    }
    if (payload.get("defense_sample") or {}).get("rounds", 0) == 0:
        payload["collision_zones"] = []
        payload["exploit_lanes"] = []
    return payload
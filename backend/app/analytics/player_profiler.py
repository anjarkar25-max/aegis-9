from __future__ import annotations

from collections import Counter, defaultdict
from typing import Any

from backend.app.core.store import Store, get_store


SNIPER_WEAPONS = {"operator", "marshal", "outlaw"}


def get_players_profile(
    team: str | None = None,
    map_name: str | None = None,
    limit: int = 40,
    store: Store | None = None,
) -> dict[str, Any]:
    store = store or get_store()

    kill_clauses: list[str] = []
    kill_params: list[Any] = []
    cast_clauses: list[str] = []
    cast_params: list[Any] = []

    if map_name and map_name.strip() and map_name.strip().lower() != "all":
        kill_clauses.append("lower(map_name) = lower(?)")
        kill_params.append(map_name.strip())
        cast_clauses.append("lower(map_name) = lower(?)")
        cast_params.append(map_name.strip())

    kill_where = f"WHERE {' AND '.join(kill_clauses)}" if kill_clauses else ""
    cast_where = f"WHERE {' AND '.join(cast_clauses)}" if cast_clauses else ""

    kill_rows = store.fetch_all(
        f"""SELECT series_id, map_name, round_number, killer, victim,
                   killer_team, victim_team, weapon_name, is_opening_duel
            FROM kills {kill_where}""",
        tuple(kill_params),
    )
    cast_rows = store.fetch_all(
        f"""SELECT series_id, map_name, round_number, player, team, agent
            FROM ability_casts {cast_where}""",
        tuple(cast_params),
    )

    stats: dict[str, dict[str, Any]] = {}

    def ensure(name: str) -> dict[str, Any]:
        key = name.casefold()
        if key not in stats:
            stats[key] = {
                "player": name,
                "teams": Counter(),
                "agents": Counter(),
                "weapons": Counter(),
                "maps": Counter(),
                "kills": 0,
                "deaths": 0,
                "sniper_kills": 0,
                "opening_kills": 0,
                "utility_casts": 0,
                "rounds": set(),
                "matches": set(),
                "round_kill_counts": Counter(),
                "round_sniper_counts": Counter(),
                "round_evidence": {},
            }
        return stats[key]

    for row in kill_rows:
        sid = str(row["series_id"])
        mname = str(row["map_name"])
        rnum = int(row["round_number"])
        rkey = (sid, mname, rnum)
        weapon = str(row.get("weapon_name") or "").strip()
        is_sniper = weapon.casefold() in SNIPER_WEAPONS

        killer = str(row.get("killer") or "").strip()
        if killer:
            k_entry = ensure(killer)
            k_entry["kills"] += 1
            if row.get("killer_team"):
                k_entry["teams"][str(row["killer_team"])] += 1
            if weapon:
                k_entry["weapons"][weapon] += 1
            k_entry["maps"][mname] += 1
            if is_sniper:
                k_entry["sniper_kills"] += 1
                k_entry["round_sniper_counts"][rkey] += 1
            if row.get("is_opening_duel"):
                k_entry["opening_kills"] += 1
            k_entry["rounds"].add(rkey)
            k_entry["matches"].add(sid)
            k_entry["round_kill_counts"][rkey] += 1
            k_entry["round_evidence"][rkey] = {
                "series_id": sid,
                "map_name": mname,
                "round_number": rnum,
            }

        victim = str(row.get("victim") or "").strip()
        if victim:
            v_entry = ensure(victim)
            v_entry["deaths"] += 1
            if row.get("victim_team"):
                v_entry["teams"][str(row["victim_team"])] += 1
            v_entry["rounds"].add(rkey)
            v_entry["matches"].add(sid)

    for row in cast_rows:
        player = str(row.get("player") or "").strip()
        if not player:
            continue
        p_entry = ensure(player)
        p_entry["utility_casts"] += 1
        if row.get("team"):
            p_entry["teams"][str(row["team"])] += 1
        if row.get("agent"):
            p_entry["agents"][str(row["agent"])] += 1
        rkey = (str(row["series_id"]), str(row["map_name"]), int(row["round_number"]))
        p_entry["rounds"].add(rkey)
        p_entry["matches"].add(str(row["series_id"]))

    records: list[dict[str, Any]] = []
    team_filter = team.strip().casefold() if team and team.strip() and team.strip().lower() != "all" else None

    for entry in stats.values():
        primary_team = entry["teams"].most_common(1)[0][0] if entry["teams"] else "Unknown"
        if team_filter and primary_team.casefold() != team_filter:
            continue
        rounds_n = max(1, len(entry["rounds"]))
        kills = int(entry["kills"])
        deaths = int(entry["deaths"])
        kd = round(kills / max(1, deaths), 2)
        kpr = kills / rounds_n
        dpr = deaths / rounds_n
        opr = entry["opening_kills"] / rounds_n
        upr = entry["utility_casts"] / rounds_n

        # Highlight rounds: prioritize multi-kill + sniper rounds
        scored_rounds = sorted(
            entry["round_kill_counts"].items(),
            key=lambda item: (item[1], entry["round_sniper_counts"][item[0]], item[0][2]),
            reverse=True,
        )
        highlights = [entry["round_evidence"][rkey] for rkey, _cnt in scored_rounds[:6] if rkey in entry["round_evidence"]]

        records.append({
            "player": entry["player"],
            "team": primary_team,
            "primary_agent": entry["agents"].most_common(1)[0][0] if entry["agents"] else None,
            "agents_played": [a for a, _ in entry["agents"].most_common(4)],
            "signature_weapon": entry["weapons"].most_common(1)[0][0] if entry["weapons"] else None,
            "kills": kills,
            "deaths": deaths,
            "kd": kd,
            "sniper_kills": int(entry["sniper_kills"]),
            "opening_kills": int(entry["opening_kills"]),
            "utility_casts": int(entry["utility_casts"]),
            "rounds_active": len(entry["rounds"]),
            "matches_played": len(entry["matches"]),
            "top_maps": [
                {"map_name": m, "kills": c}
                for m, c in entry["maps"].most_common(3)
            ],
            "highlight_rounds": highlights,
            "_kpr": kpr,
            "_dpr": dpr,
            "_opr": opr,
            "_upr": upr,
        })

    # Normalize 5-axis radar ratings cleanly across the returned cohort
    max_kpr = max((r["_kpr"] for r in records), default=1.0) or 1.0
    max_sniper = max((r["sniper_kills"] for r in records), default=1) or 1
    max_opr = max((r["_opr"] for r in records), default=0.25) or 0.25
    max_upr = max((r["_upr"] for r in records), default=1.0) or 1.0

    for r in records:
        fragging = min(100, max(18, round((r["_kpr"] / max_kpr) * 100)))
        sniper = min(100, max(10, round((r["sniper_kills"] / max_sniper) * 100))) if r["sniper_kills"] > 0 else 10
        opening = min(100, max(15, round((r["_opr"] / max_opr) * 100)))
        utility = min(100, max(15, round((r["_upr"] / max_upr) * 100)))
        survival = min(100, max(18, round(max(0.0, 1.15 - r["_dpr"]) * 88)))
        r["radar"] = {
            "fragging": fragging,
            "sniper": sniper,
            "opening": opening,
            "utility": utility,
            "survival": survival,
        }
        del r["_kpr"]
        del r["_dpr"]
        del r["_opr"]
        del r["_upr"]

    records.sort(key=lambda r: (r["kills"], r["sniper_kills"], r["kd"]), reverse=True)
    return {
        "team_filter": team or "all",
        "map_filter": map_name or "all",
        "count": len(records[:limit]),
        "players": records[:limit],
    }
from __future__ import annotations

from collections import Counter, defaultdict
from typing import Any

from backend.app.core.riot_assets import load_riot_assets, slugify_asset
from backend.app.core.store import Store, get_store


SNIPER_WEAPONS = {"operator", "marshal", "outlaw"}


def _canonical_map(name: str | None) -> str:
    cleaned = (name or "").strip()
    return cleaned[:1].upper() + cleaned[1:].lower() if cleaned else "Unknown"


def _ability_agent_lookup() -> dict[str, str]:
    bundle = load_riot_assets()
    mapping: dict[str, str] = {}
    for slug, entry in (bundle.get("abilities") or {}).items():
        if ":" not in slug and entry.get("agent"):
            mapping[slug] = str(entry["agent"])
    return mapping


def get_veto_matrix(
    team_a: str,
    team_b: str,
    store: Store | None = None,
) -> dict[str, Any]:
    store = store or get_store()
    a_low = team_a.strip().casefold()
    b_low = team_b.strip().casefold()

    round_rows = store.fetch_all(
        """SELECT series_id, game_id, map_name, round_number,
                  attacking_team, defending_team, winner
           FROM rounds"""
    )
    kill_rows = store.fetch_all(
        """SELECT map_name, killer_team, weapon_name
           FROM kills
           WHERE lower(coalesce(weapon_name, '')) IN ('operator', 'marshal', 'outlaw')"""
    )

    all_maps: set[str] = set()
    team_stats: dict[str, dict[str, dict[str, Any]]] = defaultdict(
        lambda: {
            "a": {"rounds": 0, "wins": 0, "atk_r": 0, "atk_w": 0, "def_r": 0, "def_w": 0, "matches": set(), "sniper_kills": 0},
            "b": {"rounds": 0, "wins": 0, "atk_r": 0, "atk_w": 0, "def_r": 0, "def_w": 0, "matches": set(), "sniper_kills": 0},
            "h2h": {"rounds": 0, "a_wins": 0, "b_wins": 0},
        }
    )

    for row in round_rows:
        mname = _canonical_map(row.get("map_name"))
        all_maps.add(mname)
        atk = str(row.get("attacking_team") or "").strip().casefold()
        dfn = str(row.get("defending_team") or "").strip().casefold()
        win = str(row.get("winner") or "").strip().casefold()
        sid = str(row["series_id"])

        entry = team_stats[mname]
        for side_key, team_low in (("a", a_low), ("b", b_low)):
            if atk == team_low or dfn == team_low:
                st = entry[side_key]
                st["rounds"] += 1
                st["matches"].add(sid)
                won = win == team_low
                if won:
                    st["wins"] += 1
                if atk == team_low:
                    st["atk_r"] += 1
                    if won:
                        st["atk_w"] += 1
                else:
                    st["def_r"] += 1
                    if won:
                        st["def_w"] += 1

        if (atk == a_low and dfn == b_low) or (atk == b_low and dfn == a_low):
            entry["h2h"]["rounds"] += 1
            if win == a_low:
                entry["h2h"]["a_wins"] += 1
            elif win == b_low:
                entry["h2h"]["b_wins"] += 1

    for row in kill_rows:
        mname = _canonical_map(row.get("map_name"))
        kteam = str(row.get("killer_team") or "").strip().casefold()
        if mname not in team_stats:
            continue
        if kteam == a_low:
            team_stats[mname]["a"]["sniper_kills"] += 1
        elif kteam == b_low:
            team_stats[mname]["b"]["sniper_kills"] += 1

    def _pack(st: dict[str, Any]) -> dict[str, Any]:
        r = st["rounds"]
        return {
            "rounds": r,
            "wins": st["wins"],
            "matches": len(st["matches"]),
            "win_rate": round(st["wins"] / r, 3) if r > 0 else None,
            "atk_win_rate": round(st["atk_w"] / st["atk_r"], 3) if st["atk_r"] > 0 else None,
            "def_win_rate": round(st["def_w"] / st["def_r"], 3) if st["def_r"] > 0 else None,
            "sniper_kills": st["sniper_kills"],
        }

    map_entries: list[dict[str, Any]] = []
    for mname in sorted(all_maps):
        raw = team_stats[mname]
        pa = _pack(raw["a"])
        pb = _pack(raw["b"])
        h2h = raw["h2h"]

        # Confidence-weighted win-rate edge favoring team_a (+100) vs team_b (-100)
        wr_a = pa["win_rate"] if pa["win_rate"] is not None else 0.5
        wr_b = pb["win_rate"] if pb["win_rate"] is not None else 0.5
        conf_a = min(1.0, pa["rounds"] / 24.0)
        conf_b = min(1.0, pb["rounds"] / 24.0)
        adj_a = 0.5 + (wr_a - 0.5) * conf_a
        adj_b = 0.5 + (wr_b - 0.5) * conf_b
        base_edge = (adj_a - adj_b) * 140.0

        h2h_bonus = 0.0
        if h2h["rounds"] > 0:
            h2h_wr_a = h2h["a_wins"] / h2h["rounds"]
            h2h_bonus = (h2h_wr_a - 0.5) * min(1.0, h2h["rounds"] / 18.0) * 35.0

        sniper_bonus = max(-10.0, min(10.0, (pa["sniper_kills"] - pb["sniper_kills"]) * 1.2))
        edge_score = round(max(-99.0, min(99.0, base_edge + h2h_bonus + sniper_bonus)), 1)

        if pa["rounds"] == 0 and pb["rounds"] == 0:
            tag = "UNSCOUTED"
        elif edge_score >= 16:
            tag = "STRONG PICK"
        elif edge_score >= 5:
            tag = "EDGE"
        elif edge_score <= -16:
            tag = "DANGER BAN"
        elif edge_score <= -5:
            tag = "OPP EDGE"
        else:
            tag = "CONTESTED"

        map_entries.append({
            "map_name": mname,
            "team_a": pa,
            "team_b": pb,
            "h2h": h2h,
            "edge_score": edge_score,
            "recommendation_tag": tag,
            "total_pool_rounds": pa["rounds"] + pb["rounds"],
        })

    map_entries.sort(key=lambda m: (m["total_pool_rounds"] > 0, abs(m["edge_score"]), m["total_pool_rounds"]), reverse=True)

    scouted = [m for m in map_entries if m["total_pool_rounds"] > 0]
    best_a_pick = max(scouted, key=lambda m: m["edge_score"])["map_name"] if scouted else None
    best_a_ban = min(scouted, key=lambda m: m["edge_score"])["map_name"] if scouted else None

    return {
        "team_a": team_a,
        "team_b": team_b,
        "map_count": len(map_entries),
        "suggested_team_a_pick": best_a_pick,
        "suggested_team_a_ban": best_a_ban,
        "maps": map_entries,
    }


def get_highlights_vault(
    category: str = "all",
    team: str | None = None,
    map_name: str | None = None,
    limit: int = 36,
    store: Store | None = None,
) -> dict[str, Any]:
    store = store or get_store()
    ab_to_agent = _ability_agent_lookup()

    round_rows = store.fetch_all(
        """SELECT series_id, game_id, map_name, round_number,
                  attacking_team, defending_team,
                  attack_economy_tier, defense_economy_tier, winner
           FROM rounds"""
    )
    kill_rows = store.fetch_all(
        """SELECT series_id, game_id, map_name, round_number,
                  killer, victim, killer_team, victim_team, weapon_name, is_opening_duel
           FROM kills"""
    )
    cast_rows = store.fetch_all(
        """SELECT series_id, game_id, player, agent, ability_name
           FROM ability_casts"""
    )

    # Map (series_id, game_id, player_lower) -> Agent
    player_agent_by_game: dict[tuple[str, str, str], str] = {}
    for c in cast_rows:
        p = str(c.get("player") or "").strip().casefold()
        if not p:
            continue
        gkey = (str(c["series_id"]), str(c["game_id"]), p)
        if gkey in player_agent_by_game:
            continue
        ag = str(c.get("agent") or "").strip()
        if not ag and c.get("ability_name"):
            ag = ab_to_agent.get(slugify_asset(str(c["ability_name"])), "")
        if ag:
            player_agent_by_game[gkey] = ag

    kills_by_round: dict[tuple[str, str, int], list[dict[str, Any]]] = defaultdict(list)
    for k in kill_rows:
        rkey = (str(k["series_id"]), str(k["game_id"]), int(k["round_number"]))
        kills_by_round[rkey].append(k)

    team_filter = team.strip().casefold() if team and team.strip() and team.strip().lower() != "all" else None
    map_filter = map_name.strip().casefold() if map_name and map_name.strip() and map_name.strip().lower() != "all" else None
    cat_filter = (category or "all").strip().casefold()

    all_items: list[dict[str, Any]] = []

    for r in round_rows:
        sid = str(r["series_id"])
        gid = str(r["game_id"])
        rnum = int(r["round_number"])
        mname = _canonical_map(r.get("map_name"))
        if map_filter and mname.casefold() != map_filter:
            continue

        atk = str(r.get("attacking_team") or "").strip()
        dfn = str(r.get("defending_team") or "").strip()
        winner = str(r.get("winner") or "").strip()
        atk_econ = str(r.get("attack_economy_tier") or "unknown").strip().lower()
        def_econ = str(r.get("defense_economy_tier") or "unknown").strip().lower()

        if team_filter and atk.casefold() != team_filter and dfn.casefold() != team_filter:
            continue

        rkills = kills_by_round.get((sid, gid, rnum), [])
        if not rkills:
            continue

        player_kills: Counter[str] = Counter()
        player_sniper: Counter[str] = Counter()
        player_weapons: dict[str, Counter[str]] = defaultdict(Counter)
        player_team: dict[str, str] = {}

        for k in rkills:
            killer = str(k.get("killer") or "").strip()
            if not killer:
                continue
            player_kills[killer] += 1
            if k.get("killer_team"):
                player_team[killer] = str(k["killer_team"])
            w = str(k.get("weapon_name") or "").strip()
            if w:
                player_weapons[killer][w] += 1
                if w.casefold() in SNIPER_WEAPONS:
                    player_sniper[killer] += 1

        if not player_kills:
            continue

        top_player, top_k = player_kills.most_common(1)[0]
        top_team = player_team.get(top_player, atk)
        opp_team = dfn if top_team.casefold() == atk.casefold() else atk
        top_weapon = player_weapons[top_player].most_common(1)[0][0] if player_weapons[top_player] else None
        top_agent = player_agent_by_game.get((sid, gid, top_player.casefold()))

        top_op_player, top_op_k = player_sniper.most_common(1)[0] if player_sniper else (None, 0)

        # Check Eco / Force Upset
        is_eco_upset = False
        upset_econ = ""
        if winner:
            if winner.casefold() == atk.casefold() and atk_econ in {"eco", "force"} and def_econ == "full":
                is_eco_upset = True
                upset_econ = atk_econ.upper()
            elif winner.casefold() == dfn.casefold() and def_econ in {"eco", "force"} and atk_econ == "full":
                is_eco_upset = True
                upset_econ = def_econ.upper()

        picked_category: str | None = None
        badge = ""
        title = ""
        subtitle = ""
        featured_player = top_player
        featured_team = top_team
        featured_opp = opp_team
        featured_weapon = top_weapon
        featured_agent = top_agent
        featured_k = top_k
        featured_op_k = player_sniper.get(top_player, 0)
        score = 0

        if top_k >= 4:
            picked_category = "ace_4k"
            badge = "5K ACE" if top_k >= 5 else "4K MASTERCLASS"
            title = f"{top_player} {top_k}K on {mname} R{rnum}"
            subtitle = f"{top_team} vs {opp_team} · {top_k} eliminations ({top_weapon or 'Rifle'})"
            score = 100 + top_k * 20 + featured_op_k * 10
        elif top_op_player and top_op_k >= 2:
            picked_category = "op_lockdown"
            featured_player = top_op_player
            featured_team = player_team.get(top_op_player, atk)
            featured_opp = dfn if featured_team.casefold() == atk.casefold() else atk
            featured_weapon = next(
                (w for w, _ in player_weapons[top_op_player].most_common() if w.casefold() in SNIPER_WEAPONS),
                "Operator",
            )
            featured_agent = player_agent_by_game.get((sid, gid, top_op_player.casefold()))
            featured_k = player_kills[top_op_player]
            featured_op_k = top_op_k
            badge = f"{top_op_k}K OP LOCKDOWN"
            title = f"{top_op_player} {top_op_k}K Sniper Hold · {mname} R{rnum}"
            subtitle = f"{featured_team} vs {featured_opp} · {featured_weapon} shutdown"
            score = 88 + top_op_k * 12 + featured_k * 4
        elif is_eco_upset:
            picked_category = "eco_upset"
            # Feature top fragger on the winning upset squad
            win_killers = [
                (p, c) for p, c in player_kills.most_common()
                if player_team.get(p, "").casefold() == winner.casefold()
            ]
            if win_killers:
                featured_player, featured_k = win_killers[0]
                featured_team = winner
                featured_opp = dfn if winner.casefold() == atk.casefold() else atk
                featured_weapon = player_weapons[featured_player].most_common(1)[0][0] if player_weapons[featured_player] else None
                featured_agent = player_agent_by_game.get((sid, gid, featured_player.casefold()))
                featured_op_k = player_sniper.get(featured_player, 0)
            badge = f"{upset_econ} UPSET"
            title = f"{winner} {upset_econ} Upset · {mname} R{rnum}"
            subtitle = f"Beat FULL buy {featured_opp} · led by {featured_player} ({featured_k}K)"
            score = 80 + featured_k * 6
        elif top_k == 3:
            picked_category = "multi_3k"
            badge = "3K MULTI-KILL"
            title = f"{top_player} 3K Impact · {mname} R{rnum}"
            subtitle = f"{top_team} vs {opp_team} · {top_weapon or 'Rifle'} triple"
            score = 72 + featured_op_k * 8

        if picked_category:
            all_items.append({
                "id": f"{sid}:{gid}:{rnum}:{picked_category}",
                "category": picked_category,
                "badge": badge,
                "title": title,
                "subtitle": subtitle,
                "series_id": sid,
                "map_name": mname,
                "round_number": rnum,
                "featured_player": featured_player,
                "featured_team": featured_team,
                "opponent_team": featured_opp,
                "agent": featured_agent,
                "weapon": featured_weapon,
                "kills_in_round": int(featured_k),
                "sniper_kills_in_round": int(featured_op_k),
                "total_round_kills": len(rkills),
                "attack_economy": atk_econ,
                "defense_economy": def_econ,
                "winner": winner or None,
                "score": score,
            })

    counts = {
        "all": len(all_items),
        "ace_4k": sum(1 for i in all_items if i["category"] == "ace_4k"),
        "op_lockdown": sum(1 for i in all_items if i["category"] == "op_lockdown"),
        "eco_upset": sum(1 for i in all_items if i["category"] == "eco_upset"),
        "multi_3k": sum(1 for i in all_items if i["category"] == "multi_3k"),
    }

    filtered = all_items if cat_filter == "all" else [i for i in all_items if i["category"] == cat_filter]
    filtered.sort(key=lambda i: (i["score"], i["total_round_kills"], i["round_number"]), reverse=True)

    return {
        "category": cat_filter,
        "counts": counts,
        "highlights": filtered[:limit],
    }
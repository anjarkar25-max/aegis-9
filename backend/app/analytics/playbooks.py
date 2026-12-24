from __future__ import annotations

import json
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from backend.app.core.store import Store, get_store


def _resolve_db_path(store: Store | None = None) -> Path:
    store = store or get_store()
    for attr in ("db_path", "path", "sqlite_path"):
        val = getattr(store, attr, None)
        if val:
            p = Path(val)
            if p.exists():
                return p
    found = list(Path(".").rglob("stratos.sqlite"))
    if found:
        return found[0]
    return Path("backend/data/stratos.sqlite")


def _connect(store: Store | None = None) -> sqlite3.Connection:
    con = sqlite3.connect(_resolve_db_path(store))
    con.row_factory = sqlite3.Row
    con.execute(
        """CREATE TABLE IF NOT EXISTS playbooks (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            map_name TEXT NOT NULL,
            team TEXT NOT NULL,
            side TEXT NOT NULL DEFAULT 'attack',
            notes TEXT NOT NULL DEFAULT '',
            payload_json TEXT NOT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )"""
    )
    con.commit()
    return con


def _starter_playbooks() -> list[dict[str, Any]]:
    return [
        {
            "id": "starter-c9-ascent-a-split",
            "name": "C9 Ascent A-Main Anti-Op Split",
            "map_name": "Ascent",
            "team": "Cloud9",
            "side": "attack",
            "notes": "Omen smokes Heaven & Tree at 02.5s to sever Op lines, Kay/o pop-flashes Wine/Gen at 04.8s, Jett dashes Switch while Sova drones Dice.",
            "payload": {
                "tokens": [
                    {"id": "a1", "team": "attack", "agent": "Jett", "label": "OXY", "u": 0.24, "v": 0.72, "waypoints": [{"t": 4.2, "u": 0.26, "v": 0.46}, {"t": 7.5, "u": 0.30, "v": 0.27}]},
                    {"id": "a2", "team": "attack", "agent": "Omen", "label": "v1c", "u": 0.29, "v": 0.76, "waypoints": [{"t": 5.0, "u": 0.28, "v": 0.52}, {"t": 9.2, "u": 0.35, "v": 0.36}]},
                    {"id": "a3", "team": "attack", "agent": "Sova", "label": "mitch", "u": 0.21, "v": 0.78, "waypoints": [{"t": 5.5, "u": 0.23, "v": 0.56}, {"t": 10.0, "u": 0.24, "v": 0.39}]},
                    {"id": "a4", "team": "attack", "agent": "KAY/O", "label": "Xeppaa", "u": 0.45, "v": 0.64, "waypoints": [{"t": 4.8, "u": 0.43, "v": 0.44}, {"t": 8.6, "u": 0.38, "v": 0.31}]},
                    {"id": "a5", "team": "attack", "agent": "Killjoy", "label": "lurk", "u": 0.62, "v": 0.70, "waypoints": [{"t": 6.0, "u": 0.55, "v": 0.54}, {"t": 11.0, "u": 0.46, "v": 0.42}]},
                    {"id": "d1", "team": "defense", "agent": "Jett", "label": "OP", "u": 0.36, "v": 0.22, "waypoints": [{"t": 6.5, "u": 0.44, "v": 0.20}]},
                    {"id": "d2", "team": "defense", "agent": "Omen", "label": "TREE", "u": 0.42, "v": 0.34, "waypoints": [{"t": 5.2, "u": 0.46, "v": 0.28}]},
                    {"id": "d3", "team": "defense", "agent": "Sova", "label": "GEN", "u": 0.25, "v": 0.29, "waypoints": [{"t": 7.0, "u": 0.31, "v": 0.22}]},
                    {"id": "d4", "team": "defense", "agent": "Killjoy", "label": "B-HOLD", "u": 0.76, "v": 0.32, "waypoints": [{"t": 9.5, "u": 0.58, "v": 0.24}]},
                    {"id": "d5", "team": "defense", "agent": "Breach", "label": "MARKET", "u": 0.58, "v": 0.42, "waypoints": [{"t": 8.0, "u": 0.48, "v": 0.34}]},
                ],
                "triggers": [
                    {"id": "u1", "kind": "smoke", "u": 0.39, "v": 0.23, "time": 2.4, "label": "A Heaven Smoke"},
                    {"id": "u2", "kind": "smoke", "u": 0.40, "v": 0.34, "time": 2.8, "label": "A Tree Smoke"},
                    {"id": "u3", "kind": "flash", "u": 0.29, "v": 0.34, "time": 4.6, "label": "A Main Pop-Flash"},
                ],
            },
        },
        {
            "id": "starter-lotus-c-crunch",
            "name": "Lotus C-Site Fast Waterfall",
            "map_name": "Lotus",
            "team": "Cloud9",
            "side": "attack",
            "notes": "Smoke Waterfall & CT at 02.5s, Breach stuns Bend, Neon slides Mound into Site while B-lurk cuts off Link rotate.",
            "payload": {
                "tokens": [
                    {"id": "a1", "team": "attack", "agent": "Neon", "label": "OXY", "u": 0.77, "v": 0.68, "waypoints": [{"t": 3.8, "u": 0.76, "v": 0.44}, {"t": 6.8, "u": 0.73, "v": 0.28}]},
                    {"id": "a2", "team": "attack", "agent": "Breach", "label": "Xeppaa", "u": 0.80, "v": 0.73, "waypoints": [{"t": 4.8, "u": 0.79, "v": 0.50}, {"t": 8.5, "u": 0.76, "v": 0.35}]},
                    {"id": "a3", "team": "attack", "agent": "Omen", "label": "v1c", "u": 0.72, "v": 0.74, "waypoints": [{"t": 5.4, "u": 0.74, "v": 0.53}, {"t": 9.6, "u": 0.69, "v": 0.38}]},
                    {"id": "a4", "team": "attack", "agent": "Tejo", "label": "mitch", "u": 0.68, "v": 0.66, "waypoints": [{"t": 6.2, "u": 0.65, "v": 0.47}, {"t": 10.2, "u": 0.66, "v": 0.32}]},
                    {"id": "a5", "team": "attack", "agent": "Vyse", "label": "B-CUT", "u": 0.48, "v": 0.66, "waypoints": [{"t": 5.8, "u": 0.50, "v": 0.46}, {"t": 10.8, "u": 0.56, "v": 0.34}]},
                    {"id": "d1", "team": "defense", "agent": "Omen", "label": "WATERFALL", "u": 0.66, "v": 0.25, "waypoints": [{"t": 6.5, "u": 0.60, "v": 0.22}]},
                    {"id": "d2", "team": "defense", "agent": "Cypher", "label": "C-ANCHOR", "u": 0.78, "v": 0.26, "waypoints": [{"t": 5.5, "u": 0.71, "v": 0.21}]},
                    {"id": "d3", "team": "defense", "agent": "Raze", "label": "B-ROT", "u": 0.52, "v": 0.34, "waypoints": [{"t": 7.5, "u": 0.61, "v": 0.28}]},
                    {"id": "d4", "team": "defense", "agent": "Fade", "label": "A-LINK", "u": 0.32, "v": 0.38, "waypoints": [{"t": 9.8, "u": 0.49, "v": 0.30}]},
                    {"id": "d5", "team": "defense", "agent": "Viper", "label": "A-HOLD", "u": 0.24, "v": 0.32, "waypoints": [{"t": 11.0, "u": 0.42, "v": 0.26}]},
                ],
                "triggers": [
                    {"id": "u1", "kind": "smoke", "u": 0.65, "v": 0.28, "time": 2.4, "label": "Waterfall Smoke"},
                    {"id": "u2", "kind": "smoke", "u": 0.70, "v": 0.20, "time": 2.9, "label": "C-CT Smoke"},
                    {"id": "u3", "kind": "flash", "u": 0.75, "v": 0.33, "time": 4.2, "label": "Breach Site Flash"},
                ],
            },
        },
    ]


def _ensure_seeded(con: sqlite3.Connection) -> None:
    count = con.execute("SELECT COUNT(*) FROM playbooks").fetchone()[0]
    if count > 0:
        return
    now = datetime.now(timezone.utc).isoformat()
    for item in _starter_playbooks():
        con.execute(
            """INSERT OR IGNORE INTO playbooks
               (id, name, map_name, team, side, notes, payload_json, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                item["id"],
                item["name"],
                item["map_name"],
                item["team"],
                item["side"],
                item["notes"],
                json.dumps(item["payload"]),
                now,
                now,
            ),
        )
    con.commit()


def _row_to_dict(row: sqlite3.Row) -> dict[str, Any]:
    try:
        payload = json.loads(row["payload_json"])
    except (TypeError, ValueError):
        payload = {"tokens": [], "triggers": []}
    return {
        "id": row["id"],
        "name": row["name"],
        "map_name": row["map_name"],
        "team": row["team"],
        "side": row["side"],
        "notes": row["notes"],
        "payload": payload,
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def list_playbooks(map_name: str | None = None, store: Store | None = None) -> dict[str, Any]:
    con = _connect(store)
    try:
        _ensure_seeded(con)
        if map_name and map_name.strip() and map_name.strip().lower() != "all":
            rows = con.execute(
                "SELECT * FROM playbooks WHERE lower(map_name) = lower(?) ORDER BY updated_at DESC",
                (map_name.strip(),),
            ).fetchall()
        else:
            rows = con.execute("SELECT * FROM playbooks ORDER BY updated_at DESC").fetchall()
        items = [_row_to_dict(r) for r in rows]
        return {"count": len(items), "playbooks": items}
    finally:
        con.close()


def save_playbook(data: dict[str, Any], store: Store | None = None) -> dict[str, Any]:
    con = _connect(store)
    try:
        _ensure_seeded(con)
        now = datetime.now(timezone.utc).isoformat()
        pid = str(data.get("id") or "").strip() or f"pb-{uuid.uuid4().hex[:10]}"
        existing = con.execute("SELECT created_at FROM playbooks WHERE id = ?", (pid,)).fetchone()
        created_at = existing["created_at"] if existing else now

        name = str(data.get("name") or "Untitled Strat").strip()[:120]
        map_name = str(data.get("map_name") or "Ascent").strip()
        team = str(data.get("team") or "Cloud9").strip()
        side = str(data.get("side") or "attack").strip().lower()
        notes = str(data.get("notes") or "").strip()[:1000]
        payload = data.get("payload") if isinstance(data.get("payload"), dict) else {"tokens": [], "triggers": []}

        con.execute(
            """INSERT INTO playbooks
               (id, name, map_name, team, side, notes, payload_json, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(id) DO UPDATE SET
                 name = excluded.name,
                 map_name = excluded.map_name,
                 team = excluded.team,
                 side = excluded.side,
                 notes = excluded.notes,
                 payload_json = excluded.payload_json,
                 updated_at = excluded.updated_at""",
            (pid, name, map_name, team, side, notes, json.dumps(payload), created_at, now),
        )
        con.commit()
        row = con.execute("SELECT * FROM playbooks WHERE id = ?", (pid,)).fetchone()
        return _row_to_dict(row)
    finally:
        con.close()


def delete_playbook(playbook_id: str, store: Store | None = None) -> dict[str, Any]:
    con = _connect(store)
    try:
        cur = con.execute("DELETE FROM playbooks WHERE id = ?", (playbook_id,))
        con.commit()
        return {"deleted": cur.rowcount > 0, "id": playbook_id}
    finally:
        con.close()


DEFAULT_ATTACK_AGENTS = ["Jett", "Omen", "Sova", "Breach", "Killjoy"]
DEFAULT_DEFENSE_AGENTS = ["Jett", "Omen", "Fade", "Cypher", "Viper"]
SNIPER_SET = {"operator", "marshal", "outlaw"}


def _clamp_uv(val: float) -> float:
    return round(max(0.08, min(0.92, float(val))), 4)


def _pick_roster(team_name: str, map_name: str, fallback_agents: list[str], store: Store) -> list[tuple[str, str]]:
    from backend.app.analytics.player_profiler import get_players_profile

    res = get_players_profile(team=team_name, map_name=map_name, limit=5, store=store)
    players = res.get("players", [])
    if len(players) < 5:
        all_res = get_players_profile(team=team_name, map_name=None, limit=5, store=store)
        seen = {p["player"].casefold() for p in players}
        for p in all_res.get("players", []):
            if p["player"].casefold() not in seen:
                players.append(p)
                seen.add(p["player"].casefold())
            if len(players) >= 5:
                break

    roster: list[tuple[str, str]] = []
    for idx in range(5):
        if idx < len(players):
            p = players[idx]
            label = str(p.get("player") or f"P{idx + 1}")[:10]
            agent = str(p.get("primary_agent") or fallback_agents[idx])
            roster.append((label, agent))
        else:
            roster.append((f"P{idx + 1}", fallback_agents[idx]))
    return roster


def auto_build_counter_strat(
    team: str,
    map_name: str,
    opponent_team: str | None = None,
    side: str = "attack",
    store: Store | None = None,
) -> dict[str, Any]:
    from backend.app.analytics.ai_coach import get_matchup_collision, get_operator_profile

    store = store or get_store()
    clean_team = team.strip() or "Cloud9"
    clean_opp = opponent_team.strip() if opponent_team and opponent_team.strip() else None
    if clean_opp and clean_opp.casefold() == clean_team.casefold():
        clean_opp = None

    target_scout_team = clean_opp or clean_team
    operator = get_operator_profile(target_scout_team, map_name=map_name, side="all", store=store)
    matchup = (
        get_matchup_collision(clean_team, clean_opp, map_name=map_name, store=store)
        if clean_opp
        else None
    )

    map_low = map_name.strip().casefold()
    danger_zones = [
        z for z in operator.get("danger_zones", [])
        if str(z.get("map_name", "")).casefold() == map_low
    ]
    sightlines = [
        v for v in operator.get("sightline_vectors", [])
        if str(v.get("map_name", "")).casefold() == map_low
    ]
    sniper_lines = [
        v for v in sightlines
        if v.get("is_sniper") or str(v.get("weapon_name") or "").casefold() in SNIPER_SET
    ]
    priority_lines = sniper_lines if sniper_lines else sightlines

    # 1. Choose primary execute target: Green Exploit lane if available, else weak flank away from #1 Danger Zone
    target_u, target_v = 0.34, 0.30
    target_label = "Primary Site"
    if matchup and matchup.get("exploit_lanes"):
        top_ex = matchup["exploit_lanes"][0]
        target_u = _clamp_uv(top_ex["center"]["u"])
        target_v = _clamp_uv(top_ex["center"]["v"])
        target_label = str(top_ex.get("label") or "Green Exploit Lane")
    elif danger_zones:
        dz0 = danger_zones[0]["center"]
        target_u = _clamp_uv(0.76 if float(dz0["u"]) < 0.5 else 0.26)
        target_v = _clamp_uv(min(0.36, max(0.22, float(dz0["v"]))))
        target_label = f"Weak-Side Split vs {danger_zones[0].get('callout') or 'Op Hold'}"

    # 2. Place up to 2 Counter-Smokes directly over verified sniper sightlines
    triggers: list[dict[str, Any]] = []
    smoke_positions: list[tuple[float, float]] = []
    for idx, line in enumerate(priority_lines):
        if len(smoke_positions) >= 2:
            break
        su = _clamp_uv(float(line["killer_u"]) * 0.62 + float(line["victim_u"]) * 0.38)
        sv = _clamp_uv(float(line["killer_v"]) * 0.62 + float(line["victim_v"]) * 0.38)
        if any(((su - ox) ** 2 + (sv - oy) ** 2) ** 0.5 < 0.11 for ox, oy in smoke_positions):
            continue
        smoke_positions.append((su, sv))
        callout = str(line.get("callout") or f"Lane {idx + 1}")
        triggers.append({
            "id": f"auto-sm-{idx + 1}",
            "kind": "smoke",
            "u": su,
            "v": sv,
            "time": round(2.2 + idx * 0.6, 1),
            "label": f"Counter-Smoke ({callout})",
        })

    if not triggers:
        triggers.append({
            "id": "auto-sm-1",
            "kind": "smoke",
            "u": _clamp_uv(target_u + (0.09 if target_u < 0.5 else -0.09)),
            "v": _clamp_uv(target_v - 0.05),
            "time": 2.4,
            "label": "CT Chokepoint Smoke",
        })

    # 3. Drop Entry Pop-Flash over top Red Collision or top Danger Zone
    flash_u, flash_v = _clamp_uv(target_u), _clamp_uv(target_v + 0.08)
    flash_label = "Site Entry Pop-Flash"
    if matchup and matchup.get("collision_zones"):
        top_c = matchup["collision_zones"][0]
        flash_u = _clamp_uv(top_c["center"]["u"])
        flash_v = _clamp_uv(top_c["center"]["v"])
        flash_label = f"Anti-Collision Flash ({top_c.get('callout') or 'Choke'})"
    elif danger_zones:
        dz0 = danger_zones[0]
        flash_u = _clamp_uv(dz0["center"]["u"])
        flash_v = _clamp_uv(dz0["center"]["v"])
        flash_label = f"Displace Op Flash ({dz0.get('callout') or 'Hold'})"

    triggers.append({
        "id": "auto-rc-1",
        "kind": "recon",
        "u": _clamp_uv(target_u),
        "v": _clamp_uv(target_v - 0.04),
        "time": 1.6,
        "label": "Info Recon Sonar",
    })
    triggers.append({
        "id": "auto-fl-1",
        "kind": "flash",
        "u": flash_u,
        "v": flash_v,
        "time": 4.4,
        "label": flash_label,
    })

    # 4. Build 5 Attackers & 5 Defenders using real SQLite rosters & Agents
    atk_roster = _pick_roster(clean_team, map_name, DEFAULT_ATTACK_AGENTS, store)
    def_roster = _pick_roster(clean_opp or "Opponent", map_name, DEFAULT_DEFENSE_AGENTS, store) if clean_opp else [
        ("OP-HOLD", "Jett"),
        ("MID-CTRL", "Omen"),
        ("ANCHOR-A", "Cypher"),
        ("ROTATOR", "Fade"),
        ("ANCHOR-B", "Vyse"),
    ]

    # Spread Attackers across real execute lanes (Main Entry, Trade, Support, Mid Split, Opposite Lurk)
    spawn_v = 0.80 if target_v < 0.52 else 0.20
    mid_v = (spawn_v + target_v) / 2.0
    lurk_dir = 1.0 if target_u < 0.5 else -1.0
    lane_specs = [
        (target_u - 0.05 * lurk_dir, spawn_v - 0.04, target_u - 0.03 * lurk_dir, mid_v, target_u, target_v),
        (target_u + 0.03 * lurk_dir, spawn_v + 0.01, target_u + 0.04 * lurk_dir, mid_v + 0.03, target_u + 0.07 * lurk_dir, target_v + 0.04),
        (target_u - 0.11 * lurk_dir, spawn_v + 0.04, target_u - 0.09 * lurk_dir, mid_v + 0.05, target_u - 0.08 * lurk_dir, target_v + 0.06),
        (0.50, spawn_v - 0.02, 0.50, 0.50, target_u + 0.14 * lurk_dir, target_v + 0.02),
        (0.50 + 0.28 * lurk_dir, spawn_v - 0.03, 0.50 + 0.24 * lurk_dir, 0.52, 0.50 + 0.19 * lurk_dir, 0.36 if target_v < 0.5 else 0.64),
    ]

    tokens: list[dict[str, Any]] = []
    for idx, (label, agent) in enumerate(atk_roster):
        raw_su, raw_sv, raw_w1u, raw_w1v, raw_w2u, raw_w2v = lane_specs[idx]
        su, sv = _clamp_uv(raw_su), _clamp_uv(raw_sv)
        wp1_u, wp1_v = _clamp_uv(raw_w1u), _clamp_uv(raw_w1v)
        wp2_u, wp2_v = _clamp_uv(raw_w2u), _clamp_uv(raw_w2v)
        t1 = round(3.8 + idx * 0.55, 1)
        t2 = round(7.2 + idx * 0.75, 1)
        tokens.append({
            "id": f"a{idx + 1}",
            "team": "attack",
            "agent": agent,
            "label": label,
            "u": su,
            "v": sv,
            "waypoints": [
                {"t": t1, "u": wp1_u, "v": wp1_v},
                {"t": t2, "u": wp2_u, "v": wp2_v},
            ],
        })

    # Place Defenders on real Danger Zones first, then spread anchor rotates
    default_def_slots = [
        (target_u, _clamp_uv(target_v - 0.05)),
        (_clamp_uv(target_u + 0.14), _clamp_uv(target_v + 0.06)),
        (0.50, 0.36),
        (_clamp_uv(1.0 - target_u), _clamp_uv(target_v)),
        (_clamp_uv(1.0 - target_u * 0.8), _clamp_uv(target_v + 0.10)),
    ]
    placed_defs: list[tuple[float, float]] = []
    for idx, (label, agent) in enumerate(def_roster):
        if idx < len(danger_zones):
            du = _clamp_uv(danger_zones[idx]["center"]["u"])
            dv = _clamp_uv(danger_zones[idx]["center"]["v"])
        else:
            du, dv = default_def_slots[idx]
        if any(((du - px) ** 2 + (dv - py) ** 2) ** 0.5 < 0.11 for px, py in placed_defs):
            du, dv = default_def_slots[idx]
        placed_defs.append((du, dv))
        rot_u = _clamp_uv(du * 0.62 + target_u * 0.38)
        rot_v = _clamp_uv(dv * 0.62 + target_v * 0.38)
        tokens.append({
            "id": f"d{idx + 1}",
            "team": "defense",
            "agent": agent,
            "label": label,
            "u": du,
            "v": dv,
            "waypoints": [{"t": round(6.2 + idx * 0.8, 1), "u": rot_u, "v": rot_v}],
        })

    opp_tag = f"Anti-{clean_opp}" if clean_opp else "SQLite Counter"
    name = f"{clean_team} {map_name} {opp_tag} Execute"
    notes = (
        f"Auto-built from {operator.get('sample_rounds', 0)} verified GRID rounds on {map_name}. "
        f"Smokes drop at 02.2s to sever {len(smoke_positions)} high-lethality sniper lane(s), "
        f"{flash_label} pops at 04.4s, and {atk_roster[0][0]} ({atk_roster[0][1]}) leads the hit into {target_label}."
    )

    return {
        "name": name,
        "map_name": map_name,
        "team": clean_team,
        "opponent_team": clean_opp,
        "side": side,
        "notes": notes,
        "payload": {
            "tokens": tokens,
            "triggers": triggers,
        },
        "telemetry_summary": {
            "sample_rounds": operator.get("sample_rounds", 0),
            "smokes_plotted": len([t for t in triggers if t["kind"] == "smoke"]),
            "sniper_lanes_indexed": len(sniper_lines),
            "target_label": target_label,
        },
    }

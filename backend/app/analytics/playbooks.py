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
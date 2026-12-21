from __future__ import annotations

import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path
from typing import Any, Iterator

from backend.app.core.config import settings
from backend.app.core.minimap import world_to_minimap
from backend.app.core.telemetry_parser import SeriesTelemetry


PROJECT_ROOT = Path(__file__).resolve().parents[3]
SCHEMA_PATH = PROJECT_ROOT / "data" / "migrations" / "001_schema.sql"


def _resolve_db_path(path: str | Path | None = None) -> Path:
    configured = Path(path) if path is not None else settings.STRATOS_DB_PATH
    return configured if configured.is_absolute() else PROJECT_ROOT / configured


def _tier(value: str | None) -> str:
    return {
        "full_buy": "full",
        "half_buy": "half",
        "force_buy": "force",
        "full": "full",
        "half": "half",
        "force": "force",
        "eco": "eco",
    }.get((value or "unknown").casefold(), "unknown")


def _side(team: str | None, attacking_team: str | None, defending_team: str | None) -> str | None:
    if team is None:
        return None
    if team.casefold() == (attacking_team or "").casefold():
        return "attack"
    if team.casefold() == (defending_team or "").casefold():
        return "defense"
    return None


def _project(map_name: str | None, position: tuple[float, float] | None) -> tuple[float | None, float | None]:
    if map_name is None or position is None:
        return None, None
    try:
        projection = world_to_minimap(map_name, position[0], position[1])
    except (KeyError, TypeError, ValueError):
        return None, None
    if projection.out_of_bounds:
        return None, None
    return projection.u, projection.v


class Store:
    """Small SQLite analytical cache, with portable relational SQL at its boundary."""

    def __init__(self, db_path: str | Path | None = None):
        self.db_path = _resolve_db_path(db_path)
        self.initialize()

    @contextmanager
    def connection(self) -> Iterator[sqlite3.Connection]:
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        connection = sqlite3.connect(self.db_path, timeout=30.0)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA foreign_keys = ON")
        try:
            yield connection
            connection.commit()
        except Exception:
            connection.rollback()
            raise
        finally:
            connection.close()

    def initialize(self) -> None:
        schema = SCHEMA_PATH.read_text(encoding="utf-8")
        with self.connection() as connection:
            connection.executescript(schema)

    def fetch_all(self, sql: str, parameters: tuple[Any, ...] = ()) -> list[dict[str, Any]]:
        with self.connection() as connection:
            rows = connection.execute(sql, parameters).fetchall()
        return [dict(row) for row in rows]

    def fetch_one(self, sql: str, parameters: tuple[Any, ...] = ()) -> dict[str, Any] | None:
        with self.connection() as connection:
            row = connection.execute(sql, parameters).fetchone()
        return dict(row) if row is not None else None

    def has_series(self, series_id: str | int) -> bool:
        return self.fetch_one("SELECT series_id FROM series WHERE series_id = ?", (str(series_id),)) is not None

    def delete_series(self, series_id: str | int) -> None:
        with self.connection() as connection:
            connection.execute("DELETE FROM series WHERE series_id = ?", (str(series_id),))

    def ingest_series(self, metadata: dict[str, Any], telemetry: SeriesTelemetry) -> None:
        series_id = str(metadata.get("series_id", telemetry.series_id))
        now = datetime.now(timezone.utc).isoformat()
        round_by_key = {
            (item.game_id, item.map_name.casefold()): item
            for item in telemetry.rounds
        }
        map_results = {item.name.casefold(): item for item in telemetry.map_results}
        maps: dict[tuple[str | None, str], dict[str, Any]] = {}
        for item in telemetry.rounds:
            key = (item.game_id, item.map_name.casefold())
            result = map_results.get(item.map_name.casefold())
            maps[key] = {
                "map_id": f"{series_id}:{item.game_id or item.map_name.casefold()}",
                "game_id": item.game_id,
                "map_name": item.map_name,
                "sequence_number": result.sequence_number if result else None,
                "team_scores_json": json.dumps(result.team_scores if result else {}, sort_keys=True),
            }
        for index, item in enumerate(telemetry.map_results):
            if not any(key[1] == item.name.casefold() for key in maps):
                game_id = str(item.sequence_number) if item.sequence_number is not None else f"result-{index}"
                maps[(game_id, item.name.casefold())] = {
                    "map_id": f"{series_id}:{game_id}",
                    "game_id": game_id,
                    "map_name": item.name,
                    "sequence_number": item.sequence_number,
                    "team_scores_json": json.dumps(item.team_scores, sort_keys=True),
                }

        with self.connection() as connection:
            connection.execute(
                """INSERT INTO series (
                    series_id, teams, event, stage, scheduled_start,
                    is_cloud9, is_cloud9_gc, ingested_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    series_id,
                    str(metadata.get("teams", "")),
                    metadata.get("event"),
                    metadata.get("stage"),
                    metadata.get("scheduled_start"),
                    int(bool(metadata.get("is_cloud9"))),
                    int(bool(metadata.get("is_cloud9_gc"))),
                    now,
                ),
            )
            for item in maps.values():
                connection.execute(
                    """INSERT INTO maps (
                        map_id, series_id, game_id, map_name, sequence_number, team_scores_json
                    ) VALUES (?, ?, ?, ?, ?, ?)""",
                    (
                        item["map_id"], series_id, item["game_id"], item["map_name"],
                        item["sequence_number"], item["team_scores_json"],
                    ),
                )

            for item in telemetry.rounds:
                attack_tier = _tier(item.economy_tiers.get(item.attacking_team or ""))
                defense_tier = _tier(item.economy_tiers.get(item.defending_team or ""))
                round_id = f"{series_id}:{item.game_id or item.map_name}:{item.round_number}"
                connection.execute(
                    """INSERT INTO rounds (
                        round_id, series_id, game_id, map_name, round_number,
                        attacking_team, defending_team, winner, attack_economy_tier,
                        defense_economy_tier, clock_seconds, started_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                    (
                        round_id, series_id, item.game_id, item.map_name, item.round_number,
                        item.attacking_team, item.defending_team, item.winner, attack_tier,
                        defense_tier, 0.0, item.started_at,
                    ),
                )

            for index, item in enumerate(telemetry.kills):
                round_item = round_by_key.get((item.game_id, (item.map_name or "").casefold()))
                # The per-round key includes the round number; resolve that exact event context.
                round_item = next(
                    (round_ for round_ in telemetry.rounds
                     if round_.game_id == item.game_id
                     and round_.round_number == item.round_number
                     and round_.map_name.casefold() == (item.map_name or "").casefold()),
                    round_item,
                )
                killer_u, killer_v = _project(item.map_name, item.killer_coordinates)
                victim_u, victim_v = _project(item.map_name, item.victim_coordinates)
                killer_side = _side(
                    item.killer_team,
                    round_item.attacking_team if round_item else None,
                    round_item.defending_team if round_item else None,
                )
                tier = _tier(round_item.economy_tiers.get(item.killer_team or "")) if round_item else "unknown"
                kill_id = f"{series_id}:{item.grid_event_id or index}"
                connection.execute(
                    """INSERT INTO kills (
                        kill_id, grid_event_id, series_id, game_id, map_name, round_number,
                        killer, victim, killer_team, victim_team, side, weapon_name, is_sniper,
                        is_opening_duel, economy_tier, clock_seconds, occurred_at,
                        killer_u, killer_v, victim_u, victim_v
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                    (
                        kill_id, item.grid_event_id, series_id, item.game_id,
                        item.map_name or "unknown", item.round_number, item.killer, item.victim,
                        item.killer_team, item.victim_team, killer_side, item.weapon_name,
                        int(item.is_sniper), int(item.is_opening_duel), tier, item.clock_seconds,
                        item.occurred_at, killer_u, killer_v, victim_u, victim_v,
                    ),
                )

            for index, item in enumerate(telemetry.ability_casts):
                position = item.cast_position
                u, v = _project(item.map_name, position)
                position_3d = item.cast_position_3d or {}
                aim = item.aim_vector or {}
                cast_id = f"{series_id}:{item.grid_event_id or index}"
                connection.execute(
                    """INSERT INTO ability_casts (
                        cast_id, grid_event_id, series_id, game_id, map_name, round_number,
                        team, side, player, agent, ability_name, placement_confidence,
                        gap_exceeded, occurred_at, clock_seconds, world_x, world_y, world_z,
                        u, v, aim_x, aim_y, aim_z, orientation_json, metadata_json
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                    (
                        cast_id, item.grid_event_id, series_id, item.game_id,
                        item.map_name or "unknown", item.round_number, item.team, item.side,
                        item.player, item.agent, item.ability_name, item.placement_confidence,
                        int(item.gap_exceeded), item.occurred_at, item.clock_seconds,
                        position_3d.get("x", position[0] if position else None),
                        position_3d.get("y", position[1] if position else None),
                        position_3d.get("z"), u, v, aim.get("x"), aim.get("y"), aim.get("z"),
                        json.dumps(item.orientation, sort_keys=True) if item.orientation else None,
                        json.dumps(item.interpolated_metadata, sort_keys=True),
                    ),
                )


@lru_cache(maxsize=1)
def get_store() -> Store:
    return Store()
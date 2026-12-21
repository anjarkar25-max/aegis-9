import json
import subprocess
import sys
from pathlib import Path

import zstandard
import pytest

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.app.core.grid_stream import (
    load_ability_supplements,
    load_val_series_index,
    read_jsonl_zst,
)
from backend.app.core.minimap import MAP_TRANSFORMS, refresh_map_transforms, world_to_minimap
from backend.app.core.telemetry_parser import parse_series_events, parse_series_telemetry


@pytest.fixture(scope="module")
def parsed_telemetry():
    return parse_series_telemetry("2748746")


def _write_zst(path: Path, records: list[dict]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    data = b"".join(json.dumps(record).encode("utf-8") + b"\n" for record in records)
    path.write_bytes(zstandard.ZstdCompressor().compress(data))


def test_git_compliance_no_grid_files():
    result = subprocess.run(
        ["git", "ls-files", "-z"],
        cwd=ROOT,
        check=True,
        capture_output=True,
    )
    tracked_paths = [path.decode("utf-8") for path in result.stdout.split(b"\0") if path]
    prohibited_suffixes = {".zst", ".jsonl", ".parquet", ".sqlite", ".duckdb"}
    leaks = [
        path
        for path in tracked_paths
        if Path(path).suffix.casefold() in prohibited_suffixes
        or "stl-hackathon-2026-grid-starter" in path.casefold()
    ]
    assert leaks == [], f"GRID data must not be tracked: {leaks}"


def test_read_jsonl_zst_streams_records(tmp_path: Path):
    source = tmp_path / "sample.jsonl.zst"
    _write_zst(source, [{"line": 1}, {"line": 2}])

    assert list(read_jsonl_zst(source)) == [{"line": 1}, {"line": 2}]


def test_series_index_flags_and_sorts_cloud9(tmp_path: Path):
    series_path = tmp_path / "val" / "series.csv"
    series_path.parent.mkdir(parents=True)
    series_path.write_text(
        "series_id,teams\n1,NRG vs Sentinels\n2,Cloud9 vs NRG\n3,Cloud9 GC vs Shopify\n",
        encoding="utf-8",
    )

    rows = load_val_series_index(tmp_path)

    assert [row["series_id"] for row in rows] == ["2", "3", "1"]
    assert rows[0]["is_cloud9"] is True
    assert rows[0]["is_cloud9_gc"] is False
    assert rows[1]["is_cloud9_gc"] is True


def test_ability_supplements_filter_and_preserve_metadata(tmp_path: Path):
    records = [
        {
            "grid_event_id": "joined",
            "in_grid": True,
            "ability": "blast-pack",
            "orientation": {"yaw": 1.25, "pitch": -0.5},
            "interpolated": {"position": {"x": 1, "y": 2}, "view": {"x": 0.5}},
            "quality": "gap_exceeded",
        },
        {"grid_event_id": "outside", "in_grid": False},
    ]
    _write_zst(tmp_path / "val-ability-supplements" / "42.jsonl.zst", records)

    indexed = load_ability_supplements("42", data_dir=tmp_path)

    assert list(indexed) == ["joined"]
    assert indexed["joined"]["interpolated"]["position"] == {"x": 1, "y": 2}
    assert indexed["joined"]["interpolated"]["view"] == {"x": 0.5}
    assert indexed["joined"]["orientation"] == {"yaw": 1.25, "pitch": -0.5}
    assert indexed["joined"]["gap_exceeded"] is True


def test_parse_rollbacks_and_reset_round_state_on_map_transition():
    game_one = {
        "type": "series-started-game",
        "id": "start-one",
        "includesFullState": True,
        "seriesState": {"valid": True, "teams": [], "games": []},
        "actor": {"type": "series", "id": "series-1", "state": {}},
        "target": {
            "type": "game",
            "id": "game-1",
            "state": {"sequenceNumber": 1, "map": {"name": "Ascent"}, "started": True},
        },
    }
    round_one = {
        "type": "game-started-round",
        "id": "round-start-one",
        "includesFullState": True,
        "seriesState": {"valid": True, "teams": [], "games": []},
        "actor": {
            "type": "game",
            "id": "game-1",
            "state": {
                "map": {"name": "Ascent"},
                "clock": "1:40",
                "teams": [
                    {"name": "Alpha", "side": "attacker", "game": {"loadoutValue": 5000}},
                    {"name": "Bravo", "side": "defender", "game": {"loadoutValue": 600}},
                ],
            },
        },
        "target": {"type": "round", "id": "round-1", "state": {"sequenceNumber": 1}},
    }
    winner = {
        "type": "team-won-round",
        "id": "winner-one",
        "actor": {"type": "team", "id": "team-a", "state": {"name": "Alpha"}},
        "target": {"type": "round", "id": "round-1", "state": {"sequenceNumber": 1}},
    }
    winner_rollback = {
        "type": "team-!won-round",
        "id": "rollback-one",
        "actor": {"type": "team", "id": "team-a", "state": {"name": "Alpha"}},
        "target": {"type": "round", "id": "round-1", "state": {"sequenceNumber": 1}},
    }
    game_two = {
        "type": "series-started-game",
        "id": "start-two",
        "includesFullState": True,
        "seriesState": {"valid": True, "teams": [], "games": []},
        "actor": {"type": "series", "id": "series-1", "state": {}},
        "target": {
            "type": "game",
            "id": "game-2",
            "state": {"sequenceNumber": 2, "map": {"name": "Bind"}, "started": True},
        },
    }
    round_two = {
        "type": "game-started-round",
        "id": "round-start-two",
        "includesFullState": True,
        "seriesState": {"valid": True, "teams": [], "games": []},
        "actor": {"type": "game", "id": "game-2", "state": {"map": {"name": "Bind"}, "teams": []}},
        "target": {"type": "round", "id": "round-2", "state": {"sequenceNumber": 1}},
    }
    frames = [
        {"events": [{"type": "grid-started-feed", "action": "started"}]},
        {"occurredAt": "2025-01-01T00:00:00Z", "events": [game_one]},
        {"occurredAt": "2025-01-01T00:01:00Z", "events": [round_one]},
        {"occurredAt": "2025-01-01T00:02:00Z", "events": [winner]},
        {"occurredAt": "2025-01-01T00:02:01Z", "events": [winner_rollback]},
        {"occurredAt": "2025-01-01T00:03:00Z", "events": [game_two]},
        {"occurredAt": "2025-01-01T00:04:00Z", "events": [round_two]},
    ]

    telemetry = parse_series_events(frames, series_id="synthetic")

    assert telemetry.maps_played == ["Ascent", "Bind"]
    assert len(telemetry.rounds) == 2
    assert telemetry.rounds[0].winner is None
    assert telemetry.rounds[0].economy_tiers == {"Alpha": "full_buy", "Bravo": "eco"}
    assert telemetry.rounds[1].round_number == 1
    assert telemetry.rounds[1].map_name == "Bind"


def test_invalid_feed_session_does_not_contribute_events():
    frames = [
        {"events": [{"type": "grid-started-feed", "action": "started"}]},
        {
            "events": [
                {
                    "type": "series-started-game",
                    "includesFullState": True,
                    "seriesState": {"valid": True, "teams": [], "games": []},
                    "target": {
                        "type": "game",
                        "id": "bad-game",
                        "state": {"map": {"name": "Ascent"}, "started": True},
                    },
                }
            ]
        },
        {"events": [{"type": "grid-invalidated-series"}]},
    ]

    telemetry = parse_series_events(frames, series_id="invalid")

    assert telemetry.valid is False
    assert telemetry.maps_played == []


def test_explicit_session_valid_false_is_not_overridden_by_series_snapshot():
    frames = [
        {"events": [{"type": "grid-started-feed", "session_valid": False}]},
        {
            "events": [
                {
                    "type": "series-started-game",
                    "includesFullState": True,
                    "seriesState": {"valid": True, "teams": [], "games": []},
                    "target": {
                        "type": "game",
                        "id": "invalid-feed-game",
                        "state": {"map": {"name": "Ascent"}, "started": True},
                    },
                }
            ]
        },
    ]

    telemetry = parse_series_events(frames, series_id="invalid-feed")

    assert telemetry.valid is False
    assert telemetry.maps_played == []


def test_partial_series_state_merges_only_after_a_full_snapshot():
    full_snapshot = {
        "type": "tournament-started-series",
        "includesFullState": True,
        "seriesState": {
            "valid": True,
            "teams": [{"name": "Alpha", "score": 0}],
            "games": [],
        },
    }
    partial_update = {
        "type": "team-won-series",
        "includesFullState": False,
        "seriesStateDelta": {
            "teams": [{"statePath": [{"name": "Alpha"}], "score": 2}]
        },
    }
    frames = [
        {"events": [{"type": "grid-started-feed"}]},
        {"events": [full_snapshot]},
        {"events": [partial_update]},
    ]
    partial_only_frames = [
        {"events": [{"type": "grid-started-feed"}]},
        {"events": [partial_update]},
    ]

    merged = parse_series_events(frames, series_id="merged")
    ignored = parse_series_events(partial_only_frames, series_id="partial")

    assert merged.final_team_scores == {"Alpha": 2}
    assert ignored.final_team_scores == {}


def test_parse_cloud9_series_2748746(parsed_telemetry):
    telemetry = parsed_telemetry

    assert telemetry.valid is True
    assert telemetry.maps_played
    assert telemetry.final_team_scores
    assert telemetry.kills
    assert any(kill.is_sniper for kill in telemetry.kills) or any(
        tier in {"half_buy", "force_buy", "full_buy"}
        for round_record in telemetry.rounds
        for tier in round_record.economy_tiers.values()
    )
    assert telemetry.ability_casts
    assert all(cast.grid_event_id for cast in telemetry.ability_casts)


def test_minimap_projection_bounds(parsed_telemetry):
    telemetry = parsed_telemetry
    projected = []
    for kill in telemetry.kills:
        if not kill.map_name:
            continue
        for coordinates in (kill.killer_coordinates, kill.victim_coordinates):
            if coordinates is not None:
                projected.append(world_to_minimap(kill.map_name, *coordinates))

    assert projected
    inside = sum(not point.out_of_bounds for point in projected)
    assert inside / len(projected) > 0.95


def test_minimap_transform_refresh_uses_api_values(monkeypatch):
    class FakeResponse:
        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return None

        def read(self):
            return json.dumps(
                {
                    "data": [
                        {
                            "displayName": "Ascent",
                            "xMultiplier": 0.1,
                            "yMultiplier": -0.2,
                            "xScalarToAdd": 0.3,
                            "yScalarToAdd": 0.4,
                            "displayIcon": "https://media.valorant-api.com/maps/test.png",
                        }
                    ]
                }
            ).encode("utf-8")

    monkeypatch.setattr("backend.app.core.minimap.urllib.request.urlopen", lambda *_args, **_kwargs: FakeResponse())
    monkeypatch.setattr("backend.app.core.minimap.MAP_TRANSFORMS", dict(MAP_TRANSFORMS))

    refreshed = refresh_map_transforms()

    assert refreshed["Ascent"]["xMultiplier"] == 0.1
    assert refreshed["Ascent"]["display_image_url"].endswith("test.png")
    assert set(MAP_TRANSFORMS) == {
        "Abyss", "Ascent", "Bind", "Breeze", "Corrode", "Fracture",
        "Haven", "Icebox", "Lotus", "Pearl", "Split", "Sunset",
    }
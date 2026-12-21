import json
import os
import subprocess
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.app.analytics.brief_engine import (
    answer_deterministic_query,
    generate_coach_brief,
    get_round_replay,
)
from backend.app.analytics.operator_profiler import get_operator_profile
from backend.app.analytics.utility_profiler import get_utility_profile
from backend.app.core.telemetry_parser import parse_series_telemetry
from backend.app.core.store import get_store
from backend.app.main import app


@pytest.fixture(scope="module")
def populated_store():
    result = subprocess.run(
        [
            sys.executable,
            "-m",
            "backend.app.cli.ingest",
            "--team",
            "Cloud9",
            "--limit",
            "3",
            "--force",
        ],
        cwd=ROOT,
        env=os.environ.copy(),
        check=True,
        capture_output=True,
        text=True,
    )
    summary = json.loads(result.stdout)
    assert summary["ingested"] == 3
    store = get_store()
    rows = store.fetch_all("SELECT series_id FROM series WHERE is_cloud9 = 1 ORDER BY series_id")
    assert {row["series_id"] for row in rows} >= {"2748746"}
    assert len(rows) >= 3
    return store


def _real_round(store):
    return store.fetch_one(
        """SELECT series_id, map_name, round_number FROM rounds
           WHERE series_id = '2748746' ORDER BY map_name, round_number LIMIT 1"""
    )


def test_cli_ingest_is_idempotent(populated_store):
    result = subprocess.run(
        [sys.executable, "-m", "backend.app.cli.ingest", "--team", "Cloud9", "--limit", "3"],
        cwd=ROOT,
        env=os.environ.copy(),
        check=True,
        capture_output=True,
        text=True,
    )
    assert json.loads(result.stdout)["skipped"] == 3


def test_saved_datagrip_queries_execute(populated_store):
    query_path = ROOT / "data" / "queries" / "coach_scouting_queries.sql"
    statements = [statement.strip() for statement in query_path.read_text(encoding="utf-8").split(";") if statement.strip()]
    assert len(statements) == 4
    with populated_store.connection() as connection:
        for statement in statements:
            assert statement.startswith("--")
            connection.execute(statement).fetchall()


def test_real_parser_team_economy_and_round_clock_fields():
    telemetry = parse_series_telemetry("2748746")
    assert telemetry.valid
    assert any(
        tier != "unknown"
        for round_item in telemetry.rounds
        for tier in round_item.economy_tiers.values()
    )
    assert any(kill.killer_team == "Cloud9" for kill in telemetry.kills)
    assert any(kill.victim_team == "Cloud9" for kill in telemetry.kills)
    assert all(cast.team is not None for cast in telemetry.ability_casts)
    assert all(cast.side in {"attack", "defense"} for cast in telemetry.ability_casts)
    observed_clocks = [cast.clock_seconds for cast in telemetry.ability_casts if cast.clock_seconds is not None]
    assert observed_clocks
    assert all(0.0 <= value <= 100.0 for value in observed_clocks)


def test_operator_profiler_returns_real_rigorous_cloud9_data(populated_store):
    profile = get_operator_profile("Cloud9", store=populated_store)
    assert profile["sample_rounds"] > 0
    assert profile["sample_matches"] >= 3
    assert profile["confidence_label"] in {"high", "medium", "low_sample"}
    assert isinstance(profile["single_match_spike"], bool)
    assert profile["small_sample_warning"] is (profile["confidence_label"] == "low_sample")
    assert len(profile["weapon_splits"]) == 3
    assert profile["evidence_rounds"]
    assert populated_store.fetch_one(
        "SELECT COUNT(*) AS count FROM kills WHERE lower(killer_team) = lower('Cloud9')"
    )["count"] > 0
    for cluster in profile["danger_zones"]:
        assert cluster["cluster_rounds"] > 0
        assert "sample_matches" in cluster and "small_sample_warning" in cluster
    for vector in profile["sightline_vectors"]:
        for key in ("killer_u", "killer_v", "victim_u", "victim_v"):
            assert 0.0 <= vector[key] <= 1.0


def test_utility_profiler_preserves_confidence_and_calibrated_points(populated_store):
    profile = get_utility_profile("Cloud9", store=populated_store)
    assert profile["cast_count"] > 0
    assert profile["sample_rounds"] > 0
    assert profile["sample_matches"] >= 3
    assert profile["evidence_rounds"]
    assert set(profile["placement_confidence_counts"]) == {
        "confirmed_placement",
        "cast_origin",
        "aim_inferred",
    }
    assert profile["placement_confidence_counts"]["cast_origin"] > 0
    assert profile["timing_consistency"]["gap_exceeded_metric"]["sample_rounds"] == profile["sample_rounds"]
    assert all("small_sample_warning" in item for item in profile["placement_confidence_metrics"])
    for cluster in profile["spatial_clusters"]:
        assert cluster["cluster_rounds"] > 0
        assert "sample_matches" in cluster and "small_sample_warning" in cluster
    for point in profile["minimap_points"]:
        assert 0.0 <= point["u"] <= 1.0
        assert 0.0 <= point["v"] <= 1.0
        assert point["placement_confidence"] in {
            "confirmed_placement",
            "cast_origin",
            "aim_inferred",
        }
    assert profile["timing_consistency"]["median_round_clock_seconds"] is not None


def test_brief_replay_and_deterministic_query_are_evidence_backed(populated_store):
    brief = generate_coach_brief("Cloud9", "fracture", store=populated_store)
    assert brief["sample_rounds"] > 0
    assert brief["counter_strats"] and 3 <= len(brief["counter_strats"]) <= 5
    assert all(item["invalidation_condition"] for item in brief["counter_strats"])
    assert all("k_over_n_rounds" in item["supporting_stat"] for item in brief["counter_strats"])
    assert any(item["evidence_rounds"] for item in brief["counter_strats"])

    round_ref = _real_round(populated_store)
    replay = get_round_replay(
        round_ref["series_id"], round_ref["map_name"], round_ref["round_number"], store=populated_store
    )
    event_types = [event["type"] for event in replay["timeline"]]
    assert replay["playback"]["fps"] == 60
    assert event_types[0] == "economy_setup"
    assert "round_outcome" in event_types
    assert "ability_cast" in event_types
    assert "kill" in event_types

    answer = answer_deterministic_query(
        "Who is the top Operator player?", "Cloud9", "fracture", store=populated_store
    )
    assert answer["status"] == "answered"
    assert answer["query_type"] == "top_operator_player"
    assert "sample_rounds" in answer and "sample_matches" in answer
    if answer["top_player"]:
        assert answer["evidence_rounds"]
    else:
        assert answer["evidence_rounds"] == []
        assert f"0/{answer['sample_rounds']}" in answer["answer"]
    unsupported = answer_deterministic_query("What will they do next?", "Cloud9", "fracture", store=populated_store)
    assert unsupported["status"] == "unsupported"
    assert unsupported["evidence_rounds"] == []


def test_fastapi_all_endpoints_use_real_data_and_cors(populated_store):
    client = TestClient(app)
    assert client.get("/api/health").status_code == 200

    teams = client.get("/api/teams").json()["teams"]
    assert teams[0] == "Cloud9"
    assert "Cloud9" in teams
    assert client.get("/api/series", params={"team": "Cloud9"}).json()["series"]

    maps = client.get("/api/maps").json()["maps"]
    assert any(item["name"] == "Fracture" and item["display_image_url"] for item in maps)

    operator = client.get("/api/analytics/operator", params={"team": "Cloud9"})
    assert operator.status_code == 200
    assert operator.json()["sample_rounds"] > 0
    utility = client.get("/api/analytics/utility", params={"team": "Cloud9"})
    assert utility.status_code == 200
    assert utility.json()["cast_count"] > 0

    round_ref = _real_round(populated_store)
    replay = client.get(
        f"/api/replay/{round_ref['series_id']}/{round_ref['map_name']}/{round_ref['round_number']}"
    )
    assert replay.status_code == 200
    assert replay.json()["timeline"]
    brief = client.get("/api/brief/Cloud9/fracture")
    assert brief.status_code == 200
    assert brief.json()["counter_strats"]
    answer = client.post(
        "/api/copilot/query",
        json={"question": "early utility on defense", "team": "Cloud9", "map_name": "fracture"},
    )
    assert answer.status_code == 200
    assert answer.json()["query_type"] == "early_utility"
    assert answer.json()["evidence_rounds"]

    cors = client.options(
        "/api/health",
        headers={"Origin": "http://localhost:3000", "Access-Control-Request-Method": "GET"},
    )
    assert cors.headers["access-control-allow-origin"] == "http://localhost:3000"


def test_git_hygiene_excludes_grid_and_sqlite_artifacts():
    tracked = subprocess.run(
        ["git", "ls-files", "-z"], cwd=ROOT, check=True, capture_output=True
    ).stdout.split(b"\0")
    paths = [Path(path.decode("utf-8")) for path in tracked if path]
    prohibited_suffixes = {".zst", ".jsonl", ".parquet", ".sqlite", ".duckdb"}
    leaks = [
        str(path)
        for path in paths
        if path.suffix.casefold() in prohibited_suffixes
        or path.as_posix().startswith(("val/", "val-ability-supplements/", "meta/"))
        or "stl-hackathon-2026-grid-starter" in path.as_posix().casefold()
    ]
    assert leaks == []
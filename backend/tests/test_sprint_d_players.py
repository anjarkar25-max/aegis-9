from __future__ import annotations

import subprocess
from pathlib import Path, PurePosixPath

from fastapi.testclient import TestClient

from backend.app.main import app
from backend.app.analytics.player_scouting import (
    _classify_reel,
    _format_clock,
    _resolve_cast_agent,
    _timing_bucket,
    enrich_player_scouting,
)


client = TestClient(app)
PROJECT_ROOT = Path(__file__).resolve().parents[2]


def test_players_dossier_endpoint() -> None:
    response = client.get("/api/analytics/players?limit=15")
    assert response.status_code == 200
    body = response.json()
    assert body["count"] > 0
    first = body["players"][0]
    for key in ("player", "team", "kills", "deaths", "kd", "radar", "highlight_rounds"):
        assert key in first
    for axis in ("fragging", "sniper", "opening", "utility", "survival"):
        assert 0 <= first["radar"][axis] <= 100


def test_cloud9_player_dossiers_have_tactical_enrichment() -> None:
    response = client.get("/api/analytics/players?team=Cloud9&limit=100")
    assert response.status_code == 200
    by_name = {item["player"].casefold(): item for item in response.json()["players"]}

    for player_name in ("mitch", "oxy", "v1c"):
        assert player_name in by_name
        player = by_name[player_name]
        assert player["team"].casefold() == "cloud9"
        assert player["agent_stats"]
        for stats in player["agent_stats"]:
            for key in (
                "kills", "deaths", "kd", "opening_kills", "sniper_kills",
                "utility_casts_per_round", "rounds_played", "top_map", "observed", "sample",
            ):
                assert key in stats
            assert stats["rounds_played"] >= 0
        assert player["ability_intel"]
        for intel in player["ability_intel"]:
            assert intel["counter_callout"]
            for slot in ("Q", "E", "X"):
                assert 0 <= intel[slot]["early_pct"] <= 100
                assert 0 <= intel[slot]["mid_pct"] <= 100
                assert 0 <= intel[slot]["late_pct"] <= 100
        assert isinstance(player["dna_profile"], dict)
        assert len(player["dna_profile"]["tags"]) == 3
        assert "comfort_map" in player["dna_profile"]
        assert "duel_win_rate" in player["dna_profile"]
        assert "role" in player["dna_profile"]
        assert "is_op_threat" in player["dna_profile"]
        assert set(player["radar_axes"]) == {
            "fragger", "sniper", "opener", "survival", "utility_tempo", "clutch_trade",
        }
        assert all(0 <= score <= 100 for score in player["radar_axes"].values())
        assert player["cinema_reels"]
        for reel in player["cinema_reels"]:
            assert reel["impact_tag"] in {
                "OP MULTI-KILL", "ENTRY FIRST BLOOD", "CLUTCH", "UTIL EXECUTE", "MULTI-KILL",
            }
            assert reel["kill_count"] > 0
            assert "highlight_note" in reel


def test_player_dossier_map_filter_is_applied_to_scouting_evidence() -> None:
    all_players = client.get("/api/analytics/players?team=Cloud9&limit=100").json()["players"]
    map_name = next(
        top_map["map_name"]
        for player in all_players
        for top_map in player["top_maps"]
    )
    filtered = client.get(
        f"/api/analytics/players?team=Cloud9&map_name={map_name}&limit=100"
    )
    assert filtered.status_code == 200
    for player in filtered.json()["players"]:
        assert all(item["map_name"].casefold() == map_name.casefold() for item in player["top_maps"])
        assert all(
            stats["top_map"] is None or stats["top_map"].casefold() == map_name.casefold()
            for stats in player["agent_stats"]
        )


def test_ability_timing_boundaries_and_clock_format() -> None:
    assert _timing_bucket(0) == "early"
    assert _timing_bucket(19.99) == "early"
    assert _timing_bucket(20) == "mid"
    assert _timing_bucket(54.99) == "mid"
    assert _timing_bucket(55) == "late"
    assert _timing_bucket(None) is None
    assert _timing_bucket(-1) is None
    assert _format_clock(44.9) == "00:44"


def test_cast_agent_resolution_requires_unambiguous_metadata() -> None:
    catalog = (
        {
            ("jett", "cloudburst"): {"agent": "Jett", "name": "Cloudburst", "slot": "Grenade"},
            ("astra", "gravitywell"): {"agent": "Astra", "name": "Gravity Well", "slot": "Ability1"},
        },
        {
            "cloudburst": [{"agent": "Jett", "name": "Cloudburst", "slot": "Grenade"}],
            "shared": [
                {"agent": "Jett", "name": "Shared", "slot": "Ability1"},
                {"agent": "Astra", "name": "Shared", "slot": "Ability1"},
            ],
        },
    )
    assert _resolve_cast_agent({"agent": "Jett", "ability_name": "Cloudburst"}, catalog)[0] == "Jett"
    assert _resolve_cast_agent({"agent": None, "ability_name": "Gravity Well"}, catalog)[0] is None
    assert _resolve_cast_agent({"agent": None, "ability_name": "Shared"}, catalog) == (None, None)


def test_sparsely_observed_agent_projection_is_separate_from_observed_totals() -> None:
    class FakeStore:
        def fetch_all(self, sql: str, parameters: tuple = ()) -> list[dict]:
            if "FROM kills" in sql:
                rows = [
                    {
                        "series_id": "s1", "game_id": "g1", "map_name": "Ascent", "round_number": 1,
                        "killer": "target", "victim": "opponent", "weapon_name": "Vandal",
                        "is_sniper": 0, "is_opening_duel": 1, "clock_seconds": 18,
                    }
                ]
                rows.extend(
                    {
                        "series_id": "s2", "game_id": "g2", "map_name": "Ascent", "round_number": index,
                        "killer": "corpus-player", "victim": "opponent", "weapon_name": "Vandal",
                        "is_sniper": 0, "is_opening_duel": 0, "clock_seconds": 22,
                    }
                    for index in range(1, 6)
                )
                return rows
            rows = [{
                "series_id": "s1", "game_id": "g1", "map_name": "Ascent", "round_number": 1,
                "player": "target", "agent": "Jett", "ability_name": "Updraft", "clock_seconds": 10,
                "gap_exceeded": 0, "placement_confidence": "cast_origin",
            }]
            rows.extend(
                {
                    "series_id": "s2", "game_id": "g2", "map_name": "Ascent", "round_number": index,
                    "player": "corpus-player", "agent": "Jett", "ability_name": "Updraft", "clock_seconds": 10,
                    "gap_exceeded": 0, "placement_confidence": "cast_origin",
                }
                for index in range(1, 6)
            )
            return rows

    player = {"player": "target", "primary_agent": "Jett"}
    enriched = enrich_player_scouting([player], FakeStore())[0]  # type: ignore[arg-type]
    jett = enriched["agent_stats"][0]
    assert jett["projection"]["applied"] is True
    assert jett["observed"]["kills"] == 1
    assert jett["kills"] >= jett["observed"]["kills"]
    assert jett["sample"]["rounds"] == 1
    assert jett["sample"]["small_sample_warning"] is True


def test_reel_classifier_uses_only_supported_evidence() -> None:
    assert _classify_reel(2, 2, False, 0) == "OP MULTI-KILL"
    assert _classify_reel(1, 0, True, 0) == "ENTRY FIRST BLOOD"
    assert _classify_reel(1, 0, False, 1) == "UTIL EXECUTE"
    assert _classify_reel(2, 0, False, 0) == "MULTI-KILL"
    assert _classify_reel(1, 0, False, 0) is None


def test_git_hygiene_has_no_tracked_grid_payloads() -> None:
    completed = subprocess.run(
        ["git", "ls-files", "-z"],
        cwd=PROJECT_ROOT,
        check=True,
        capture_output=True,
    )
    tracked = [PurePosixPath(path.decode("utf-8")) for path in completed.stdout.split(b"\0") if path]
    violations = [
        str(path)
        for path in tracked
        if path.suffix.casefold() in {".zst", ".jsonl"}
        or "val" in {part.casefold() for part in path.parts}
        or "val-ability-supplements" in {part.casefold() for part in path.parts}
        or ("meta" in {part.casefold() for part in path.parts} and path.suffix.casefold() == ".csv")
    ]
    assert violations == []

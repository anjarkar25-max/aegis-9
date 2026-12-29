from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend.app import main
from backend.app.core.store import Store


@pytest.fixture
def timeout_store(tmp_path: Path) -> Store:
    store = Store(tmp_path / "timeout-fixture.sqlite")
    with store.connection() as connection:
        connection.execute(
            """INSERT INTO series (series_id, teams, ingested_at)
               VALUES ('timeout-fixture', 'Cloud9 vs MIBR', '2026-01-01T00:00:00Z')"""
        )
        for round_number in (1, 2, 3):
            connection.execute(
                """INSERT INTO rounds (
                       round_id, series_id, game_id, map_name, round_number,
                       attacking_team, defending_team
                   ) VALUES (?, 'timeout-fixture', 'game-1', 'Lotus', ?, 'Cloud9', 'MIBR')""",
                (f"timeout-round-{round_number}", round_number),
            )
        for index, (round_number, killer, weapon, clock) in enumerate(
            (
                (1, "MIBR-Sniper", "Operator", 31.0),
                (1, "MIBR-Sniper", "Operator", 42.0),
                (2, "MIBR-Fragger", "Vandal", 22.0),
            ),
            start=1,
        ):
            connection.execute(
                """INSERT INTO kills (
                       kill_id, grid_event_id, series_id, game_id, map_name, round_number,
                       killer, victim, killer_team, victim_team, weapon_name, is_sniper,
                       is_opening_duel, clock_seconds, killer_u, killer_v
                   ) VALUES (?, ?, 'timeout-fixture', 'game-1', 'Lotus', ?, ?, 'victim',
                             'MIBR', 'Cloud9', ?, ?, 0, ?, 0.62, 0.41)""",
                (
                    f"timeout-kill-{index}", f"grid-kill-{index}", round_number, killer,
                    weapon, int(weapon == "Operator"), clock,
                ),
            )
        for index, (clock, gap_exceeded) in enumerate(
            ((8.0, 0), (12.0, 0), (33.0, 0), (37.0, 0), (99.0, 1)), start=1
        ):
            connection.execute(
                """INSERT INTO ability_casts (
                       cast_id, grid_event_id, series_id, game_id, map_name, round_number,
                       team, player, ability_name, placement_confidence, clock_seconds, gap_exceeded
                   ) VALUES (?, ?, 'timeout-fixture', 'game-1', 'Lotus', 1,
                             'MIBR', 'MIBR-Sniper', 'Flash', 'cast_origin', ?, ?)""",
                (f"timeout-cast-{index}", f"grid-cast-{index}", clock, gap_exceeded),
            )
    return store


def test_timeout_brief_uses_normalized_team_and_map_evidence(
    monkeypatch: pytest.MonkeyPatch, timeout_store: Store
) -> None:
    monkeypatch.setattr(main, "get_store", lambda: timeout_store)
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)

    response = TestClient(main.app).post(
        "/api/timeout/brief",
        json={"team": "Cloud9 (1)", "opponent": "MIBR (1)", "map_name": "LOTUS (1)"},
    )

    assert response.status_code == 200
    brief = response.json()
    assert brief["team"] == "Cloud9"
    assert brief["opponent"] == "MIBR"
    assert brief["map_name"] == "LOTUS"
    assert brief["op_carrier"] == "MIBR-Sniper"
    assert brief["top_weapon"] == "Operator"
    assert brief["op_kills"] == 2
    assert brief["opp_rounds"] == 3
    assert brief["team_rounds"] == 3
    assert brief["lull_window"] == "00:12->00:33s"
    assert brief["lull_duration"] == 21
    assert brief["indexed_utility_corpus"] == 5
    assert brief["timed_utility_casts"] == 4
    assert brief["gap_exceeded_utility_casts"] == 1
    assert brief["smoke_u"] == pytest.approx(0.62)
    assert brief["smoke_v"] == pytest.approx(0.41)
    assert brief["engine"] == "SQLITE ZERO-HALLUCINATION ENGINE"
    assert "MIBR-Sniper" in brief["igl_script"]
    assert "indexed rounds" in brief["igl_script"]
    assert "trade through" in brief["igl_script"]
    assert "not proof of cooldown" not in brief["igl_script"]
    assert "no win-rate projection" not in " ".join(brief["steps"]).lower()


def test_timeout_brief_handles_all_solo_and_unmatched_opponent_without_inventing_data(
    monkeypatch: pytest.MonkeyPatch, timeout_store: Store
) -> None:
    monkeypatch.setattr(main, "get_store", lambda: timeout_store)
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)

    response = TestClient(main.app).post(
        "/api/timeout/brief",
        json={"team": "ALL", "opponent": "SOLO", "map_name": "ALL"},
    )

    assert response.status_code == 200
    brief = response.json()
    assert brief["team"] == "ALL"
    assert brief["opponent"] == "SOLO"
    assert brief["map_name"] == "ALL"
    assert brief["op_carrier"] is None
    assert brief["top_weapon"] is None
    assert brief["op_kills"] == 0
    assert brief["opp_rounds"] == 0
    assert brief["smoke_u"] is None
    assert brief["smoke_v"] is None
    assert brief["lull_window"] is None
    assert brief["indexed_utility_corpus"] == 0
    assert "no indexed threat" in brief["igl_script"].lower()
    assert "trade the entry together" in brief["igl_script"]

    unmatched = TestClient(main.app).post(
        "/api/timeout/brief",
        json={"team": "Cloud9", "opponent": "NO SUCH TEAM", "map_name": "Lotus"},
    )
    assert unmatched.status_code == 200
    assert unmatched.json()["op_carrier"] is None

    wrong_map = TestClient(main.app).post(
        "/api/timeout/brief",
        json={"team": "Cloud9", "opponent": "MIBR", "map_name": "Breeze (1)"},
    )
    assert wrong_map.status_code == 200
    assert wrong_map.json()["op_carrier"] is None
    assert wrong_map.json()["opp_rounds"] == 0
    assert wrong_map.json()["lull_window"] is None


def test_provenance_uses_configured_store_and_reports_real_ttl_cache(
    monkeypatch: pytest.MonkeyPatch, timeout_store: Store
) -> None:
    monkeypatch.setattr(main, "get_store", lambda: timeout_store)
    main._AEGIS_PROVENANCE_CACHE.clear()

    client = TestClient(main.app)
    first = client.get("/api/provenance")
    second = client.get("/api/provenance")

    assert first.status_code == second.status_code == 200
    initial = first.json()
    cached = second.json()
    assert initial["counts"]["kills"] == 3
    assert initial["counts"]["ability_casts"] == 5
    assert initial["sqlite_cache_hit"] is False
    assert cached["sqlite_cache_hit"] is True
    assert cached["sqlite_cache_age_ms"] >= 0
    assert initial["sqlite_refresh_ms"] >= 0
    assert cached["response_ms"] >= 0
    assert "baseline_raw_ms" not in cached
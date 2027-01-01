from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend.app import main
from backend.app.analytics import ai_coach
from backend.app.analytics.claim_verifier import verify_tactical_claims
from backend.app.core.store import Store


@pytest.fixture
def claim_truth() -> dict:
    return {
        "allowed_players": {"MIBR-Sniper", "Cloud9Ace"},
        "all_known_players": {"MIBR-Sniper", "Cloud9Ace", "WrongTeamPro"},
        "allowed_weapons": {"Operator", "Vandal"},
        "allowed_zones": {"A Main"},
        "verified_numbers": {
            "op_kills": 5,
            "total_kills": 8,
            "opp_rounds": 12,
            "lull_duration": 21,
            "opening_win_rate_pct": 57,
            "smoke_coord": "72,28",
        },
        "verified_number_sources": {
            "op_kills": "SQLite kills · scoped top weapon kills",
            "opp_rounds": "SQLite rounds · scoped opponent rounds",
            "lull_duration": "SQLite ability_casts · observed timed gap seconds",
            "opening_win_rate_pct": "SQLite kills · opening win rate",
            "smoke_coord": "SQLite kills · killer_u/killer_v",
        },
        "evidence_rounds_count": 4,
        "scope_label": "Cloud9 vs MIBR · Ascent",
    }


@pytest.fixture
def claim_store(tmp_path: Path) -> Store:
    store = Store(tmp_path / "claim-verifier.sqlite")
    with store.connection() as connection:
        connection.execute(
            """INSERT INTO series (series_id, teams, event, scheduled_start, ingested_at)
               VALUES ('claim-series', 'Cloud9 vs MIBR', 'Synthetic VCT', '2026-03-01T00:00:00Z', '2026-03-02T00:00:00Z')"""
        )
        for round_number in (1, 2, 3):
            connection.execute(
                """INSERT INTO rounds (
                       round_id, series_id, game_id, map_name, round_number,
                       attacking_team, defending_team, winner
                   ) VALUES (?, 'claim-series', 'claim-game', 'Ascent', ?, 'Cloud9', 'MIBR', 'Cloud9')""",
                (f"claim-round-{round_number}", round_number),
            )
        for index, (round_number, weapon, clock) in enumerate(
            ((1, "Operator", 15.0), (1, "Operator", 33.0), (2, "Vandal", 45.0)),
            start=1,
        ):
            connection.execute(
                """INSERT INTO kills (
                       kill_id, grid_event_id, series_id, game_id, map_name, round_number,
                       killer, victim, killer_team, victim_team, weapon_name, is_sniper,
                       is_opening_duel, economy_tier, clock_seconds, killer_u, killer_v,
                       victim_u, victim_v
                   ) VALUES (?, ?, 'claim-series', 'claim-game', 'Ascent', ?,
                             'MIBR-Sniper', ?, 'MIBR', 'Cloud9', ?, ?, 0,
                             'full', ?, 0.62, 0.41, 0.54, 0.45)""",
                (
                    f"claim-kill-{index}", f"claim-grid-kill-{index}", round_number,
                    f"Cloud9Ace{index}", weapon, int(weapon == "Operator"), clock,
                ),
            )
        for index, clock in enumerate((8.0, 33.0), start=1):
            connection.execute(
                """INSERT INTO ability_casts (
                       cast_id, grid_event_id, series_id, game_id, map_name, round_number,
                       team, side, player, agent, ability_name, placement_confidence,
                       clock_seconds, gap_exceeded
                   ) VALUES (?, ?, 'claim-series', 'claim-game', 'Ascent', 1,
                             'MIBR', 'defense', 'MIBR-Sniper', 'Jett', 'Tailwind',
                             'cast_origin', ?, 0)""",
                (f"claim-cast-{index}", f"claim-grid-cast-{index}", clock),
            )
    return store


def test_grounded_player_weapon_stats_and_coordinate_are_verified(claim_truth: dict) -> None:
    audit = verify_tactical_claims(
        "MIBR-Sniper recorded 5 Operator kills across 12 rounds at 72,28. Cloud9Ace posted 57% opening win rate and a 21s gap.",
        claim_truth,
    )

    assert audit["status"] == "verified"
    assert audit["stripped_count"] == 0
    assert audit["verified_count"] >= 7
    assert audit["sanitized_text"].startswith("MIBR-Sniper")
    assert all(claim["source"].startswith("SQLite") for claim in audit["claims"])


def test_wrong_team_and_unindexed_pro_names_are_removed(claim_truth: dict) -> None:
    audit = verify_tactical_claims(
        "TenZ led 47 Operator kills for this opponent. MIBR-Sniper recorded 5 Operator kills.",
        claim_truth,
    )

    assert audit["status"] == "sanitized"
    assert audit["stripped_count"] >= 2
    assert "TenZ" not in audit["sanitized_text"]
    assert "47 Operator kills" not in audit["sanitized_text"]
    assert "MIBR-Sniper recorded 5 Operator kills" in audit["sanitized_text"]


def test_unindexed_weapon_and_inflated_kills_are_stripped(claim_truth: dict) -> None:
    claim_truth["allowed_weapons"] = {"Vandal"}
    audit = verify_tactical_claims("MIBR-Sniper has 47 Operator kills.", claim_truth)

    assert audit["status"] == "sanitized"
    assert audit["stripped_count"] == 2
    assert audit["sanitized_text"] == "Ungrounded tactical details were removed; no verified statement remains."
    assert {claim["category"] for claim in audit["claims"]} == {"player", "weapon", "stat"}


def test_coordinate_validation_preserves_valid_and_removes_fabricated_pair(claim_truth: dict) -> None:
    audit = verify_tactical_claims("Smoke the recorded origin at (72, 28). Then rotate to 99,99.", claim_truth)

    assert audit["status"] == "sanitized"
    assert audit["verified_count"] == 1
    assert audit["stripped_count"] == 1
    assert audit["sanitized_text"] == "Smoke the recorded origin at (72, 28)."


def test_extra_texts_are_audited_and_sanitized(claim_truth: dict) -> None:
    audit = verify_tactical_claims("5 Operator kills are indexed.", claim_truth, ["Use the Vandal.", "TenZ has 99 kills."])

    assert audit["sanitized_extra_texts"][0] == "Use the Vandal."
    assert "TenZ" not in audit["sanitized_extra_texts"][1]
    assert audit["stripped_count"] == 2


def test_timeout_endpoint_attaches_verified_audit(
    monkeypatch: pytest.MonkeyPatch, claim_store: Store
) -> None:
    monkeypatch.setattr(main, "get_store", lambda: claim_store)
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)

    response = TestClient(main.app).post(
        "/api/timeout/brief",
        json={"team": "Cloud9", "opponent": "MIBR", "map_name": "Ascent"},
    )

    assert response.status_code == 200
    body = response.json()
    assert body["op_carrier"] == "MIBR-Sniper"
    assert body["verification"]["scope_label"] == "Cloud9 vs MIBR · Ascent"
    assert body["verification"]["evidence_rounds_count"] == len(body["evidence_rounds"])
    assert body["verification"]["stripped_count"] == 0


def test_ai_coach_endpoint_attaches_verified_audit_without_breaking_fields(
    monkeypatch: pytest.MonkeyPatch, claim_store: Store
) -> None:
    monkeypatch.setattr(main, "get_store", lambda: claim_store)
    monkeypatch.setattr(ai_coach, "_call_gemini_json", lambda *_args, **_kwargs: (None, None))

    response = TestClient(main.app).post(
        "/api/ai/coach",
        json={"question": "Who is the best operator?", "team": "MIBR", "map_name": "Ascent"},
    )

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "answered"
    assert body["grounded"] is True
    assert isinstance(body["headline"], str)
    assert isinstance(body["answer"], str)
    assert isinstance(body["bullets"], list)
    assert isinstance(body["evidence_rounds"], list)
    assert body["verification"]["status"] in {"verified", "no_claims"}
    assert body["verification"]["stripped_count"] == 0


def test_ai_coach_sanitizes_mocked_generated_hallucinations(
    monkeypatch: pytest.MonkeyPatch, claim_store: Store
) -> None:
    monkeypatch.setattr(main, "get_store", lambda: claim_store)
    monkeypatch.setattr(
        ai_coach,
        "_call_gemini_json",
        lambda *_args, **_kwargs: (
            {
                "headline": "TenZ owns the map",
                "answer": "TenZ recorded 47 Operator kills.",
                "bullets": ["Use the Operator now."],
                "voice_summary": "TenZ has 47 Operator kills.",
            },
            "gemini-2.5-flash",
        ),
    )

    response = TestClient(main.app).post(
        "/api/ai/coach",
        json={"question": "Who is the best operator?", "team": "MIBR", "map_name": "Ascent"},
    )

    assert response.status_code == 200
    body = response.json()
    assert body["verification"]["status"] == "sanitized"
    assert body["verification"]["stripped_count"] >= 5
    assert "TenZ" not in body["headline"]
    assert "TenZ" not in body["answer"]
    assert "47 Operator kills" not in body["answer"]
    assert all("TenZ" not in bullet for bullet in body["bullets"])
    assert "TenZ" not in body["voice_summary"]
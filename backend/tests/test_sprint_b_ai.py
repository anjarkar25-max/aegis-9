from __future__ import annotations

from fastapi.testclient import TestClient

from backend.app.main import app


client = TestClient(app)


def test_ai_coach_handles_typo_operator_query() -> None:
    response = client.post(
        "/api/ai/coach",
        json={"question": "who is the best oprator", "team": "Cloud9", "map_name": "Ascent"},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "answered"
    assert body["grounded"] is True
    assert "headline" in body and body["answer"]
    assert isinstance(body["bullets"], list)


def test_ai_coach_matchup_query_and_empty_map_guard() -> None:
    resp = client.get("/api/analytics/matchup?attack_team=Cloud9&defense_team=G2+Esports&map_name=Abyss")
    assert resp.status_code == 200
    body = resp.json()
    if body["defense_sample"]["rounds"] == 0:
        assert body["exploit_lanes"] == []
        assert body["collision_zones"] == []


def test_ai_coach_filtered_attack_force_matchup() -> None:
    response = client.post(
        "/api/ai/coach",
        json={
            "question": "How to crack Cloud9 on Lotus?",
            "team": "2GAME eSports",
            "opponent_team": "Cloud9",
            "map_name": "Lotus",
            "side": "attack",
            "economy_tier": "force",
        },
    )
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "answered"
    assert body["grounded"] is True

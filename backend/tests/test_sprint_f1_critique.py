from __future__ import annotations

from fastapi.testclient import TestClient

from backend.app.main import app


client = TestClient(app)


def test_critique_strat_returns_score_and_counter_utility() -> None:
    response = client.post(
        "/api/ai/critique-strat",
        json={
            "team": "Cloud9",
            "map_name": "Ascent",
            "side": "all",
            "stamps": [{"kind": "smoke", "u": 0.5, "v": 0.45, "color": "#00AEEF"}],
            "strokes": [
                {"tool": "arrow", "color": "#00AEEF", "points": [{"u": 0.5, "v": 0.8}, {"u": 0.35, "v": 0.35}]}
            ],
        },
    )
    assert response.status_code == 200
    body = response.json()
    assert 0 <= body["score"] <= 100
    assert body["grade"] in {"S", "A", "B", "C"}
    assert isinstance(body["recommended_utility"], list)

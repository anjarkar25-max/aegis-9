from __future__ import annotations

from fastapi.testclient import TestClient

from backend.app.main import app


client = TestClient(app)


def test_critique_strat_endpoint() -> None:
    response = client.post(
        "/api/ai/critique-strat",
        json={
            "team": "Cloud9",
            "map_name": "Ascent",
            "stamps": [{"kind": "smoke", "u": 0.48, "v": 0.42}],
            "strokes": [{"tool": "arrow", "color": "#00AEEF", "points": [{"u": 0.5, "v": 0.8}, {"u": 0.3, "v": 0.35}]}],
            "smoke_blocked_count": 4,
            "total_sniper_lanes": 10,
        },
    )
    assert response.status_code == 200
    body = response.json()
    assert body["grounded"] is True
    assert 0 <= body["score"] <= 100
    assert body["grade"] in {"S", "A", "B", "C"}
    assert isinstance(body["strengths"], list) and len(body["strengths"]) > 0
    assert isinstance(body["recommended_stamps"], list)

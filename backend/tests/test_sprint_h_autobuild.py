from __future__ import annotations

from fastapi.testclient import TestClient

from backend.app.main import app


client = TestClient(app)


def test_auto_build_counter_strat() -> None:
    response = client.post(
        "/api/playbooks/auto-build",
        json={
            "team": "Cloud9",
            "opponent_team": "G2 Esports",
            "map_name": "Ascent",
            "side": "attack",
        },
    )
    assert response.status_code == 200
    body = response.json()
    assert len(body["payload"]["tokens"]) == 10
    assert len(body["payload"]["triggers"]) >= 2
    assert "Cloud9" in body["name"]

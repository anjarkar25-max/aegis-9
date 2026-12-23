from __future__ import annotations

from fastapi.testclient import TestClient

from backend.app.main import app


client = TestClient(app)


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

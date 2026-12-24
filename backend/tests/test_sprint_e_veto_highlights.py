from __future__ import annotations

from fastapi.testclient import TestClient

from backend.app.main import app


client = TestClient(app)


def test_veto_matrix_endpoint() -> None:
    response = client.get("/api/analytics/veto?team_a=Cloud9&team_b=G2+Esports")
    assert response.status_code == 200
    body = response.json()
    assert body["map_count"] > 0
    first = body["maps"][0]
    for key in ("map_name", "team_a", "team_b", "edge_score", "recommendation_tag"):
        assert key in first


def test_highlights_vault_endpoint() -> None:
    response = client.get("/api/analytics/highlights?limit=20")
    assert response.status_code == 200
    body = response.json()
    assert body["counts"]["all"] > 0
    assert len(body["highlights"]) > 0
    first = body["highlights"][0]
    for key in ("badge", "title", "series_id", "map_name", "round_number", "featured_player"):
        assert key in first

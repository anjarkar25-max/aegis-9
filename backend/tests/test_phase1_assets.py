from __future__ import annotations

from fastapi.testclient import TestClient

from backend.app.main import app


client = TestClient(app)


def test_riot_assets_endpoint_shape() -> None:
    response = client.get("/api/assets")
    assert response.status_code == 200
    assert "X-Process-Time-Ms" in response.headers
    body = response.json()
    for key in ("ready", "counts", "agents", "abilities", "weapons", "maps"):
        assert key in body

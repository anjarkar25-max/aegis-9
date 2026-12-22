from __future__ import annotations

from fastapi.testclient import TestClient

from backend.app.core.callouts import resolve_callout
from backend.app.main import app


client = TestClient(app)


def test_callout_resolution_returns_valid_sector() -> None:
    resolved = resolve_callout("Ascent", 0.2414, 0.2197)
    assert resolved["callout"]
    assert resolved["site"] in {"A", "B", "C", "Mid", "Other"}


def test_featured_matchups_and_collision_matrix() -> None:
    featured = client.get("/api/matchups/featured", params={"limit": 5})
    assert featured.status_code == 200
    assert "X-Process-Time-Ms" in featured.headers
    matchups = featured.json()["matchups"]
    assert isinstance(matchups, list)

    if matchups:
        top = matchups[0]
        atk, dfn, map_name = top["attack_team"], top["defense_team"], top["map_name"]
    else:
        atk, dfn, map_name = "Cloud9", "G2 Esports", "Lotus"

    response = client.get(
        "/api/analytics/matchup",
        params={"attack_team": atk, "defense_team": dfn, "map_name": map_name},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["attack_team"] == atk
    assert body["defense_team"] == dfn
    assert "head_to_head" in body
    assert isinstance(body["collision_zones"], list)
    assert isinstance(body["exploit_lanes"], list)
    assert len(body["win_rate_swings"]) == 3
    assert len(body["strike_windows"]) == 7


def test_matchup_validation_guards() -> None:
    same_team = client.get(
        "/api/analytics/matchup",
        params={"attack_team": "Cloud9", "defense_team": "Cloud9", "map_name": "Ascent"},
    )
    assert same_team.status_code == 422

    bad_econ = client.get(
        "/api/analytics/matchup",
        params={
            "attack_team": "Cloud9",
            "defense_team": "G2 Esports",
            "map_name": "Ascent",
            "economy_tier": "invalid_buy",
        },
    )
    assert bad_econ.status_code == 422
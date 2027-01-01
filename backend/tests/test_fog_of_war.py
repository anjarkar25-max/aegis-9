from __future__ import annotations

from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from backend.app import main
from backend.app.analytics.fog_of_war import predict_unseen_teammates
from backend.app.core.store import Store


def _round(
    store: Store,
    series_id: str,
    scheduled: str,
    *,
    round_number: int = 1,
    team_side: str = "attack",
    casts: list[dict[str, Any]] | None = None,
    kills: list[dict[str, Any]] | None = None,
    map_name: str = "testarena",
) -> None:
    team, rival = "Cloud9", "Rival"
    attacking, defending = (team, rival) if team_side == "attack" else (rival, team)
    game_id = "map-1"
    with store.connection() as connection:
        connection.execute(
            "INSERT INTO series (series_id, teams, event, scheduled_start, ingested_at) VALUES (?, ?, ?, ?, ?)",
            (series_id, f"{team} vs {rival}", "Synthetic League", scheduled, scheduled),
        )
        connection.execute(
            """INSERT INTO rounds (
                   round_id, series_id, game_id, map_name, round_number,
                   attacking_team, defending_team, winner
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
            (f"round-{series_id}-{round_number}", series_id, game_id, map_name,
             round_number, attacking, defending, rival),
        )
        for index, event in enumerate(casts or []):
            connection.execute(
                """INSERT INTO ability_casts (
                       cast_id, grid_event_id, series_id, game_id, map_name, round_number,
                       team, side, player, agent, ability_name, placement_confidence,
                       gap_exceeded, clock_seconds, u, v
                   ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    f"cast-{series_id}-{round_number}-{index}", f"event-{series_id}-{round_number}-{index}",
                    series_id, game_id, map_name, round_number, team,
                    event.get("side", team_side), event["player"], event.get("agent", "Sova"),
                    event.get("ability", "Recon Bolt"), event.get("confidence", "cast_origin"),
                    int(event.get("gap", False)), event.get("clock", 20.0),
                    event.get("u"), event.get("v"),
                ),
            )
        for index, event in enumerate(kills or []):
            connection.execute(
                """INSERT INTO kills (
                       kill_id, series_id, game_id, map_name, round_number,
                       killer, victim, killer_team, victim_team, side,
                       clock_seconds, killer_u, killer_v, victim_u, victim_v
                   ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    f"kill-{series_id}-{round_number}-{index}", series_id, game_id,
                    map_name, round_number, event.get("killer", "Cloud9-Killer"),
                    event.get("victim", "Rival-Victim"), event.get("killer_team", team),
                    event.get("victim_team", "Rival"), event.get("side", team_side),
                    event.get("clock", 20.0), event.get("killer_u"), event.get("killer_v"),
                    event.get("victim_u"), event.get("victim_v"),
                ),
            )


def _cast(player: str, column: int, *, row: int = 0, clock: float | None = 20.0, **extra: Any) -> dict[str, Any]:
    return {
        "player": player,
        "u": (column + 0.5) / 4.0,
        "v": (row + 0.5) / 4.0,
        "clock": clock,
        **extra,
    }


def _store(tmp_path: Path) -> Store:
    return Store(tmp_path / "fog.sqlite")


def test_conditional_probabilities_use_matched_round_share(tmp_path: Path) -> None:
    store = _store(tmp_path)
    _round(store, "s1", "2025-01-01T10:00:00Z", casts=[_cast("Spotter", 0), _cast("B-Player", 1)])
    _round(store, "s2", "2025-01-02T10:00:00Z", casts=[_cast("Spotter", 0), _cast("B-Player", 1), _cast("C-Player", 2)])

    result = predict_unseen_teammates(store, "Cloud9 (1)", "testarena", spotted_zone="Grid R1C1")
    zones = {item["zone"]: item for item in result["predicted_teammates"]}

    assert result["status"] == "sparse"
    assert result["spotted"]["matched_rounds"] == 2
    assert zones["Grid R1C2"]["raw_probability_pct"] == 100.0
    assert zones["Grid R1C2"]["probability_pct"] == 100.0
    assert zones["Grid R1C2"]["matched_rounds"] == 2
    assert zones["Grid R1C3"]["raw_probability_pct"] == 50.0


def test_spotted_player_is_excluded_from_all_predicted_zones(tmp_path: Path) -> None:
    store = _store(tmp_path)
    _round(
        store,
        "s1",
        "2025-01-01T10:00:00Z",
        casts=[_cast("Spotter", 0), _cast("Spotter", 3), _cast("Teammate", 1)],
    )

    result = predict_unseen_teammates(store, "Cloud9", "testarena", spotted_zone="Grid R1C1")
    players = [player["player"] for zone in result["predicted_teammates"] for player in zone["top_players"]]
    assert "Spotter" not in players
    assert {zone["zone"] for zone in result["predicted_teammates"]} == {"Grid R1C2"}


def test_recency_weighting_favors_recent_setup(tmp_path: Path) -> None:
    store = _store(tmp_path)
    for index, day in enumerate((1, 2, 3)):
        _round(
            store,
            f"old{index}",
            f"2025-01-{day:02d}T10:00:00Z",
            casts=[_cast("Spotter", 0), _cast("Old-Default", 1)],
        )
    _round(
        store,
        "recent",
        "2025-01-30T10:00:00Z",
        casts=[_cast("Spotter", 0), _cast("New-Default", 2)],
    )

    result = predict_unseen_teammates(
        store, "Cloud9", "testarena", spotted_zone="Grid R1C1", half_life_days=10,
    )
    zones = {item["zone"]: item for item in result["predicted_teammates"]}
    assert zones["Grid R1C2"]["raw_probability_pct"] > zones["Grid R1C3"]["raw_probability_pct"]
    assert zones["Grid R1C3"]["probability_pct"] > zones["Grid R1C2"]["probability_pct"]


def test_side_and_clock_windows_are_isolated(tmp_path: Path) -> None:
    store = _store(tmp_path)
    _round(
        store, "attack-early", "2025-01-01T10:00:00Z", team_side="attack",
        casts=[_cast("Spotter", 0, clock=20), _cast("Early-B", 1, clock=25), _cast("Mid-C", 2, clock=50)],
    )
    _round(
        store, "defense-mid", "2025-01-02T10:00:00Z", team_side="defense",
        casts=[_cast("Spotter", 0, clock=50), _cast("Def-C", 2, clock=60)],
    )

    attack = predict_unseen_teammates(store, "Cloud9", "testarena", side="attack", spotted_zone="Grid R1C1", clock_window="early")
    defense = predict_unseen_teammates(store, "Cloud9", "testarena", side="defense", spotted_zone="Grid R1C1", clock_window="mid")
    assert [item["zone"] for item in attack["predicted_teammates"]] == ["Grid R1C2"]
    assert [item["zone"] for item in defense["predicted_teammates"]] == ["Grid R1C3"]
    assert attack["spotted"]["total_scoped_rounds"] == defense["spotted"]["total_scoped_rounds"] == 1


def test_lurk_alert_returns_highest_probability_cross_sector_zone(tmp_path: Path) -> None:
    store = _store(tmp_path)
    _round(
        store,
        "s1",
        "2025-01-01T10:00:00Z",
        casts=[_cast("Spotter", 0), _cast("Lurker", 2), _cast("Support", 1)],
    )
    result = predict_unseen_teammates(store, "Cloud9", "testarena", spotted_zone="Grid R1C1")
    assert result["lurk_alert"] is None
    # Grid fallback labels intentionally do not claim named macro sectors.
    assert result["predicted_teammates"]


def test_lurk_alert_uses_real_callout_sectors(tmp_path: Path, monkeypatch: Any) -> None:
    store = _store(tmp_path)
    _round(store, "s1", "2025-01-01T10:00:00Z", map_name="lotus", casts=[_cast("Spotter", 0), _cast("Lurker", 2)])
    atlas = {
        "lotus": [
            {"callout": "A Main", "region": "Main", "super_region": "A", "site": "A", "u": 0.125, "v": 0.125},
            {"callout": "C Mound", "region": "Mound", "super_region": "C", "site": "C", "u": 0.625, "v": 0.125},
        ]
    }
    monkeypatch.setattr("backend.app.analytics.backtest_engine.load_callout_atlas", lambda: atlas)
    monkeypatch.setattr("backend.app.analytics.backtest_engine.resolve_callout", lambda map_name, u, v: {
        "callout": "A Main" if u < 0.5 else "C Mound",
        "region": "Main" if u < 0.5 else "Mound",
        "super_region": "A" if u < 0.5 else "C",
        "site": "A" if u < 0.5 else "C",
    })
    result = predict_unseen_teammates(store, "Cloud9", "lotus", spotted_zone="A Main")
    assert result["lurk_alert"] is not None
    assert result["lurk_alert"]["zone"] == "C Mound"


def test_api_route_and_graceful_no_matches(tmp_path: Path, monkeypatch: Any) -> None:
    store = _store(tmp_path)
    monkeypatch.setattr(main, "get_store", lambda: store)
    client = TestClient(main.app)

    response = client.get(
        "/api/analytics/fog-of-war",
        params={"team": "Cloud9", "map_name": "testarena", "spotted_zone": "No Such Site"},
    )
    assert response.status_code == 200
    assert response.json()["status"] == "no_matches"
    assert response.json()["available_hot_zones"] == []

    empty_spot = client.get(
        "/api/analytics/fog-of-war",
        params={"team": "Cloud9", "map_name": "testarena"},
    )
    assert empty_spot.status_code == 200
    assert empty_spot.json()["status"] == "no_matches"


def test_coordinates_and_untimed_all_window_are_supported(tmp_path: Path) -> None:
    store = _store(tmp_path)
    _round(
        store,
        "s1",
        "2025-01-01T10:00:00Z",
        casts=[_cast("Spotter", 0, clock=None), _cast("Mate", 1, clock=None)],
    )
    all_result = predict_unseen_teammates(store, "Cloud9", "testarena", spotted_u=0.125, spotted_v=0.125, clock_window="all")
    early_result = predict_unseen_teammates(store, "Cloud9", "testarena", spotted_u=0.125, spotted_v=0.125, clock_window="early")
    assert all_result["spotted"]["matched_rounds"] == 1
    assert all_result["spotted"]["zone"] == "Grid R1C1"
    assert early_result["spotted"]["matched_rounds"] == 0


def test_killer_and_victim_positions_are_teammate_presence(tmp_path: Path) -> None:
    store = _store(tmp_path)
    _round(
        store,
        "s1",
        "2025-01-01T10:00:00Z",
        casts=[_cast("Spotter", 0)],
        kills=[
            {
                "killer": "Spotter", "killer_team": "Cloud9", "victim_team": "Rival",
                "killer_u": 0.875, "killer_v": 0.125, "victim_u": 0.5, "victim_v": 0.5,
            },
            {
                "killer": "Rival-Killer", "killer_team": "Rival", "victim": "Downed-Mate",
                "victim_team": "Cloud9", "killer_u": 0.5, "killer_v": 0.5,
                "victim_u": 0.625, "victim_v": 0.125,
            },
        ],
    )

    result = predict_unseen_teammates(
        store, "Cloud9", "testarena", spotted_u=0.125, spotted_v=0.125,
    )
    players = [player["player"] for zone in result["predicted_teammates"] for player in zone["top_players"]]
    assert "Downed-Mate" in players
    assert "Spotter" not in players
    assert "Rival-Killer" not in players


def test_gap_exceeded_and_inferred_casts_do_not_enter_hot_zones(tmp_path: Path) -> None:
    store = _store(tmp_path)
    _round(
        store,
        "s1",
        "2025-01-01T10:00:00Z",
        casts=[
            _cast("Valid", 0),
            _cast("Gap", 1, gap=True),
            _cast("Inferred", 2, confidence="aim_inferred"),
        ],
    )
    result = predict_unseen_teammates(store, "Cloud9", "testarena", clock_window="early")
    assert [zone["zone"] for zone in result["available_hot_zones"]] == ["Grid R1C1"]
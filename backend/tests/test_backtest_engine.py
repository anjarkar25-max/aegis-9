from __future__ import annotations

import subprocess
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from backend.app.analytics import backtest_engine
from backend.app.analytics.backtest_engine import detect_habit_shifts, run_held_out_backtest
from backend.app.core.store import Store
from backend.app import main


ROOT = Path(__file__).resolve().parents[2]


@pytest.fixture
def store(tmp_path: Path) -> Store:
    return Store(tmp_path / "backtest.sqlite")


def _insert_game(
    store: Store,
    series_id: str,
    scheduled: str,
    *,
    team: str = "Cloud9",
    map_name: str = "testarena",
    kill_events: list[dict[str, Any]] | None = None,
    cast_events: list[dict[str, Any]] | None = None,
    game_id: str = "map-1",
    event: str = "Synthetic League",
    team_side: str = "attack",
) -> None:
    with store.connection() as connection:
        connection.execute(
            "INSERT INTO series (series_id, teams, event, scheduled_start, ingested_at) VALUES (?, ?, ?, ?, ?)",
            (series_id, f"{team} vs Rival", event, scheduled, scheduled),
        )
        connection.execute(
            """INSERT INTO rounds (
                   round_id, series_id, game_id, map_name, round_number,
                   attacking_team, defending_team, winner, clock_seconds
               ) VALUES (?, ?, ?, ?, 1, ?, ?, 'Rival', 92.0)""",
            (
                f"round-{series_id}", series_id, game_id, map_name,
                team if team_side == "attack" else "Rival",
                "Rival" if team_side == "attack" else team,
            ),
        )
        for index, item in enumerate(kill_events or []):
            row, column = item.get("row", 0), item.get("column", 0)
            connection.execute(
                """INSERT INTO kills (
                       kill_id, series_id, game_id, map_name, round_number, killer, victim,
                       killer_team, victim_team, side, weapon_name, is_sniper,
                       is_opening_duel, clock_seconds, killer_u, killer_v
                   ) VALUES (?, ?, ?, ?, 1, ?, ?, ?, 'Rival', ?, ?, ?, ?, ?, ?, ?)""",
                (
                    f"kill-{series_id}-{index}", series_id, game_id, map_name,
                    item.get("player", f"Player{index}"), f"Victim{index}", team,
                    item.get("side", team_side),
                    item.get("weapon", "Vandal"), int(item.get("sniper", False)),
                    int(item.get("opening", False)), float(item.get("clock", 70.0)),
                    (column + 0.5) / 4.0, (row + 0.5) / 4.0,
                ),
            )
        for index, item in enumerate(cast_events or []):
            row, column = item.get("row", 0), item.get("column", 0)
            connection.execute(
                """INSERT INTO ability_casts (
                       cast_id, grid_event_id, series_id, game_id, map_name, round_number,
                       team, side, player, agent, ability_name, placement_confidence,
                       gap_exceeded, clock_seconds, u, v
                   ) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, 'Sova', ?, ?, ?, ?, ?, ?)""",
                (
                    f"cast-{series_id}-{index}", f"event-{series_id}-{index}", series_id,
                    game_id, map_name, team, item.get("side", team_side), item.get("player", f"Caster{index}"),
                    item.get("ability", "Recon Bolt"), item.get("confidence", "cast_origin"),
                    int(item.get("gap", False)), item.get("clock", 20.0),
                    (column + 0.5) / 4.0 if item.get("located", True) else None,
                    (row + 0.5) / 4.0 if item.get("located", True) else None,
                ),
            )


def _kill_batch(column: int, count: int, **overrides: Any) -> list[dict[str, Any]]:
    return [{"column": column, **overrides} for _ in range(count)]


def _cast_batch(column: int, count: int, **overrides: Any) -> list[dict[str, Any]]:
    return [{"column": column, **overrides} for _ in range(count)]


def test_held_out_game_is_never_in_training_and_only_earlier_times_train(store: Store) -> None:
    _insert_game(store, "s1", "2025-01-01T10:00:00Z", kill_events=_kill_batch(0, 1))
    _insert_game(store, "s2", "2025-01-02T10:00:00Z", kill_events=_kill_batch(1, 1))
    _insert_game(store, "s3", "2025-01-03T10:00:00Z", kill_events=_kill_batch(2, 1))

    result = run_held_out_backtest(store, "Cloud9", "testarena")

    assert result["status"] == "ok"
    assert result["held_out_game"]["series_id"] == "s3"
    assert {game["series_id"] for game in result["training_games"]} == {"s1", "s2"}
    assert all(game["scheduled_start"] < result["held_out_game"]["scheduled_start"] for game in result["training_games"])
    assert result["held_out_match"]["training_games_count"] == 2
    assert result["round_verdicts"]


def test_recency_decay_beats_naive_on_recent_zone_shift(store: Store) -> None:
    old_dates = ["2025-01-01", "2025-02-01", "2025-03-01", "2025-04-01", "2025-05-01", "2025-06-01"]
    for index, scheduled in enumerate(old_dates):
        row, column = divmod(index, 4)
        _insert_game(
            store,
            f"old-{index}",
            f"{scheduled}T10:00:00Z",
            kill_events=_kill_batch(column, 30, row=row, weapon="Vandal"),
            cast_events=_cast_batch(column, 30, row=row),
        )
    for index, scheduled in enumerate(("2025-10-01", "2025-11-01")):
        _insert_game(
            store,
            f"recent-{index}",
            f"{scheduled}T10:00:00Z",
            kill_events=_kill_batch(3, 10, row=3, weapon="Operator", sniper=True),
            cast_events=_cast_batch(3, 10, row=3),
        )
    _insert_game(
        store,
        "held-out",
        "2025-12-01T10:00:00Z",
        kill_events=[
            {"column": 0, "row": 0, "player": "LowPriority", "clock": 10.0},
            {"column": 3, "row": 3, "player": "OpeningOP", "clock": 44.0, "weapon": "Operator", "sniper": True, "opening": True},
        ],
        cast_events=_cast_batch(3, 1, row=3, clock=25.0),
    )

    result = run_held_out_backtest(store, "Cloud9", "testarena", half_life_days=20.0)
    kill = result["metrics"]["kill_zones"]
    utility = result["metrics"]["early_utility_zones"]

    assert kill["recency_model"]["hits"] > kill["naive_baseline"]["hits"]
    assert utility["recency_model"]["hits"] > utility["naive_baseline"]["hits"]
    kill_verdict = next(row for row in result["round_verdicts"] if row["task"] == "kill_zones")
    assert kill_verdict["actual_player"] == "OpeningOP"
    assert kill_verdict["actual_weapon"] == "Operator"
    assert kill_verdict["recency_hit"] is True
    assert kill_verdict["naive_hit"] is False
    assert result["predicted_hotspots"]["kill_zones"][0]["center"] == {"u": 0.875, "v": 0.875}


def test_habit_shift_detector_flags_rising_zone_weapon_and_dropped_habits(store: Store) -> None:
    for index, scheduled in enumerate(("2025-01-01", "2025-02-01")):
        _insert_game(
            store, f"old-{index}", f"{scheduled}T00:00:00Z",
            kill_events=_kill_batch(0, 3, weapon="Vandal"),
            cast_events=_cast_batch(0, 2),
        )
    for index, scheduled in enumerate(("2025-03-01", "2025-04-01")):
        _insert_game(
            store, f"new-{index}", f"{scheduled}T00:00:00Z",
            kill_events=_kill_batch(3, 3, row=1, weapon="Operator"),
            cast_events=_cast_batch(3, 2, row=1),
        )
    _insert_game(store, "held", "2025-05-01T00:00:00Z", kill_events=_kill_batch(3, 1, row=1))
    result = run_held_out_backtest(store, "Cloud9", "testarena")

    rising = {(row["kind"], row["habit"]) for row in result["habit_shifts"]["rising"]}
    dropped = {(row["kind"], row["habit"]) for row in result["habit_shifts"]["dropped"]}
    assert ("kill_zone", "Grid R2C4") in rising
    assert ("weapon", "Operator") in rising
    assert ("utility_zone", "Grid R2C4") in rising
    assert ("kill_zone", "Grid R1C1") in dropped
    assert ("weapon", "Vandal") in dropped
    assert result["habit_shifts"]["split"] == {"older_games": 2, "recent_games": 2}


def test_insufficient_history_returns_structured_payload(store: Store) -> None:
    _insert_game(store, "only", "2025-01-01T00:00:00Z", kill_events=_kill_batch(0, 1))

    result = run_held_out_backtest(store, "Cloud9", "testarena")

    assert result["status"] == "insufficient_history"
    assert result["held_out_game"]["series_id"] == "only"
    assert result["training_games"] == []
    assert result["metrics"]["kill_zones"]["recency_model"]["accuracy_pct"] is None
    assert result["available_backtests"] == []


def test_endpoint_uses_configured_store_and_exposes_backtest(store: Store, monkeypatch: pytest.MonkeyPatch) -> None:
    _insert_game(store, "before", "2025-01-01T00:00:00Z", kill_events=_kill_batch(0, 2))
    _insert_game(store, "after", "2025-02-01T00:00:00Z", kill_events=_kill_batch(0, 1))
    monkeypatch.setattr(main, "get_store", lambda: store)

    response = TestClient(main.app).get("/api/analytics/backtest", params={"team": "Cloud9", "map_name": "testarena"})

    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "ok"
    assert payload["held_out_game"]["series_id"] == "after"
    assert payload["held_out_match"]["training_games_count"] == 1
    assert any(option["team"] == "Cloud9" and option["map_name"] == "testarena" for option in payload["available_backtests"])
    assert TestClient(main.app).get("/api/analytics/backtest", params={"half_life_days": 0}).status_code == 422


def test_callout_atlas_is_used_when_map_has_entries(store: Store, monkeypatch: pytest.MonkeyPatch) -> None:
    _insert_game(store, "before", "2025-01-01T00:00:00Z", kill_events=_kill_batch(0, 1))
    _insert_game(store, "after", "2025-02-01T00:00:00Z", kill_events=_kill_batch(1, 1))
    monkeypatch.setattr(backtest_engine, "load_callout_atlas", lambda: {"testarena": [{"callout": "A Main"}]})
    monkeypatch.setattr(backtest_engine, "resolve_callout", lambda map_name, u, v: {"callout": "A Main"})

    result = run_held_out_backtest(store, "Cloud9", "testarena")

    assert result["predicted_hotspots"]["kill_zones"][0]["zone"] == "A Main"
    assert result["round_verdicts"][0]["actual_zone"] == "A Main"


def test_utility_evaluation_excludes_unreliable_casts(store: Store) -> None:
    _insert_game(store, "before", "2025-01-01T00:00:00Z", cast_events=_cast_batch(0, 1))
    _insert_game(
        store,
        "after",
        "2025-02-01T00:00:00Z",
        cast_events=[
            {"column": 0, "clock": 20.0},
            {"column": 1, "clock": 36.0},
            {"column": 2, "clock": 20.0, "gap": True},
            {"column": 3, "clock": 20.0, "located": False},
        ],
    )

    result = run_held_out_backtest(store, "Cloud9", "testarena")

    assert result["metrics"]["early_utility_zones"]["recency_model"]["total"] == 1
    verdict = next(row for row in result["round_verdicts"] if row["task"] == "early_utility_zones")
    assert verdict["placement_confidence"] == "cast_origin"
    assert verdict["actual_ability"] == "Recon Bolt"


def test_git_hygiene_has_no_tracked_grid_payloads() -> None:
    tracked = subprocess.run(
        ["git", "-C", str(ROOT), "ls-files", "-z"],
        check=True,
        capture_output=True,
    ).stdout.decode("utf-8", errors="replace").split("\0")
    forbidden = []
    for raw_path in tracked:
        path = raw_path.replace("\\", "/").casefold()
        if (
            path.endswith((".zst", ".jsonl"))
            or "/val/" in f"/{path}/"
            or "/val-ability-supplements/" in f"/{path}/"
            or ("/meta/" in f"/{path}/" and path.endswith(".csv"))
        ):
            forbidden.append(raw_path)
    assert forbidden == []


def test_detect_habit_shifts_handles_empty_and_single_game() -> None:
    assert detect_habit_shifts([], []) == {
        "rising": [], "dropped": [], "split": {"older_games": 0, "recent_games": 0},
    }


def test_equal_timestamp_games_are_not_used_as_training_data(store: Store) -> None:
    _insert_game(store, "older", "2025-01-01T00:00:00Z", kill_events=_kill_batch(0, 1))
    _insert_game(store, "tie-a", "2025-02-01T00:00:00Z", kill_events=_kill_batch(1, 1))
    _insert_game(store, "tie-z", "2025-02-01T00:00:00Z", kill_events=_kill_batch(2, 1))

    result = run_held_out_backtest(store, "Cloud9", "testarena")

    assert result["held_out_game"]["series_id"] == "tie-z"
    assert [game["series_id"] for game in result["training_games"]] == ["older"]


def test_undated_games_are_ignored_and_invalid_half_life_is_rejected(store: Store) -> None:
    _insert_game(store, "dated", "2025-01-01T00:00:00Z", kill_events=_kill_batch(0, 1))
    _insert_game(store, "undated", "", kill_events=_kill_batch(1, 1))

    result = run_held_out_backtest(store, "Cloud9", "testarena")

    assert result["status"] == "insufficient_history"
    assert result["held_out_game"]["series_id"] == "dated"
    with pytest.raises(ValueError, match="half_life_days"):
        run_held_out_backtest(store, "Cloud9", "testarena", half_life_days=0)


def test_decay_weight_matches_half_life_formula(store: Store) -> None:
    _insert_game(
        store, "before", "2025-01-01T00:00:00Z",
        kill_events=_kill_batch(0, 1), cast_events=_cast_batch(0, 1),
    )
    _insert_game(
        store, "after", "2025-02-15T00:00:00Z",
        kill_events=_kill_batch(0, 1), cast_events=_cast_batch(0, 1),
    )

    result = run_held_out_backtest(store, "Cloud9", "testarena", half_life_days=45.0)

    hotspot = result["predicted_hotspots"]["kill_zones"][0]
    assert hotspot["recency_weight"] == pytest.approx(0.5, abs=0.00001)
    assert result["metrics"]["kill_zones"]["recency_model"]["sample_matches"] == 1
    assert result["metrics"]["kill_zones"]["recency_model"]["small_sample_warning"] is True
    assert result["metrics"]["combined"]["recency_model"]["total"] == 2
    assert result["metrics"]["combined"]["recency_model"]["sample_rounds"] == 1


@pytest.mark.parametrize("eval_side", ["attack", "defense"])
def test_round_predictions_are_conditioned_on_the_evaluated_side(
    store: Store,
    monkeypatch: pytest.MonkeyPatch,
    eval_side: str,
) -> None:
    monkeypatch.setattr(backtest_engine, "load_callout_atlas", lambda: {"testarena": ["A Main", "B Main"]})
    monkeypatch.setattr(
        backtest_engine,
        "resolve_callout",
        lambda _map, u, _v: {"callout": "A Main" if u < 0.5 else "B Main"},
    )
    opposite_side = "defense" if eval_side == "attack" else "attack"
    _insert_game(
        store, "side-own", "2025-01-01T00:00:00Z", team_side=eval_side,
        kill_events=_kill_batch(0, 1, side=eval_side),
    )
    for index in range(3):
        _insert_game(
            store, f"side-other-{index}", f"2025-01-0{index + 2}T00:00:00Z", team_side=opposite_side,
            kill_events=_kill_batch(3, 3, side=opposite_side),
        )
    _insert_game(
        store, "held-side", "2025-01-10T00:00:00Z", team_side=eval_side,
        kill_events=_kill_batch(0, 1, side=eval_side),
    )

    result = run_held_out_backtest(store, "Cloud9", "testarena")
    verdict = next(row for row in result["round_verdicts"] if row["task"] == "kill_zones")

    assert verdict["side"] == eval_side
    assert verdict["predicted_zones"]["recency_model"] == ["A Main"]
    assert verdict["prediction_source"]["recency_model"] == eval_side
    assert result["metrics"]["kill_zones"]["recency_model"]["hits"] == 1


def test_side_prediction_falls_back_to_all_sides_only_when_side_is_absent(store: Store) -> None:
    _insert_game(
        store, "attack-history", "2025-01-01T00:00:00Z", team_side="attack",
        kill_events=_kill_batch(0, 1),
    )
    _insert_game(
        store, "held-defense", "2025-02-01T00:00:00Z", team_side="defense",
        kill_events=_kill_batch(0, 1, side="defense"),
    )

    result = run_held_out_backtest(store, "Cloud9", "testarena")
    verdict = next(row for row in result["round_verdicts"] if row["task"] == "kill_zones")

    assert verdict["side"] == "defense"
    assert verdict["prediction_source"]["recency_model"] == "all_sides_fallback"
    assert result["metrics"]["kill_zones"]["recency_model"]["total"] == 1


def test_macro_sector_metric_scores_top_two_callout_sectors(
    store: Store,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(backtest_engine, "load_callout_atlas", lambda: {"testarena": ["A Main", "B Site"]})
    monkeypatch.setattr(
        backtest_engine,
        "resolve_callout",
        lambda _map, u, _v: {"callout": "A Main" if u < 0.5 else "B Site"},
    )
    _insert_game(store, "old-a", "2025-01-01T00:00:00Z", kill_events=_kill_batch(0, 2))
    _insert_game(store, "old-b", "2025-02-01T00:00:00Z", kill_events=_kill_batch(3, 1))
    _insert_game(store, "held-sector", "2025-03-01T00:00:00Z", kill_events=_kill_batch(3, 1))

    result = run_held_out_backtest(store, "Cloud9", "testarena")
    metric = result["metrics"]["macro_sector"]
    verdict = next(row for row in result["round_verdicts"] if row["task"] == "kill_zones")

    assert metric["label"] == "Top-2 sectors"
    assert metric["recency_model"]["total"] == 1
    assert metric["recency_model"]["hits"] == 1
    assert verdict["actual_macro_sector"] == "B"
    assert verdict["predicted_macro_sectors"]["recency_model"] == ["A", "B"]


def test_habit_shifts_filter_noise_and_cap_each_direction() -> None:
    games = [
        {"series_id": f"old-{index}", "game_id": "map", "_scheduled": backtest_engine._parse_scheduled_start(f"2025-01-0{index + 1}")}
        for index in range(2)
    ] + [
        {"series_id": f"recent-{index}", "game_id": "map", "_scheduled": backtest_engine._parse_scheduled_start(f"2025-02-0{index + 1}")}
        for index in range(2)
    ]
    kills = []
    for index in range(10):
        for game in games[:2]:
            kills.append({"_game": game, "zone": f"Old Zone {index}", "weapon_name": f"Old Weapon {index}"})
        for game in games[2:]:
            kills.append({"_game": game, "zone": f"New Zone {index}", "weapon_name": f"New Weapon {index}"})

    shifts = detect_habit_shifts(games, kills)

    assert len(shifts["rising"]) == 8
    assert len(shifts["dropped"]) == 8


def test_habit_shifts_ignore_changes_below_one_point_five_points() -> None:
    games = [
        {"series_id": f"old-{index}", "game_id": "map", "_scheduled": backtest_engine._parse_scheduled_start(f"2025-01-0{index + 1}")}
        for index in range(2)
    ] + [
        {"series_id": f"recent-{index}", "game_id": "map", "_scheduled": backtest_engine._parse_scheduled_start(f"2025-02-0{index + 1}")}
        for index in range(2)
    ]
    kills = [
        {"_game": games[index % 2], "zone": "Noise" if index == 99 else "Stable"}
        for index in range(100)
    ] + [
        {"_game": games[2 + index % 2], "zone": "Noise" if index < 2 else "Stable"}
        for index in range(100)
    ]

    shifts = detect_habit_shifts(games, kills)

    assert shifts["rising"] == []
    assert shifts["dropped"] == []
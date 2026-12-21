from __future__ import annotations

from copy import deepcopy
from datetime import datetime
from pathlib import Path
from typing import Any, Iterable, Literal

from pydantic import BaseModel, Field

from backend.app.core.config import settings
from backend.app.core.grid_stream import load_ability_supplements, read_jsonl_zst


class MapResult(BaseModel):
    name: str
    sequence_number: int | None = None
    team_scores: dict[str, int] = Field(default_factory=dict)


class RoundTelemetry(BaseModel):
    game_id: str | None = None
    round_number: int
    map_name: str
    attacking_team: str | None = None
    defending_team: str | None = None
    economy_tiers: dict[str, str] = Field(default_factory=dict)
    winner: str | None = None
    clock: str | None = None
    started_at: str | None = None


class KillEvent(BaseModel):
    grid_event_id: str | None = None
    occurred_at: str | None = None
    game_id: str | None = None
    map_name: str | None = None
    round_number: int | None = None
    killer: str
    victim: str
    killer_team: str | None = None
    victim_team: str | None = None
    weapon_name: str | None = None
    is_sniper: bool = False
    is_opening_duel: bool = False
    clock_seconds: float | None = None
    killer_coordinates: tuple[float, float] | None = None
    victim_coordinates: tuple[float, float] | None = None


class AbilityCastEvent(BaseModel):
    grid_event_id: str
    occurred_at: str | None = None
    game_id: str | None = None
    map_name: str | None = None
    ability_name: str
    agent: str | None = None
    player: str
    team: str | None = None
    side: str | None = None
    round_number: int | None = None
    clock_seconds: float | None = None
    cast_position: tuple[float, float] | None = None
    cast_position_3d: dict[str, float] | None = None
    aim_vector: dict[str, float] | None = None
    orientation: dict[str, float] | None = None
    interpolated_metadata: dict[str, Any] = Field(default_factory=dict)
    gap_exceeded: bool = False
    placement_confidence: Literal[
        "confirmed_placement", "cast_origin", "aim_inferred"
    ]


class SeriesTelemetry(BaseModel):
    series_id: str
    valid: bool = False
    session_count: int = 0
    maps_played: list[str] = Field(default_factory=list)
    map_results: list[MapResult] = Field(default_factory=list)
    final_team_scores: dict[str, int] = Field(default_factory=dict)
    rounds: list[RoundTelemetry] = Field(default_factory=list)
    kills: list[KillEvent] = Field(default_factory=list)
    ability_casts: list[AbilityCastEvent] = Field(default_factory=list)


def _resource(event: dict[str, Any], key: str) -> dict[str, Any]:
    resource = event.get(key)
    return resource if isinstance(resource, dict) else {}


def _resource_state(event: dict[str, Any], key: str) -> dict[str, Any]:
    resource = _resource(event, key)
    state = resource.get("state")
    return state if isinstance(state, dict) else {}


def _explicit_session_valid(frame: dict[str, Any], event: dict[str, Any]) -> bool | None:
    for container in (frame, event):
        value = container.get("session_valid")
        if isinstance(value, bool):
            return value
    return None


def _valid_event_sessions(
    frames: Iterable[dict[str, Any]],
) -> list[list[tuple[dict[str, Any], str | None]]]:
    sessions: list[list[tuple[dict[str, Any], str | None]]] = []
    current: list[tuple[dict[str, Any], str | None]] | None = None
    feed_valid = True
    series_valid = True

    def finish() -> None:
        nonlocal current
        if current and feed_valid and series_valid:
            sessions.append(current)
        current = None

    for frame in frames:
        if not isinstance(frame, dict):
            continue
        frame_time = frame.get("occurredAt") or frame.get("occurred_at")
        frame_events = frame.get("events")
        if not isinstance(frame_events, list):
            frame_events = [frame]

        for event in frame_events:
            if not isinstance(event, dict):
                continue
            event_type = str(event.get("type", ""))
            if event_type == "grid-started-feed":
                finish()
                current = []
                feed_valid = _explicit_session_valid(frame, event) is not False
                series_valid = True
                continue
            if current is None:
                current = []
                feed_valid = True
                series_valid = True

            if event_type in {"grid-ended-feed", "grid-sampled-feed"}:
                continue
            if event_type == "grid-invalidated-series":
                series_valid = False
                continue
            if event_type == "grid-validated-series":
                series_valid = True
                continue

            if _explicit_session_valid(frame, event) is False:
                continue

            state = event.get("seriesState")
            if isinstance(state, dict) and isinstance(state.get("valid"), bool):
                series_valid = state["valid"]
            if feed_valid and series_valid:
                current.append((event, str(frame_time) if frame_time is not None else None))

    finish()
    return sessions


def _event_type(event: dict[str, Any]) -> str:
    return str(event.get("type", ""))


def _rollback_original_type(event_type: str) -> str | None:
    if "-!" not in event_type:
        return None
    prefix, suffix = event_type.split("-!", maxsplit=1)
    return f"{prefix}-{suffix}"


def _resource_matches(left: dict[str, Any], right: dict[str, Any], key: str) -> bool:
    left_resource, right_resource = _resource(left, key), _resource(right, key)
    left_type, right_type = left_resource.get("type"), right_resource.get("type")
    left_id, right_id = left_resource.get("id"), right_resource.get("id")
    if left_type is not None and right_type is not None and left_type != right_type:
        return False
    return left_id is None or right_id is None or left_id == right_id


def _rollback_reference_ids(value: Any) -> set[str]:
    reference_names = {
        "rollbackof", "reverts", "revertedid", "revertedeventid", "undoes",
        "originaleventid", "causedeventid",
    }
    references: set[str] = set()
    if isinstance(value, dict):
        for key, child in value.items():
            if key.casefold() in reference_names and child is not None:
                references.add(str(child))
            else:
                references.update(_rollback_reference_ids(child))
    elif isinstance(value, list):
        for child in value:
            references.update(_rollback_reference_ids(child))
    return references


def _active_events(
    session: list[tuple[dict[str, Any], str | None]],
) -> list[tuple[dict[str, Any], str | None]]:
    inactive: set[int] = set()
    rolled_back_starts: list[tuple[int, str]] = []

    for index, (event, _) in enumerate(session):
        original_type = _rollback_original_type(_event_type(event))
        if original_type is None:
            continue
        references = _rollback_reference_ids(event)
        match = None
        for prior_index in range(index - 1, -1, -1):
            prior, _ = session[prior_index]
            if prior_index in inactive or _event_type(prior) != original_type:
                continue
            if references and str(prior.get("id")) not in references:
                continue
            if not _resource_matches(prior, event, "actor"):
                continue
            if not _resource_matches(prior, event, "target"):
                continue
            match = prior_index
            break
        if match is None:
            continue
        inactive.add(match)
        if original_type in {"series-started-game", "game-started-round"}:
            rolled_back_starts.append((match, original_type))

    for start_index, start_type in rolled_back_starts:
        boundary_types = {"series-started-game"}
        if start_type == "game-started-round":
            boundary_types.add("game-started-round")
        end_index = len(session)
        for index in range(start_index + 1, len(session)):
            if _event_type(session[index][0]) in boundary_types:
                end_index = index
                break
        inactive.update(range(start_index, end_index))

    return [entry for index, entry in enumerate(session) if index not in inactive and _rollback_original_type(_event_type(entry[0])) is None]


def _merge_state(current: Any, patch: Any) -> Any:
    if isinstance(patch, dict):
        merged = deepcopy(current) if isinstance(current, dict) else {}
        for key, value in patch.items():
            if key == "statePath":
                continue
            merged[key] = _merge_state(merged.get(key), value)
        return merged
    if isinstance(patch, list):
        if not isinstance(current, list):
            current = []
        if not any(isinstance(item, dict) and "statePath" in item for item in patch):
            return deepcopy(patch)
        merged = deepcopy(current)
        for item in patch:
            if not isinstance(item, dict):
                continue
            selectors = item.get("statePath")
            if not isinstance(selectors, list):
                selectors = []
            match_index = None
            for candidate_index, candidate in enumerate(merged):
                if any(
                    isinstance(selector, dict)
                    and selector
                    and _contains_selector(candidate, selector)
                    for selector in selectors
                ):
                    match_index = candidate_index
                    break
            if match_index is None:
                merged.append(_merge_state({}, item))
            else:
                merged[match_index] = _merge_state(merged[match_index], item)
        return merged
    return deepcopy(patch)


def _contains_selector(value: Any, selector: dict[str, Any]) -> bool:
    if isinstance(value, dict):
        if all(value.get(key) == expected for key, expected in selector.items()):
            return True
        return any(_contains_selector(child, selector) for child in value.values())
    if isinstance(value, list):
        return any(_contains_selector(child, selector) for child in value)
    return False


def _latest_series_state(
    events: Iterable[tuple[dict[str, Any], str | None]],
) -> dict[str, Any] | None:
    state: dict[str, Any] | None = None
    has_full_state = False
    for event, _ in events:
        snapshot = event.get("seriesState")
        if event.get("includesFullState") is True and isinstance(snapshot, dict):
            state = deepcopy(snapshot)
            has_full_state = True
        elif has_full_state:
            if isinstance(snapshot, dict):
                state = _merge_state(state, snapshot)
            delta = event.get("seriesStateDelta")
            if isinstance(delta, dict):
                state = _merge_state(state, delta)
    return state


def _map_name(value: Any) -> str | None:
    if isinstance(value, dict):
        value = value.get("name") or value.get("displayName")
    if value is None:
        return None
    return str(value)


def _game_resource(event: dict[str, Any]) -> dict[str, Any]:
    for key in ("actor", "target"):
        resource = _resource(event, key)
        if resource.get("type") == "game":
            return resource
    return {}


def _game_identifier(event: dict[str, Any], current: str | None) -> str | None:
    game = _game_resource(event)
    return str(game.get("id")) if game.get("id") is not None else current


def _position(value: Any) -> tuple[float, float] | None:
    if not isinstance(value, dict) or value.get("x") is None or value.get("y") is None:
        return None
    try:
        return float(value["x"]), float(value["y"])
    except (TypeError, ValueError):
        return None


def _player_position(resource: dict[str, Any]) -> dict[str, Any] | None:
    state = resource.get("state", {})
    if not isinstance(state, dict):
        return None
    for candidate in (state.get("game"), state.get("round"), state):
        if isinstance(candidate, dict) and isinstance(candidate.get("position"), dict):
            return candidate["position"]
    return None


def _weapon_name(event: dict[str, Any]) -> str | None:
    actor = _resource(event, "actor")
    for source in (actor.get("stateDelta", {}), actor.get("state", {})):
        if not isinstance(source, dict):
            continue
        for scope in ("round", "game", "series"):
            stats = source.get(scope)
            if not isinstance(stats, dict):
                continue
            weapons = stats.get("weaponKills")
            if isinstance(weapons, dict) and weapons:
                active = [name for name, count in weapons.items() if isinstance(count, (int, float)) and count > 0]
                return str(active[0] if active else next(iter(weapons)))
    for key in ("weapon", "weaponName"):
        value = event.get(key)
        if isinstance(value, dict):
            value = value.get("name")
        if value:
            return str(value)
    return None


def _economy_tier(loadout_value: Any) -> str:
    try:
        value = float(loadout_value)
    except (TypeError, ValueError):
        return "unknown"
    if value >= 4500:
        return "full_buy"
    if value >= 3200:
        return "force_buy"
    if value >= 1800:
        return "half_buy"
    return "eco"


def _team_states(game_state: dict[str, Any]) -> list[dict[str, Any]]:
    teams = game_state.get("teams", [])
    return [team for team in teams if isinstance(team, dict)] if isinstance(teams, list) else []


def _clock_text(game_state: dict[str, Any]) -> str | None:
    clock = game_state.get("clock")
    if isinstance(clock, (str, int, float)):
        return str(clock)
    if isinstance(clock, dict):
        for key in ("remaining", "time", "value", "clock"):
            if clock.get(key) is not None:
                return str(clock[key])
        if clock.get("minutes") is not None and clock.get("seconds") is not None:
            return f"{int(clock['minutes']):02d}:{int(clock['seconds']):02d}"
    return None


def _elapsed_seconds(started_at: str | None, occurred_at: str | None) -> float | None:
    if not started_at or not occurred_at:
        return None
    try:
        start = datetime.fromisoformat(started_at.replace("Z", "+00:00"))
        current = datetime.fromisoformat(occurred_at.replace("Z", "+00:00"))
    except (TypeError, ValueError):
        return None
    return max(0.0, (current - start).total_seconds())


def _player_team(resource: dict[str, Any], teams_by_id: dict[str, str]) -> str | None:
    state = resource.get("state", {})
    team_id = state.get("teamId") if isinstance(state, dict) else None
    return teams_by_id.get(str(team_id)) if team_id is not None else None


def _team_loadout_value(team: dict[str, Any]) -> float | None:
    players = team.get("players")
    if isinstance(players, list):
        values = []
        for player in players:
            if not isinstance(player, dict):
                continue
            try:
                values.append(float(player["loadoutValue"]))
            except (KeyError, TypeError, ValueError):
                continue
        if values:
            return sum(values) / len(values)
    game_stats = team.get("game", {})
    if isinstance(game_stats, dict) and game_stats.get("loadoutValue") is not None:
        return game_stats.get("loadoutValue")
    return team.get("loadoutValue")


def _agent_from_state(value: Any, player_id: str | None, player_name: str) -> str | None:
    if isinstance(value, dict):
        candidate_id = value.get("id")
        candidate_name = value.get("name")
        if (player_id is None or candidate_id is None or str(candidate_id) == player_id) and (
            candidate_name is None or str(candidate_name) == player_name
        ):
            for key in ("agent", "agentName", "character"):
                agent = value.get(key)
                if isinstance(agent, dict):
                    agent = agent.get("name") or agent.get("displayName")
                if isinstance(agent, str):
                    return agent
        for child in value.values():
            agent = _agent_from_state(child, player_id, player_name)
            if agent:
                return agent
    elif isinstance(value, list):
        for child in value:
            agent = _agent_from_state(child, player_id, player_name)
            if agent:
                return agent
    return None


def _ability_cast(
    event: dict[str, Any],
    occurred_at: str | None,
    supplement: dict[str, Any],
    game_id: str | None,
    map_name: str | None,
    round_number: int | None,
    series_state: dict[str, Any] | None,
    team: str | None = None,
    side: str | None = None,
    clock_seconds: float | None = None,
) -> AbilityCastEvent | None:
    actor = _resource(event, "actor")
    actor_state = actor.get("state", {})
    if not isinstance(actor_state, dict):
        actor_state = {}
    ability_state = _resource_state(event, "target")
    ability_name = supplement.get("ability") or ability_state.get("name")
    player_name = actor_state.get("name") or actor.get("id")
    if ability_name is None or player_name is None:
        return None

    interpolated = supplement.get("interpolated")
    interpolated = interpolated if isinstance(interpolated, dict) else {}
    interpolated_position = interpolated.get("position")
    player_position = _player_position(actor)
    placement = supplement.get("placement_position") or supplement.get("placement")
    if isinstance(placement, dict) and isinstance(placement.get("position"), dict):
        placement = placement["position"]
    placement_position = _position(placement)
    cast_position_raw = (
        placement
        if placement_position is not None
        else interpolated_position or player_position
    )
    cast_position = _position(cast_position_raw)
    if placement_position is not None:
        cast_position = placement_position
        confidence: Literal["confirmed_placement", "cast_origin", "aim_inferred"] = "confirmed_placement"
    elif cast_position is not None:
        confidence = "cast_origin"
    else:
        confidence = "aim_inferred"

    aim_vector = interpolated.get("view")
    if not isinstance(aim_vector, dict):
        for frame_key in ("frame_after", "frame_before"):
            frame = supplement.get(frame_key)
            if isinstance(frame, dict) and isinstance(frame.get("view"), dict):
                aim_vector = frame["view"]
                break
    aim = {key: float(value) for key, value in aim_vector.items() if isinstance(value, (int, float))} if isinstance(aim_vector, dict) else None
    orientation_value = supplement.get("orientation") or interpolated.get("orientation")
    orientation = (
        {key: float(value) for key, value in orientation_value.items() if isinstance(value, (int, float))}
        if isinstance(orientation_value, dict)
        else None
    )
    position_3d = (
        {key: float(value) for key, value in cast_position_raw.items() if key in {"x", "y", "z"} and isinstance(value, (int, float))}
        if isinstance(cast_position_raw, dict)
        else None
    )
    gap_exceeded = supplement.get("gap_exceeded") is True or supplement.get("quality") == "gap_exceeded"
    for frame_key in ("frame_before", "frame_after", "interpolated"):
        frame = supplement.get(frame_key)
        if isinstance(frame, dict) and frame.get("gap_exceeded") is True:
            gap_exceeded = True

    metadata = {
        key: supplement[key]
        for key in (
            "interpolated", "frame_before", "frame_after", "quality", "gap_exceeded",
            "orientation", "aim_vector",
        )
        if key in supplement
    }
    player_id = str(actor.get("id")) if actor.get("id") is not None else None
    agent = _agent_from_state(series_state, player_id, str(player_name)) if series_state else None
    agent = agent or _agent_from_state(actor_state, player_id, str(player_name))
    agent = agent or (str(supplement["agent"]) if supplement.get("agent") else None)
    return AbilityCastEvent(
        grid_event_id=str(event.get("id", supplement.get("grid_event_id", ""))),
        occurred_at=occurred_at,
        game_id=game_id,
        map_name=map_name,
        ability_name=str(ability_name),
        player=str(player_name),
        team=team,
        side=side,
        round_number=round_number,
        clock_seconds=clock_seconds,
        cast_position=cast_position,
        cast_position_3d=position_3d or None,
        aim_vector=aim,
        orientation=orientation,
        interpolated_metadata=metadata,
        gap_exceeded=gap_exceeded,
        placement_confidence=confidence,
    )


def _read_map_results(state: dict[str, Any] | None) -> tuple[list[MapResult], dict[str, int]]:
    if not isinstance(state, dict):
        return [], {}
    maps: list[MapResult] = []
    for game in state.get("games", []):
        if not isinstance(game, dict) or game.get("started") is False:
            continue
        name = _map_name(game.get("map"))
        if name is None:
            continue
        scores: dict[str, int] = {}
        for team in _team_states(game):
            team_name = team.get("name")
            game_stats = team.get("game", {})
            score = game_stats.get("score") if isinstance(game_stats, dict) else None
            if score is None:
                score = team.get("score")
            if team_name is not None and score is not None:
                try:
                    scores[str(team_name)] = int(score)
                except (TypeError, ValueError):
                    pass
        maps.append(
            MapResult(
                name=name,
                sequence_number=game.get("sequenceNumber"),
                team_scores=scores,
            )
        )

    final_scores: dict[str, int] = {}
    for team in state.get("teams", []):
        if not isinstance(team, dict) or team.get("name") is None or team.get("score") is None:
            continue
        try:
            final_scores[str(team["name"])] = int(team["score"])
        except (TypeError, ValueError):
            continue
    return maps, final_scores


def parse_series_events(
    frames: Iterable[dict[str, Any]],
    supplements: dict[str, dict[str, Any]] | None = None,
    series_id: str | int = "unknown",
) -> SeriesTelemetry:
    """Parse feed events while respecting feed sessions, snapshots, and rollbacks."""
    valid_sessions = _valid_event_sessions(frames)
    supplements = supplements or {}
    rounds: dict[tuple[str | None, int], RoundTelemetry] = {}
    kills: list[KillEvent] = []
    ability_casts: list[AbilityCastEvent] = []
    maps_seen: list[str] = []
    latest_state: dict[str, Any] | None = None

    for session in valid_sessions:
        session_state = _latest_series_state(session)
        if session_state is not None:
            latest_state = session_state
        active = _active_events(session)
        clock_feed_supported = any("gameclock" in _event_type(event).casefold() for event, _ in active)
        current_game_id: str | None = None
        current_map: str | None = None
        current_round_number: int | None = None
        current_round: RoundTelemetry | None = None
        current_round_started_at: str | None = None
        teams_by_id: dict[str, str] = {}
        sides_by_team: dict[str, str] = {}
        rounds_with_kills: set[tuple[str | None, str | None, int | None]] = set()
        live_round_clock = False
        current_round_clock_seconds: float | None = None

        for event, occurred_at in active:
            event_type = _event_type(event)
            game_resource = _game_resource(event)
            game_state = game_resource.get("state", {})
            if not isinstance(game_state, dict):
                game_state = {}
            event_map = _map_name(game_state.get("map"))
            target_state = _resource_state(event, "target")

            for team in _team_states(game_state):
                if team.get("id") is not None and team.get("name") is not None:
                    team_name = str(team["name"])
                    teams_by_id[str(team["id"])] = team_name
                    if team.get("side") is not None:
                        raw_side = str(team["side"]).casefold()
                        sides_by_team[team_name] = {
                            "attacker": "attack",
                            "attack": "attack",
                            "defender": "defense",
                            "defense": "defense",
                        }.get(raw_side, raw_side)

            if "gameclock" in event_type.casefold():
                clock = _resource_state(event, "actor").get("clock")
                if isinstance(clock, dict) and isinstance(clock.get("currentSeconds"), (int, float)):
                    current_seconds = float(clock["currentSeconds"])
                    if clock.get("ticksBackwards") is True and current_seconds >= 100.0:
                        live_round_clock = True
                    if live_round_clock:
                        current_round_clock_seconds = (
                            max(0.0, 100.0 - current_seconds)
                            if clock.get("ticksBackwards") is True
                            else max(0.0, current_seconds)
                        )

            event_clock_seconds = (
                current_round_clock_seconds
                if clock_feed_supported
                else _elapsed_seconds(current_round_started_at, occurred_at)
            )

            if event_type == "series-started-game":
                current_game_id = _game_identifier(event, current_game_id)
                current_round_number = None
                current_round = None
                current_round_started_at = None
                live_round_clock = False
                current_round_clock_seconds = None
                teams_by_id.clear()
                sides_by_team.clear()
                if event_map is not None:
                    current_map = event_map
                    if event_map not in maps_seen:
                        maps_seen.append(event_map)
            elif game_resource:
                event_game_id = _game_identifier(event, current_game_id)
                if event_game_id is not None and event_game_id != current_game_id:
                    current_game_id = event_game_id
                    current_round_number = None
                    current_round = None
                    current_round_started_at = None
                    live_round_clock = False
                    current_round_clock_seconds = None
                    rounds_with_kills.clear()
                if event_map is not None and event_map != current_map:
                    current_map = event_map
                    current_round_number = None
                    current_round = None
                    current_round_started_at = None
                    live_round_clock = False
                    current_round_clock_seconds = None
                    rounds_with_kills.clear()
                elif event_map is not None:
                    current_map = event_map

            if event_type == "game-started-round":
                current_round_started_at = occurred_at
                live_round_clock = False
                current_round_clock_seconds = None
                sequence = target_state.get("sequenceNumber")
                try:
                    current_round_number = int(sequence)
                except (TypeError, ValueError):
                    current_round_number = (current_round_number or 0) + 1
                if current_map is not None and current_map not in maps_seen:
                    maps_seen.append(current_map)
                teams = _team_states(game_state)
                attack_team = next((str(team.get("name")) for team in teams if team.get("side") == "attacker" and team.get("name") is not None), None)
                defense_team = next((str(team.get("name")) for team in teams if team.get("side") == "defender" and team.get("name") is not None), None)
                economy = {}
                for team in teams:
                    team_name = team.get("name")
                    loadout_value = _team_loadout_value(team)
                    if team_name is not None:
                        economy[str(team_name)] = _economy_tier(loadout_value)
                current_round = RoundTelemetry(
                    game_id=current_game_id,
                    round_number=current_round_number,
                    map_name=current_map or "unknown",
                    attacking_team=attack_team,
                    defending_team=defense_team,
                    economy_tiers=economy,
                    clock=_clock_text(game_state),
                    started_at=occurred_at,
                )
                rounds[(current_game_id, current_round_number)] = current_round

            if event_type == "round-ended-freezetime":
                live_round_clock = True
                current_round_clock_seconds = None

            if event_type == "team-won-round":
                round_state = target_state
                sequence = round_state.get("sequenceNumber", current_round_number)
                try:
                    winning_round_number = int(sequence)
                except (TypeError, ValueError):
                    winning_round_number = current_round_number
                if winning_round_number is not None:
                    key = (current_game_id, winning_round_number)
                    current_round = rounds.get(key)
                    if current_round is None:
                        current_round = RoundTelemetry(
                            game_id=current_game_id,
                            round_number=winning_round_number,
                            map_name=current_map or "unknown",
                        )
                        rounds[key] = current_round
                    winner = _resource_state(event, "actor").get("name")
                    current_round.winner = str(winner) if winner is not None else None

            if event_type.startswith("player-") and "killed-player" in event_type:
                killer_resource = _resource(event, "actor")
                victim_resource = _resource(event, "target")
                killer_state = killer_resource.get("state", {})
                victim_state = victim_resource.get("state", {})
                if not isinstance(killer_state, dict):
                    killer_state = {}
                if not isinstance(victim_state, dict):
                    victim_state = {}
                killer = killer_state.get("name") or killer_resource.get("id")
                victim = victim_state.get("name") or victim_resource.get("id")
                if killer is not None and victim is not None:
                    weapon = _weapon_name(event)
                    killer_team = _player_team(killer_resource, teams_by_id)
                    victim_team = _player_team(victim_resource, teams_by_id)
                    round_key = (current_game_id, current_map, current_round_number)
                    opening_duel = current_round_number is not None and round_key not in rounds_with_kills
                    rounds_with_kills.add(round_key)
                    kills.append(
                        KillEvent(
                            grid_event_id=str(event.get("id")) if event.get("id") is not None else None,
                            occurred_at=occurred_at,
                            game_id=current_game_id,
                            map_name=current_map,
                            round_number=current_round_number,
                            killer=str(killer),
                            victim=str(victim),
                            killer_team=killer_team,
                            victim_team=victim_team,
                            weapon_name=weapon,
                            is_sniper=bool(weapon and weapon.casefold() in {"operator", "marshal", "outlaw"}),
                            is_opening_duel=opening_duel,
                            clock_seconds=event_clock_seconds,
                            killer_coordinates=_position(_player_position(killer_resource)),
                            victim_coordinates=_position(_player_position(victim_resource)),
                        )
                    )

            if event_type == "player-used-ability":
                event_id = event.get("id")
                supplement = supplements.get(str(event_id)) if event_id is not None else None
                if supplement and supplement.get("in_grid") is True:
                    cast = _ability_cast(
                        event,
                        occurred_at,
                        supplement,
                        current_game_id,
                        current_map,
                        current_round_number,
                        session_state,
                        team=_player_team(_resource(event, "actor"), teams_by_id),
                        side=sides_by_team.get(
                            _player_team(_resource(event, "actor"), teams_by_id) or ""
                        ),
                        clock_seconds=event_clock_seconds,
                    )
                    if cast is not None:
                        ability_casts.append(cast)

    map_results, final_team_scores = _read_map_results(latest_state)
    for map_result in map_results:
        if map_result.name not in maps_seen:
            maps_seen.append(map_result.name)
    return SeriesTelemetry(
        series_id=str(series_id),
        valid=bool(valid_sessions),
        session_count=len(valid_sessions),
        maps_played=maps_seen,
        map_results=map_results,
        final_team_scores=final_team_scores,
        rounds=list(rounds.values()),
        kills=kills,
        ability_casts=ability_casts,
    )


def parse_series_telemetry(
    series_id: str | int, data_dir: str | Path | None = None
) -> SeriesTelemetry:
    root = Path(data_dir) if data_dir is not None else Path(settings.STL_DATA_DIR)
    frames = read_jsonl_zst(root / "val" / f"events_{series_id}_grid.jsonl.zst")
    supplements = load_ability_supplements(series_id, data_dir=root)
    return parse_series_events(frames, supplements=supplements, series_id=series_id)


def parse_series(series_id: str | int, data_dir: str | Path | None = None) -> SeriesTelemetry:
    return parse_series_telemetry(series_id, data_dir=data_dir)
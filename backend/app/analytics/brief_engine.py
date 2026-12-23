from __future__ import annotations

from datetime import datetime
import re
from typing import Any

from backend.app.analytics.common import (
    evidence_rounds,
    statistical_rigor,
    team_rounds,
)
from backend.app.analytics.operator_profiler import get_operator_profile
from backend.app.analytics.utility_profiler import get_utility_profile
from backend.app.core.callouts import resolve_callout
from backend.app.core.store import Store, get_store


def _parse_iso_ts(value: Any) -> float | None:
    if not value or not isinstance(value, str):
        return None
    raw = value.strip()
    if raw.endswith("Z"):
        raw = raw[:-1] + "+00:00"
    try:
        return datetime.fromisoformat(raw).timestamp()
    except ValueError:
        return None


def get_round_replay(
    series_id: str,
    map_name: str,
    round_number: int,
    store: Store | None = None,
) -> dict[str, Any]:
    store = store or get_store()
    round_row = store.fetch_one(
        """SELECT * FROM rounds WHERE series_id = ? AND lower(map_name) = lower(?)
           AND round_number = ? ORDER BY game_id LIMIT 1""",
        (str(series_id), map_name, round_number),
    )
    if round_row is None:
        raise LookupError("round evidence not found")
    casts = store.fetch_all(
        """SELECT * FROM ability_casts WHERE series_id = ? AND game_id = ?
           AND round_number = ? AND lower(map_name) = lower(?) ORDER BY occurred_at, clock_seconds, cast_id""",
        (str(series_id), round_row["game_id"], round_number, map_name),
    )
    kills = store.fetch_all(
        """SELECT * FROM kills WHERE series_id = ? AND game_id = ?
           AND round_number = ? AND lower(map_name) = lower(?) ORDER BY occurred_at, clock_seconds, kill_id""",
        (str(series_id), round_row["game_id"], round_number, map_name),
    )

    total_events = len(casts) + len(kills)
    raw_clocks = [
        float(row["clock_seconds"])
        for row in (*casts, *kills)
        if row.get("clock_seconds") is not None
    ]
    nonzero_clocks = [c for c in raw_clocks if c > 0.5]
    has_valid_clocks = (
        total_events > 0
        and len(nonzero_clocks) >= max(1, int(total_events * 0.7))
        and (len(nonzero_clocks) == 1 or (max(nonzero_clocks) - min(nonzero_clocks)) >= 2.0)
    )

    event_timestamps = [
        ts for ts in (_parse_iso_ts(row.get("occurred_at")) for row in (*casts, *kills))
        if ts is not None
    ]
    base_ts: float | None = None
    if not has_valid_clocks and len(event_timestamps) >= max(1, int(total_events * 0.7)):
        first_event_ts = min(event_timestamps)
        last_event_ts = max(event_timestamps)
        if (last_event_ts - first_event_ts) >= 2.0:
            base_ts = first_event_ts - 2.0

    def _event_clock(row: dict[str, Any]) -> float:
        if has_valid_clocks and row.get("clock_seconds") is not None:
            return round(float(row["clock_seconds"]), 2)
        if base_ts is not None:
            ts = _parse_iso_ts(row.get("occurred_at"))
            if ts is not None:
                return round(max(0.5, ts - base_ts), 2)
        return round(float(row["clock_seconds"]), 2) if row.get("clock_seconds") is not None else 0.0

    timeline: list[dict[str, Any]] = [{
        "type": "economy_setup",
        "clock_seconds": 0.0,
        "occurred_at": round_row["started_at"],
        "attacking_team": round_row["attacking_team"],
        "defending_team": round_row["defending_team"],
        "attack_economy_tier": round_row["attack_economy_tier"],
        "defense_economy_tier": round_row["defense_economy_tier"],
    }]
    for cast in casts:
        timeline.append({
            "type": "ability_cast",
            "clock_seconds": _event_clock(cast),
            "occurred_at": cast["occurred_at"],
            "team": cast["team"],
            "player": cast["player"],
            "agent": cast["agent"],
            "ability_name": cast["ability_name"],
            "position": {"u": cast["u"], "v": cast["v"]},
            "world_z": cast.get("world_z"),
            "placement_confidence": cast["placement_confidence"],
            "aim_vector": {"x": cast["aim_x"], "y": cast["aim_y"], "z": cast["aim_z"]},
            "gap_exceeded": bool(cast["gap_exceeded"]),
        })
    for kill in kills:
        callout_info = (
            resolve_callout(round_row["map_name"], float(kill["killer_u"]), float(kill["killer_v"]))
            if kill.get("killer_u") is not None and kill.get("killer_v") is not None
            else None
        )
        timeline.append({
            "type": "kill",
            "clock_seconds": _event_clock(kill),
            "occurred_at": kill["occurred_at"],
            "killer": kill["killer"],
            "victim": kill["victim"],
            "killer_team": kill["killer_team"],
            "victim_team": kill["victim_team"],
            "weapon_name": kill["weapon_name"],
            "callout": callout_info["callout"] if callout_info else None,
            "is_opening_duel": bool(kill["is_opening_duel"]),
            "sightline": {
                "killer_u": kill["killer_u"],
                "killer_v": kill["killer_v"],
                "victim_u": kill["victim_u"],
                "victim_v": kill["victim_v"],
            },
        })
    end_time = max(
        [float(event["clock_seconds"]) for event in timeline if event.get("clock_seconds") is not None]
        or [0.0]
    )
    timeline.append({
        "type": "round_outcome",
        "clock_seconds": round(end_time, 2),
        "winner": round_row["winner"],
    })
    timeline.sort(key=lambda event: (
        float(event["clock_seconds"]) if event.get("clock_seconds") is not None else 0.0,
        0 if event["type"] == "economy_setup" else 2 if event["type"] == "round_outcome" else 1,
        event.get("occurred_at") or "",
    ))

    kill_counter = 0
    for event in timeline:
        if event["type"] == "kill":
            kill_counter += 1
            event["kill_index"] = kill_counter

    action_events = [e for e in timeline if e["type"] in {"ability_cast", "kill"}]
    action_clocks = [float(e["clock_seconds"]) for e in action_events if e.get("clock_seconds") is not None]
    zero_bunched = sum(1 for t in action_clocks if t <= 0.5)
    distinct_clocks = {round(t, 1) for t in action_clocks}
    clock_spread = (max(action_clocks) - min(action_clocks)) if len(action_clocks) >= 2 else (action_clocks[0] if action_clocks else 0.0)

    needs_pacing = (
        bool(action_events)
        and (
            not action_clocks
            or max(action_clocks) <= 1.0
            or zero_bunched >= 3
            or (len(action_events) >= 3 and (clock_spread < 2.5 or len(distinct_clocks) < 2))
        )
    )

    if needs_pacing:
        timing_mode = "sequence_paced"
        cursor = 2.0
        for event in timeline:
            if event["type"] == "economy_setup":
                event["clock_seconds"] = 0.0
            elif event["type"] == "round_outcome":
                continue
            else:
                event["clock_seconds"] = round(cursor, 2)
                cursor += 2.2 if event["type"] == "kill" else 1.35
        for event in timeline:
            if event["type"] == "round_outcome":
                event["clock_seconds"] = round(max(cursor + 1.5, 4.0), 2)
    else:
        timing_mode = "clock" if has_valid_clocks else ("occurred_at" if base_ts is not None else "sequence_paced")
        max_gap_seconds = 4.5
        compressed_gap_seconds = 2.2
        compressed_any = False
        prev_clock: float | None = None
        cumulative_shift = 0.0
        for event in timeline:
            if event["type"] == "economy_setup":
                event["clock_seconds"] = 0.0
                continue
            raw_t = float(event.get("clock_seconds") or 0.0)
            shifted_t = raw_t - cumulative_shift
            if prev_clock is not None:
                gap = shifted_t - prev_clock
                if gap > max_gap_seconds:
                    extra = gap - compressed_gap_seconds
                    cumulative_shift += extra
                    shifted_t -= extra
                    compressed_any = True
            elif shifted_t > 12.0:
                extra = shifted_t - 3.0
                cumulative_shift += extra
                shifted_t = 3.0
                compressed_any = True
            event["clock_seconds"] = round(max(0.0, shifted_t), 2)
            prev_clock = event["clock_seconds"]
        if compressed_any:
            timing_mode = "action_compressed"

    first_action = min(
        [float(e["clock_seconds"]) for e in timeline if e["type"] in {"ability_cast", "kill"} and e.get("clock_seconds") is not None]
        or [0.0]
    )
    auto_cue_seconds = round(max(0.0, first_action - 1.5), 2) if first_action > 3.0 else 0.0

    game_agent_rows = store.fetch_all(
        """SELECT player, agent, team, COUNT(*) AS casts
           FROM ability_casts
           WHERE series_id = ? AND game_id = ? AND agent IS NOT NULL
           GROUP BY lower(player), lower(agent)
           ORDER BY casts DESC""",
        (str(series_id), round_row["game_id"]),
    )
    player_agents: dict[str, str] = {}
    attack_roster: list[str] = []
    defense_roster: list[str] = []
    atk_team_low = (round_row.get("attacking_team") or "").casefold()
    def_team_low = (round_row.get("defending_team") or "").casefold()
    for row in game_agent_rows:
        pname = str(row["player"])
        pkey = pname.casefold()
        if pkey not in player_agents and row.get("agent"):
            player_agents[pkey] = str(row["agent"])
        tlow = (row.get("team") or "").casefold()
        if tlow == atk_team_low and pname not in attack_roster and len(attack_roster) < 5:
            attack_roster.append(pname)
        elif tlow == def_team_low and pname not in defense_roster and len(defense_roster) < 5:
            defense_roster.append(pname)

    return {
        "series_id": str(series_id),
        "map_name": round_row["map_name"],
        "round_number": round_number,
        "player_agents": player_agents,
        "rosters": {"attack": attack_roster, "defense": defense_roster},
        "playback": {
            "fps": 60,
            "coordinate_space": "calibrated_minimap_uv",
            "timing_mode": timing_mode,
            "auto_cue_seconds": auto_cue_seconds,
        },
        "timeline": timeline,
    }


def _metric(numerator: int, denominator: int, rounds: list[dict[str, Any]]) -> dict[str, Any]:
    matches = len({str(row["series_id"]) for row in rounds})
    rigor = statistical_rigor(len(rounds), matches)
    return {
        "numerator": numerator,
        "denominator_rounds": denominator,
        "k_over_n_rounds": f"{numerator}/{denominator}",
        "sample_rounds": len(rounds),
        "sample_matches": matches,
        "single_match_spike": rigor["single_match_spike"],
        "confidence_label": rigor["confidence_label"],
        "small_sample_warning": rigor["small_sample_warning"],
    }


def generate_coach_brief(
    team: str,
    map_name: str,
    store: Store | None = None,
) -> dict[str, Any]:
    store = store or get_store()
    rounds = team_rounds(store, team, map_name)
    series_ids = {str(row["series_id"]) for row in rounds}
    sample_rounds = len(rounds)
    sample_matches = len(series_ids)
    rigor = statistical_rigor(sample_rounds, sample_matches)

    op_rows = store.fetch_all(
        """SELECT killer AS player, COUNT(*) AS kills,
                  COUNT(DISTINCT series_id || ':' || map_name || ':' || round_number) AS kill_rounds
           FROM kills WHERE lower(killer_team) = lower(?) AND lower(weapon_name) = 'operator'
             AND lower(map_name) = lower(?)
           GROUP BY killer ORDER BY kills DESC, player""",
        (team, map_name),
    )
    top_threats: list[dict[str, Any]] = []
    for row in op_rows[:5]:
        event_rows = store.fetch_all(
            """SELECT series_id, map_name, round_number FROM kills
               WHERE lower(killer_team) = lower(?) AND lower(killer) = lower(?)
                 AND lower(weapon_name) = 'operator' AND lower(map_name) = lower(?)""",
            (team, row["player"], map_name),
        )
        top_threats.append({
            "player": row["player"],
            "sniper_kills": row["kills"],
            "kill_rounds": row["kill_rounds"],
            "sample_rounds": sample_rounds,
            "sample_matches": sample_matches,
            "small_sample_warning": rigor["small_sample_warning"],
            "evidence_rounds": evidence_rounds(event_rows),
        })

    utility_rows = store.fetch_all(
        """SELECT agent, ability_name, COUNT(*) AS casts,
                  COUNT(DISTINCT series_id || ':' || map_name || ':' || round_number) AS cast_rounds
           FROM ability_casts WHERE lower(team) = lower(?) AND lower(map_name) = lower(?)
           GROUP BY agent, ability_name ORDER BY casts DESC, agent, ability_name""",
        (team, map_name),
    )
    top_utility: list[dict[str, Any]] = []
    for row in utility_rows[:5]:
        cast_rows = store.fetch_all(
            """SELECT series_id, map_name, round_number FROM ability_casts
               WHERE lower(team) = lower(?) AND lower(map_name) = lower(?)
                 AND lower(coalesce(agent, '')) = lower(coalesce(?, ''))
                 AND lower(ability_name) = lower(?)""",
            (team, map_name, row["agent"], row["ability_name"]),
        )
        top_utility.append({
            "agent": row["agent"],
            "ability_name": row["ability_name"],
            "casts": row["casts"],
            "cast_rounds": row["cast_rounds"],
            "sample_rounds": sample_rounds,
            "sample_matches": sample_matches,
            "small_sample_warning": rigor["small_sample_warning"],
            "evidence_rounds": evidence_rounds(cast_rows),
        })

    tier_counts: dict[str, dict[str, Any]] = {}
    for row in rounds:
        on_attack = (row.get("attacking_team") or "").casefold() == team.casefold()
        tier = row["attack_economy_tier"] if on_attack else row["defense_economy_tier"]
        bucket = tier_counts.setdefault(tier, {"rounds": [], "decided_rounds": [], "wins": 0})
        bucket["rounds"].append(row)
        if row.get("winner") is not None:
            bucket["decided_rounds"].append(row)
            if row["winner"].casefold() == team.casefold():
                bucket["wins"] += 1
    economy = []
    for tier, values in sorted(tier_counts.items()):
        denominator = len(values["decided_rounds"])
        matches_for_tier = len({str(row["series_id"]) for row in values["decided_rounds"]})
        economy.append({
            "economy_tier": tier,
            "rounds_won": values["wins"],
            "rounds_played": len(values["rounds"]),
            "rounds_decided": denominator,
            "win_rate": values["wins"] / denominator if denominator else None,
            "sample_rounds": denominator,
            "sample_matches": matches_for_tier,
            "small_sample_warning": statistical_rigor(denominator, matches_for_tier)["small_sample_warning"],
            "evidence_rounds": evidence_rounds(values["decided_rounds"]),
        })

    utility = get_utility_profile(team, map_name=map_name, store=store)
    counter_strats: list[dict[str, Any]] = []
    threat = top_threats[0] if top_threats else None
    if threat:
        counter_strats.append({
            "recommendation": f"Use early recon and layered utility to clear {threat['player']}'s Operator lanes before committing.",
            "supporting_stat": _metric(threat["kill_rounds"], sample_rounds, rounds),
            "evidence_rounds": threat["evidence_rounds"],
            "invalidation_condition": "Retire this read if the player changes role or no longer takes the evidenced lane in the next map sample.",
        })
    else:
        counter_strats.append({
            "recommendation": "Keep a standard trade-ready lane-clear protocol; no sniper threat is established in this sample.",
            "supporting_stat": _metric(0, sample_rounds, rounds),
            "evidence_rounds": [],
            "invalidation_condition": "Reassess after the opponent produces a sniper kill on this map.",
        })

    habit = top_utility[0] if top_utility else None
    if habit:
        counter_strats.append({
            "recommendation": f"Vary the timing and route against {habit['agent'] or 'the'} {habit['ability_name']} pattern; avoid repeating the same early contact window.",
            "supporting_stat": _metric(habit["cast_rounds"], sample_rounds, rounds),
            "evidence_rounds": habit["evidence_rounds"],
            "invalidation_condition": "Retire the timing read if the next map sample shows a different agent/ability pattern or materially different cadence.",
        })
    else:
        counter_strats.append({
            "recommendation": "Default to flexible utility and confirm the opponent's setup before taking a fixed site route.",
            "supporting_stat": _metric(0, sample_rounds, rounds),
            "evidence_rounds": [],
            "invalidation_condition": "Replace this fallback once a repeatable, evidence-backed utility habit appears.",
        })

    vulnerable = [item for item in economy if item["economy_tier"] != "unknown" and item["rounds_decided"] >= 3]
    if vulnerable:
        weakest = min(vulnerable, key=lambda item: (item["win_rate"], -item["rounds_played"], item["economy_tier"]))
        weakest_rounds = tier_counts[weakest["economy_tier"]]["decided_rounds"]
        loss_rounds = [
            row for row in rounds
            if ((row["attack_economy_tier"] if (row.get("attacking_team") or "").casefold() == team.casefold()
                 else row["defense_economy_tier"]) == weakest["economy_tier"]
                and row.get("winner") is not None
                and row["winner"].casefold() != team.casefold())
        ]
        counter_strats.append({
            "recommendation": f"Pressure {weakest['economy_tier']} rounds with coordinated map control; do not donate isolated duels into their low-buy setups.",
            "supporting_stat": _metric(len(loss_rounds), weakest["rounds_decided"], weakest_rounds),
            "evidence_rounds": weakest["evidence_rounds"],
            "invalidation_condition": "Retire the economy read if the opponent's buy-round conversion reaches parity over at least five new rounds.",
        })
    else:
        counter_strats.append({
            "recommendation": "Keep buy-round and low-buy protocols distinct, but do not target a specific economy tier until enough labeled rounds are available.",
            "supporting_stat": _metric(0, sample_rounds, rounds),
            "evidence_rounds": evidence_rounds(rounds),
            "invalidation_condition": "Replace this conservative call after at least three rounds in a labeled economy tier have verified outcomes.",
        })

    return {
        "team": team,
        "map_name": map_name,
        **rigor,
        "sample_size": {"rounds": sample_rounds, "matches": sample_matches},
        "top_operator_threats": top_threats,
        "top_utility_habits": top_utility,
        "utility_timing_gaps": utility["timing_consistency"]["exploitable_timing_gaps"],
        "economy_vulnerabilities": economy,
        "counter_strats": counter_strats[:5],
        "evidence_rounds": evidence_rounds(rounds),
    }


def answer_deterministic_query(
    question: str,
    team: str,
    map_name: str,
    store: Store | None = None,
) -> dict[str, Any]:
    store = store or get_store()
    normalized = re.sub(r"\s+", " ", question.casefold()).strip()
    if (
        any(token in normalized for token in ("operator", "sniper"))
        and "player" in normalized
        and any(token in normalized for token in ("top", "best", "who", "which"))
    ):
        brief = generate_coach_brief(team, map_name, store)
        threat = brief["top_operator_threats"][0] if brief["top_operator_threats"] else None
        if threat:
            answer = (
                f"{threat['player']} leads {team} on {map_name} with {threat['sniper_kills']} Operator kills "
                f"across {threat['kill_rounds']}/{brief['sample_rounds']} sampled rounds "
                f"({brief['sample_matches']} matches)."
            )
            evidence = threat["evidence_rounds"]
        else:
            answer = (
                f"No Operator kills are recorded for {team} on {map_name}: 0/{brief['sample_rounds']} "
                f"sampled rounds across {brief['sample_matches']} matches."
            )
            evidence = []
        return {
            "status": "answered",
            "query_type": "top_operator_player",
            "question": question,
            "answer": answer,
            "top_player": threat,
            "sample_rounds": brief["sample_rounds"],
            "sample_matches": brief["sample_matches"],
            "single_match_spike": brief["single_match_spike"],
            "confidence_label": brief["confidence_label"],
            "small_sample_warning": brief["small_sample_warning"],
            "evidence_rounds": evidence,
        }

    if any(token in normalized for token in ("utility", "ability", "cast")) and any(
        token in normalized for token in ("early", "mid", "late", "defen", "attack")
    ):
        side = "defense" if "defen" in normalized else "attack" if "attack" in normalized else "all"
        profile = get_utility_profile(team, map_name=map_name, side=side, store=store)
        bucket = "early" if "early" in normalized else "mid" if "mid" in normalized else "late"
        cadence = profile["timing_consistency"]["cadence"][bucket]
        bounds = {"early": (0, 30), "mid": (30, 70), "late": (70, None)}[bucket]
        clock_clause = "clock_seconds >= ?"
        cast_clauses = ["lower(team) = lower(?)", "lower(map_name) = lower(?)"]
        clock_params: list[Any] = [team, map_name]
        if side != "all":
            cast_clauses.append("lower(side) = lower(?)")
            clock_params.append(side)
        if bounds[1] is not None:
            clock_clause = "clock_seconds >= ? AND clock_seconds < ?"
        cast_clauses.append(clock_clause)
        clock_params.append(bounds[0])
        if bounds[1] is not None:
            clock_params.append(bounds[1])
        cast_rows = store.fetch_all(
            """SELECT series_id, map_name, round_number FROM ability_casts
               WHERE """ + " AND ".join(cast_clauses),
            tuple(clock_params),
        )
        supporting_rounds = evidence_rounds(cast_rows)
        answer = (
            f"{team} recorded {cadence['casts']} {bucket} utility casts across {cadence['sample_rounds']} "
            f"{side if side != 'all' else 'side-unspecified'} rounds and {cadence['sample_matches']} matches on {map_name}."
        )
        return {
            "status": "answered",
            "query_type": f"{bucket}_utility",
            "question": question,
            "answer": answer,
            "metrics": cadence,
            "sample_rounds": profile["sample_rounds"],
            "sample_matches": profile["sample_matches"],
            "single_match_spike": profile["single_match_spike"],
            "confidence_label": profile["confidence_label"],
            "small_sample_warning": profile["small_sample_warning"],
            "evidence_rounds": supporting_rounds,
        }

    if any(token in normalized for token in ("sniper", "operator", "marshal", "outlaw")):
        economy_tier = "force" if "force" in normalized else "all"
        profile = get_operator_profile(team, map_name=map_name, economy_tier=economy_tier, store=store)
        sniper = profile["sniper_rates"]
        denominator = profile["sample_rounds"]
        answer = (
            f"{team} recorded {sniper['sniper_kills']} sniper kills and {sniper['sniper_deaths']} sniper deaths "
            f"in {denominator} {economy_tier if economy_tier != 'all' else ''} rounds across "
            f"{profile['sample_matches']} matches on {map_name}."
        )
        return {
            "status": "answered",
            "query_type": "sniper_tendencies",
            "question": question,
            "answer": answer,
            "metrics": sniper,
            "sample_rounds": denominator,
            "sample_matches": profile["sample_matches"],
            "single_match_spike": profile["single_match_spike"],
            "confidence_label": profile["confidence_label"],
            "small_sample_warning": profile["small_sample_warning"],
            "evidence_rounds": sniper["evidence_rounds"],
        }

    return {
        "status": "unsupported",
        "query_type": None,
        "question": question,
        "answer": "No supported deterministic query pattern matched. Try asking about sniper tendencies, a top Operator player, or early utility on attack/defense.",
        "sample_rounds": 0,
        "sample_matches": 0,
        "single_match_spike": False,
        "confidence_label": "low_sample",
        "small_sample_warning": True,
        "evidence_rounds": [],
    }


round_replay = get_round_replay
coach_brief = generate_coach_brief
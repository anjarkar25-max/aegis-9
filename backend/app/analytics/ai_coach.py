from __future__ import annotations

import json
import os
from pathlib import Path
import re
from typing import Any
import urllib.error
import urllib.request

from backend.app.analytics.brief_engine import generate_coach_brief, get_round_replay
from backend.app.analytics.matchup_engine import get_matchup_collision
from backend.app.analytics.operator_profiler import get_operator_profile
from backend.app.analytics.utility_profiler import get_utility_profile
from backend.app.analytics.claim_verifier import verify_tactical_claims
from backend.app.core.store import Store, get_store


ENV_SEARCH_PATHS = [
    Path(".env"),
    Path("backend/.env"),
    Path(__file__).resolve().parents[3] / ".env",
]

GEMINI_MODELS = ("gemini-2.5-flash", "gemini-2.0-flash")


def _load_env_key(var_name: str) -> str | None:
    direct = os.environ.get(var_name)
    if direct and direct.strip():
        return direct.strip()
    for env_path in ENV_SEARCH_PATHS:
        if not env_path.exists():
            continue
        try:
            for raw_line in env_path.read_text(encoding="utf-8").splitlines():
                line = raw_line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                key, val = line.split("=", 1)
                if key.strip() == var_name:
                    cleaned = val.strip().strip('"').strip("'")
                    if cleaned:
                        return cleaned
        except OSError:
            continue
    return None


def _call_gemini_json(
    system_prompt: str,
    user_payload: dict[str, Any],
    timeout: float = 22.0,
) -> tuple[dict[str, Any] | None, str | None]:
    api_key = _load_env_key("GEMINI_API_KEY") or _load_env_key("GOOGLE_API_KEY")
    if not api_key:
        return None, None

    body = {
        "system_instruction": {"parts": [{"text": system_prompt}]},
        "contents": [
            {
                "role": "user",
                "parts": [{"text": json.dumps(user_payload, ensure_ascii=False)}],
            }
        ],
        "generationConfig": {
            "temperature": 0.25,
            "responseMimeType": "application/json",
            "maxOutputTokens": 900,
        },
    }
    encoded = json.dumps(body).encode("utf-8")

    for model in GEMINI_MODELS:
        url = (
            f"https://generativelanguage.googleapis.com/v1beta/models/"
            f"{model}:generateContent?key={api_key}"
        )
        req = urllib.request.Request(
            url,
            data=encoded,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                raw = json.loads(resp.read().decode("utf-8"))
            text = (
                raw.get("candidates", [{}])[0]
                .get("content", {})
                .get("parts", [{}])[0]
                .get("text", "")
            )
            if not text:
                continue
            parsed = json.loads(text)
            if isinstance(parsed, dict):
                return parsed, model
        except (urllib.error.URLError, TimeoutError, ValueError, KeyError, IndexError):
            continue
    return None, None


def _top_map_fraggers(
    store: Store,
    team: str,
    map_name: str,
    side: str = "all",
    limit: int = 5,
) -> list[dict[str, Any]]:
    clauses = ["lower(k.killer_team) = lower(?)", "lower(k.map_name) = lower(?)"]
    params: list[Any] = [team, map_name]
    side_clean = (side or "all").strip().casefold()
    if side_clean == "attack":
        clauses.append("lower(r.attacking_team) = lower(k.killer_team)")
    elif side_clean == "defense":
        clauses.append("lower(r.defending_team) = lower(k.killer_team)")
    rows = store.fetch_all(
        f"""SELECT k.killer AS player,
                   COUNT(*) AS kills,
                   SUM(CASE WHEN lower(coalesce(k.weapon_name, '')) IN ('operator', 'marshal', 'outlaw') THEN 1 ELSE 0 END) AS sniper_kills,
                   SUM(CASE WHEN k.is_opening_duel = 1 THEN 1 ELSE 0 END) AS opening_kills
            FROM kills k
            JOIN rounds r
              ON k.series_id = r.series_id
             AND k.game_id = r.game_id
             AND k.round_number = r.round_number
            WHERE {' AND '.join(clauses)}
            GROUP BY k.killer
            ORDER BY sniper_kills DESC, kills DESC, player
            LIMIT ?""",
        (*params, limit),
    )
    return [dict(r) for r in rows]


def _build_verified_dossier(
    team: str,
    map_name: str,
    side: str = "all",
    economy_tier: str = "all",
    opponent_team: str | None = None,
    store: Store | None = None,
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    store = store or get_store()
    operator = get_operator_profile(
        team,
        map_name=map_name,
        side=side,
        economy_tier=economy_tier,
        store=store,
    )
    utility = get_utility_profile(team, map_name=map_name, side=side, store=store)
    brief = generate_coach_brief(team, map_name, store=store)
    fraggers = _top_map_fraggers(store, team, map_name, side=side)

    matchup = None
    if opponent_team and opponent_team.strip() and opponent_team.casefold() != team.casefold():
        matchup = get_matchup_collision(
            team,
            opponent_team.strip(),
            map_name=map_name,
            economy_tier=economy_tier,
            store=store,
        )

    dossier: dict[str, Any] = {
        "context": {
            "team": team,
            "opponent_team": opponent_team or None,
            "map_name": map_name,
            "side": side,
            "economy_tier": economy_tier,
        },
        "sample": {
            "rounds": operator["sample_rounds"],
            "matches": operator["sample_matches"],
            "confidence_label": operator["confidence_label"],
            "single_match_spike": operator["single_match_spike"],
        },
        "sniper_rates": {
            "kills": operator["sniper_rates"]["sniper_kills"],
            "deaths": operator["sniper_rates"]["sniper_deaths"],
            "kd": operator["sniper_rates"]["kill_death_ratio"],
            "kill_rounds": operator["sniper_rates"]["kill_rounds"],
        },
        "opening_duels": {
            "kills": operator["opening_duels"]["opening_kills"],
            "deaths": operator["opening_duels"]["opening_deaths"],
            "win_rate": operator["opening_duels"]["win_rate"],
        },
        "top_operator_threats": [
            {
                "player": t["player"],
                "sniper_kills": t["sniper_kills"],
                "kill_rounds": t["kill_rounds"],
            }
            for t in brief["top_operator_threats"][:3]
        ],
        "top_map_fraggers": fraggers,
        "danger_zones": [
            {
                "callout": z.get("callout"),
                "site": z.get("site"),
                "weapon": z.get("weapon_name"),
                "kills": z["sample_count"],
                "round_win_rate": z.get("round_win_rate"),
            }
            for z in operator["danger_zones"][:5]
        ],
        "site_bias": operator.get("site_bias", []),
        "utility_summary": {
            "cast_count": utility["cast_count"],
            "median_clock": utility["timing_consistency"]["median_round_clock_seconds"],
            "cadence": {
                k: v["casts"] for k, v in utility["timing_consistency"]["cadence"].items()
            },
            "top_habits": [
                {
                    "agent": h.get("agent"),
                    "ability": h["ability_name"],
                    "casts": h["casts"],
                    "cast_rounds": h["cast_rounds"],
                }
                for h in brief["top_utility_habits"][:4]
            ],
            "exploitable_gaps": len(utility["timing_consistency"]["exploitable_timing_gaps"]),
        },
        "economy_vulnerabilities": [
            {
                "tier": e["economy_tier"],
                "wins": e["rounds_won"],
                "decided": e["rounds_decided"],
                "win_rate": e["win_rate"],
            }
            for e in brief["economy_vulnerabilities"]
            if e["rounds_decided"] > 0
        ],
    }

    evidence_pool: list[dict[str, Any]] = []
    if matchup:
        dossier["matchup"] = {
            "head_to_head": {
                "rounds_played": matchup["head_to_head"]["rounds_played"],
                "attack_wins": matchup["head_to_head"]["attack_wins"],
                "defense_wins": matchup["head_to_head"]["defense_wins"],
                "attack_win_rate": matchup["head_to_head"]["attack_win_rate"],
            },
            "collision_zones": [
                {
                    "callout": c["callout"],
                    "risk_score": c["risk_score"],
                    "defense_kills": c["defense_kills"],
                    "attack_engagements": c["attack_engagements"],
                    "counter_call": c["counter_call"],
                }
                for c in matchup["collision_zones"][:3]
            ],
            "exploit_lanes": [
                {
                    "label": lane["label"],
                    "exploit_score": lane["exploit_score"],
                    "defense_utility_share": lane["defense_utility_share"],
                    "defense_sniper_kills": lane["defense_sniper_kills"],
                    "recommendation": lane["recommendation"],
                }
                for lane in matchup["exploit_lanes"][:3]
            ],
            "win_rate_swings": [
                {
                    "title": s["title"],
                    "delta_pp": s["delta_pp"],
                    "positive_label": s["positive_label"],
                    "positive_wr": s["positive"]["win_rate"],
                    "negative_wr": s["negative"]["win_rate"],
                }
                for s in matchup["win_rate_swings"]
            ],
        }
        evidence_pool.extend(matchup["head_to_head"]["evidence_rounds"][:4])
        for c in matchup["collision_zones"][:2]:
            evidence_pool.extend(c["evidence_rounds"][:2])
        for lane in matchup["exploit_lanes"][:2]:
            evidence_pool.extend(lane["evidence_rounds"][:2])

    if brief["top_operator_threats"]:
        evidence_pool.extend(brief["top_operator_threats"][0]["evidence_rounds"][:4])
    evidence_pool.extend(operator["sniper_rates"]["evidence_rounds"][:4])
    evidence_pool.extend(operator["opening_duels"]["evidence_rounds"][:4])
    evidence_pool.extend(brief["evidence_rounds"][:4])

    deduped: list[dict[str, Any]] = []
    seen: set[tuple[str, str, int]] = set()
    for ev in evidence_pool:
        key = (str(ev["series_id"]), str(ev["map_name"]).lower(), int(ev["round_number"]))
        if key not in seen:
            seen.add(key)
            deduped.append(ev)
        if len(deduped) >= 8:
            break

    return dossier, deduped


def _deterministic_coach_synthesis(
    question: str,
    dossier: dict[str, Any],
) -> dict[str, Any]:
    q = re.sub(r"\s+", " ", question.casefold()).strip()
    ctx = dossier["context"]
    team = ctx["team"]
    opp = ctx["opponent_team"]
    map_name = ctx["map_name"]
    sample = dossier["sample"]
    rounds_n = sample["rounds"]
    matches_n = sample["matches"]

    if rounds_n == 0 and not dossier.get("matchup"):
        return {
            "headline": f"No Ingested Telemetry for {team} on {map_name}",
            "answer": f"STRATOS has 0 indexed rounds for {team} on {map_name}. Switch to an ingested map in the Map Pool picker to generate verified tactical calls.",
            "bullets": [
                "Zero synthetic data policy: STRATOS never fabricates stats on unplayed maps.",
                "Open MAP POOL to jump directly to maps with verified GRID rounds.",
            ],
            "voice_summary": f"No indexed rounds exist for {team} on {map_name}. Select an ingested map from the map pool.",
        }

    # Fuzzy match Operator / Sniper player queries (handles typos like "oprator", "best op", "awp")
    if re.search(r"\b(op\w*r|op|awp|snip\w*|marshal|outlaw)\b", q) and re.search(
        r"\b(who|best|top|lead|carry|main|player|threat)\b", q
    ):
        threats = dossier["top_operator_threats"]
        fraggers = dossier["top_map_fraggers"]
        zones = dossier["danger_zones"]
        if threats:
            lead = threats[0]
            top_zone = zones[0]["callout"] if zones and zones[0].get("callout") else "primary sightlines"
            bullets = [
                f"Primary Operator: {lead['player']} ({lead['sniper_kills']} Operator kills across {lead['kill_rounds']}/{rounds_n} rounds, {matches_n} matches).",
                f"Team Sniper Output: {dossier['sniper_rates']['kills']}K / {dossier['sniper_rates']['deaths']}D across {rounds_n} sampled rounds.",
                f"Priority Clear Zone: Pre-flash or smoke {top_zone} before taking dry first contact.",
            ]
            return {
                "headline": f"{lead['player']} Leads {team} Operator Output on {map_name}",
                "answer": f"{lead['player']} is {team}'s #1 Operator threat on {map_name} with {lead['sniper_kills']} Operator kills across {lead['kill_rounds']}/{rounds_n} sampled rounds ({matches_n} matches).",
                "bullets": bullets,
                "voice_summary": f"{lead['player']} leads {team} on {map_name} with {lead['sniper_kills']} Operator kills across {lead['kill_rounds']} of {rounds_n} rounds.",
            }
        top_f = fraggers[0] if fraggers else None
        if top_f:
            return {
                "headline": f"Zero Operator Kills — Rifle Threat Is {top_f['player']}",
                "answer": f"{team} recorded 0 Operator kills across {rounds_n} rounds on {map_name} ({matches_n} matches). Instead, {top_f['player']} drives their fragging with {top_f['kills']} total kills ({top_f['opening_kills']} opening duels).",
                "bullets": [
                    f"Operator usage: 0/{rounds_n} rounds — do not over-invest anti-Op jump-peeks.",
                    f"Top Contact Threat: {top_f['player']} ({top_f['kills']} kills, {top_f['opening_kills']} opening kills).",
                    f"Opening Duel Rate: {round((dossier['opening_duels']['win_rate'] or 0) * 100)}% across {rounds_n} rounds.",
                ],
                "voice_summary": f"{team} has zero Operator kills on {map_name}. Watch {top_f['player']} instead with {top_f['kills']} kills.",
            }

    # Matchup / Exploit / Counter / Crack queries
    if dossier.get("matchup") and re.search(
        r"\b(exploit|crack|beat|counter|matchup|vs|against|swing|lane|timeout|gameplan|plan)\b", q
    ):
        m = dossier["matchup"]
        top_lane = m["exploit_lanes"][0] if m["exploit_lanes"] else None
        top_col = m["collision_zones"][0] if m["collision_zones"] else None
        swings = [s for s in m["win_rate_swings"] if s["delta_pp"] is not None]
        top_swing = max(swings, key=lambda s: abs(s["delta_pp"])) if swings else None
        bullets = []
        if top_lane:
            bullets.append(
                f"Primary Green Exploit: {top_lane['label']} (Score {top_lane['exploit_score']}, only {round(top_lane['defense_utility_share'] * 100)}% defensive utility share)."
            )
        if top_col:
            bullets.append(
                f"Avoid Red Collision: {top_col['callout']} (Risk {top_col['risk_score']}) — {top_col['counter_call']}"
            )
        if top_swing:
            bullets.append(
                f"Key Win-Rate Lever: {top_swing['title']} ({top_swing['delta_pp']:+.1f} pp swing)."
            )
        headline = f"{team} vs {opp} · {map_name} Tactical Gameplan"
        answer = (
            f"Against {opp} on {map_name}, attack {top_lane['label']} first (Exploit {top_lane['exploit_score']}) "
            f"while denying {top_col['callout']} collisions (Risk {top_col['risk_score']})."
            if top_lane and top_col
            else f"Direct H2H on {map_name}: {m['head_to_head']['attack_wins']} attack wins in {m['head_to_head']['rounds_played']} rounds."
        )
        return {
            "headline": headline,
            "answer": answer,
            "bullets": bullets or [f"H2H sample: {m['head_to_head']['rounds_played']} rounds."],
            "voice_summary": answer,
        }

    # Timeout / Gameplan / Eco / Utility queries
    if re.search(r"\b(eco|force|buy|money|economy)\b", q):
        econs = dossier["economy_vulnerabilities"]
        weakest = min(econs, key=lambda e: e["win_rate"] if e["win_rate"] is not None else 1.0) if econs else None
        bullets = [
            f"{e['tier'].upper()}: {round((e['win_rate'] or 0) * 100)}% WR ({e['wins']}/{e['decided']}R)"
            for e in econs
        ]
        if weakest:
            ans = f"{team}'s sharpest economy vulnerability on {map_name} is {weakest['tier'].upper()} ({round((weakest['win_rate'] or 0) * 100)}% WR across {weakest['wins']}/{weakest['decided']} rounds)."
        else:
            ans = f"No decided economy splits found for {team} on {map_name}."
        return {
            "headline": f"{team} Economy Breakdown · {map_name}",
            "answer": ans,
            "bullets": bullets[:4] or ["Not enough decided economy rounds."],
            "voice_summary": ans,
        }

    if re.search(r"\b(util|ability|cast|smoke|flash|timing|cadence|early|late)\b", q):
        u = dossier["utility_summary"]
        cad = u["cadence"]
        top_h = u["top_habits"][0] if u["top_habits"] else None
        ans = (
            f"{team} logged {u['cast_count']} utility casts on {map_name} "
            f"(Early {cad.get('early', 0)} · Mid {cad.get('mid', 0)} · Late {cad.get('late', 0)}), "
            f"with {u['exploitable_gaps']} exploitable timing gaps."
        )
        bullets = [
            f"Median Cast Clock: {u['median_clock']:.1f}s" if u["median_clock"] is not None else "Median Cast Clock: unavailable",
            f"Signature Habit: {top_h['agent']} {top_h['ability']} ({top_h['casts']} casts in {top_h['cast_rounds']}/{rounds_n}R)." if top_h else "No dominant single ability habit.",
            f"Timing Windows: {u['exploitable_gaps']} gap openings detected — re-hit sites right after early utility expires.",
        ]
        return {
            "headline": f"{team} Utility Cadence · {map_name}",
            "answer": ans,
            "bullets": bullets,
            "voice_summary": ans,
        }

    # Default: 60-Second VCT Tactical Timeout Script
    top_op = dossier["top_operator_threats"][0] if dossier["top_operator_threats"] else None
    top_zone = dossier["danger_zones"][0] if dossier["danger_zones"] else None
    top_habit = dossier["utility_summary"]["top_habits"][0] if dossier["utility_summary"]["top_habits"] else None
    open_wr = dossier["opening_duels"]["win_rate"]
    bullets = [
        (
            f"Anti-Sniper Protocol: Respect {top_op['player']} ({top_op['sniper_kills']} Op kills) around {top_zone['callout'] if top_zone else 'long lanes'}; use layered recon/smoke before dry swinging."
            if top_op
            else f"Contact Protocol: 0 Operator kills recorded across {rounds_n}R — prioritize trade spacing over anti-Op utility."
        ),
        (
            f"Opening Duel Edge: {team} converts {round(open_wr * 100)}% of opening duels ({dossier['opening_duels']['kills']}K/{dossier['opening_duels']['deaths']}D)."
            if open_wr is not None
            else "Opening Duels: Balanced early contact profile."
        ),
        (
            f"Utility Counter: Expect {top_habit['agent']} {top_habit['ability']} ({top_habit['casts']} casts); bait early utility then hit during the {dossier['utility_summary']['exploitable_gaps']} timing gaps."
            if top_habit
            else f"Utility Tempo: {dossier['utility_summary']['cast_count']} total casts logged on {map_name}."
        ),
    ]
    return {
        "headline": f"60s Tactical Timeout Brief · {team} on {map_name}",
        "answer": f"Grounded VCT brief for {team} on {map_name} ({rounds_n} rounds, {matches_n} matches). Click any proof round to verify in 60fps replay.",
        "bullets": bullets,
        "voice_summary": f"Timeout brief for {team} on {map_name}. " + " ".join(bullets[:2]),
    }


def _claim_ground_truth(
    store: Store,
    team: str,
    map_name: str,
    dossier: dict[str, Any],
    evidence: list[dict[str, Any]],
) -> dict[str, Any]:
    scope_teams = [team]
    opponent = str((dossier.get("context") or {}).get("opponent_team") or "").strip()
    if opponent and opponent.casefold() != team.casefold():
        scope_teams.append(opponent)
    player_team_predicates = " OR ".join(
        "(lower(killer_team) = lower(?) OR lower(victim_team) = lower(?))"
        for _ in scope_teams
    )
    weapon_team_predicates = " OR ".join("lower(killer_team) = lower(?)" for _ in scope_teams)
    team_predicates = " OR ".join("lower(team) = lower(?)" for _ in scope_teams)
    player_team_params = tuple(value for scoped_team in scope_teams for value in (scoped_team, scoped_team))
    scoped_kills = store.fetch_all(
        f"""SELECT killer, victim FROM kills
            WHERE lower(map_name) = lower(?) AND ({player_team_predicates})""",
        (map_name, *player_team_params),
    )
    scoped_weapon_rows = store.fetch_all(
        f"""SELECT weapon_name FROM kills
            WHERE lower(map_name) = lower(?) AND ({weapon_team_predicates})""",
        (map_name, *scope_teams),
    )
    scoped_casts = store.fetch_all(
        f"""SELECT player FROM ability_casts
            WHERE lower(map_name) = lower(?) AND ({team_predicates})""",
        (map_name, *scope_teams),
    )
    all_players = store.fetch_all(
        """SELECT player FROM (
               SELECT killer AS player FROM kills
               UNION SELECT victim AS player FROM kills
               UNION SELECT player FROM ability_casts
           ) WHERE player IS NOT NULL AND trim(player) <> ''"""
    )
    allowed_players = {
        str(row.get("player") or "").strip()
        for row in (*scoped_kills, *scoped_casts)
        if str(row.get("player") or "").strip()
    }
    allowed_weapons = {
        str(row.get("weapon_name") or "").strip()
        for row in scoped_weapon_rows
        if str(row.get("weapon_name") or "").strip().casefold() not in {"unknown", "unclassified", "none", "n/a"}
    }
    for row in scoped_kills:
        for player_value in (row.get("killer"), row.get("victim")):
            if str(player_value or "").strip():
                allowed_players.add(str(player_value).strip())

    verified_numbers: dict[str, list[int | float]] = {}
    verified_number_sources: dict[str, str] = {}

    def metric_source(path: str) -> str:
        normalized = path.casefold()
        metric = path.rsplit(".", 1)[-1]
        if "utility_summary" in normalized or "top_habits" in normalized or "cadence" in normalized:
            table = "ability_casts"
        elif "sample.matches" in normalized:
            table = "series"
        elif "sample.rounds" in normalized or "economy_vulnerabilities" in normalized or "matchup" in normalized or "round_win_rate" in normalized:
            table = "rounds"
        else:
            table = "kills"
        return f"SQLite {table} · {metric}"

    def collect_numbers(value: Any, path: str = "") -> None:
        if isinstance(value, dict):
            for key, child in value.items():
                collect_numbers(child, f"{path}.{key}" if path else str(key))
        elif isinstance(value, list):
            for index, child in enumerate(value):
                collect_numbers(child, f"{path}.{index}" if path else str(index))
        elif isinstance(value, (int, float)) and not isinstance(value, bool):
            verified_numbers.setdefault(path, []).append(value)
            verified_number_sources[path] = metric_source(path)

    collect_numbers(dossier)
    for metric, values in verified_numbers.items():
        verified_numbers[metric] = list(dict.fromkeys(values))
    zones = {
        str(item.get("callout") or "").strip()
        for item in dossier.get("danger_zones", [])
        if str(item.get("callout") or "").strip()
    }
    if isinstance(dossier.get("matchup"), dict):
        zones.update(
            str(item.get("callout") or "").strip()
            for item in dossier["matchup"].get("collision_zones", [])
            if str(item.get("callout") or "").strip()
        )
    return {
        "allowed_players": allowed_players,
        "all_known_players": {str(row["player"]).strip() for row in all_players if row.get("player")},
        "allowed_weapons": allowed_weapons,
        "allowed_zones": zones,
        "verified_numbers": verified_numbers,
        "verified_number_sources": verified_number_sources,
        "evidence_rounds_count": len(evidence),
        "scope_label": f"{team}" + (f" vs {dossier['context']['opponent_team']}" if dossier["context"].get("opponent_team") else "") + f" · {map_name}",
    }


def ask_grounded_ai_coach(
    question: str,
    team: str,
    map_name: str,
    side: str = "all",
    economy_tier: str = "all",
    opponent_team: str | None = None,
    store: Store | None = None,
) -> dict[str, Any]:
    store = store or get_store()
    dossier, evidence = _build_verified_dossier(
        team=team,
        map_name=map_name,
        side=side,
        economy_tier=economy_tier,
        opponent_team=opponent_team,
        store=store,
    )
    ground_truth = _claim_ground_truth(store, team, map_name, dossier, evidence)

    def audited_payload(headline: str, answer: str, bullets: list[str], voice_summary: str) -> dict[str, Any]:
        audit = verify_tactical_claims(
            answer,
            ground_truth,
            [headline, *bullets, voice_summary],
        )
        extra = audit["sanitized_extra_texts"]
        safe_headline = extra[0] if extra else headline
        safe_bullets = extra[1:1 + len(bullets)]
        safe_voice_summary = extra[1 + len(bullets)] if len(extra) > 1 + len(bullets) else voice_summary
        return {
            "headline": safe_headline,
            "answer": audit["sanitized_text"],
            "bullets": safe_bullets,
            "voice_summary": safe_voice_summary,
            "verification": audit,
        }

    system_prompt = (
        "You are STRATOS, Cloud9's VCT VALORANT Chief Tactical Strategist. "
        "Answer the coach's question STRICTLY using the verified SQLite telemetry JSON provided. "
        "NEVER invent player names, kills, percentages, or callouts not present in the JSON. "
        "Return valid JSON with exactly these keys: "
        '{"headline": "short punchy VCT broadcast title (<= 10 words)", '
        '"answer": "2-sentence direct tactical answer citing exact k/N numbers from the JSON", '
        '"bullets": ["3 concise, actionable stage-coach calls grounded in the JSON"], '
        '"voice_summary": "1-2 crisp spoken sentences for live headset comms"}.'
    )

    gemini_result, model_used = _call_gemini_json(
        system_prompt,
        {"question": question, "verified_telemetry": dossier},
    )

    if gemini_result and isinstance(gemini_result.get("answer"), str):
        bullets = gemini_result.get("bullets")
        if not isinstance(bullets, list):
            bullets = []
        headline = str(gemini_result.get("headline") or f"{team} · {map_name} Intelligence")
        answer = str(gemini_result["answer"])
        clean_bullets = [str(b) for b in bullets[:4]]
        voice_summary = str(gemini_result.get("voice_summary") or answer)
        audited = audited_payload(headline, answer, clean_bullets, voice_summary)
        return {
            "status": "answered",
            "engine": f"gemini:{model_used}",
            "grounded": True,
            "question": question,
            **audited,
            "sample_rounds": dossier["sample"]["rounds"],
            "sample_matches": dossier["sample"]["matches"],
            "confidence_label": dossier["sample"]["confidence_label"],
            "single_match_spike": dossier["sample"]["single_match_spike"],
            "evidence_rounds": evidence,
        }

    fallback = _deterministic_coach_synthesis(question, dossier)
    audited = audited_payload(fallback["headline"], fallback["answer"], fallback["bullets"], fallback["voice_summary"])
    return {
        "status": "answered",
        "engine": "deterministic_sql",
        "grounded": True,
        "question": question,
        **audited,
        "sample_rounds": dossier["sample"]["rounds"],
        "sample_matches": dossier["sample"]["matches"],
        "confidence_label": dossier["sample"]["confidence_label"],
        "single_match_spike": dossier["sample"]["single_match_spike"],
        "evidence_rounds": evidence,
    }


def explain_round_replay(
    series_id: str,
    map_name: str,
    round_number: int,
    store: Store | None = None,
) -> dict[str, Any]:
    replay = get_round_replay(series_id, map_name, round_number, store=store)
    timeline = replay["timeline"]
    setup = next((e for e in timeline if e["type"] == "economy_setup"), {})
    outcome = next((e for e in timeline if e["type"] == "round_outcome"), {})
    kills = [e for e in timeline if e["type"] == "kill"]
    casts = [e for e in timeline if e["type"] == "ability_cast"]

    compact_round = {
        "map_name": replay["map_name"],
        "round_number": replay["round_number"],
        "attacking_team": setup.get("attacking_team"),
        "defending_team": setup.get("defending_team"),
        "attack_economy": setup.get("attack_economy_tier"),
        "defense_economy": setup.get("defense_economy_tier"),
        "winner": outcome.get("winner"),
        "utility_cast_count": len(casts),
        "kills": [
            {
                "kill_index": k.get("kill_index"),
                "clock_seconds": k.get("clock_seconds"),
                "killer": k.get("killer"),
                "killer_team": k.get("killer_team"),
                "victim": k.get("victim"),
                "weapon": k.get("weapon_name"),
                "callout": k.get("callout"),
                "opening_duel": k.get("is_opening_duel"),
            }
            for k in kills
        ],
    }

    system_prompt = (
        "You are a VCT Champions VALORANT broadcast analyst breaking down a single round strictly from verified telemetry JSON. "
        "NEVER invent events. Return valid JSON with keys: "
        '{"headline": "punchy 6-9 word broadcast headline", '
        '"turning_point": "1-2 sentences explaining why the winner took this round", '
        '"tactical_takeaway": "1 concise coaching lesson for next time", '
        '"beats": [{"clock_seconds": number, "label": "short tag like FIRST BLOOD or TRADE", "commentary": "1 crisp sentence"}]}.'
    )

    gemini_result, model_used = _call_gemini_json(system_prompt, compact_round, timeout=18.0)
    if gemini_result and isinstance(gemini_result.get("turning_point"), str):
        raw_beats = gemini_result.get("beats") if isinstance(gemini_result.get("beats"), list) else []
        beats = []
        for b in raw_beats[:5]:
            if isinstance(b, dict):
                beats.append({
                    "clock_seconds": float(b.get("clock_seconds") or 0.0),
                    "label": str(b.get("label") or "KEY BEAT"),
                    "commentary": str(b.get("commentary") or ""),
                })
        return {
            "engine": f"gemini:{model_used}",
            "grounded": True,
            "series_id": str(series_id),
            "map_name": replay["map_name"],
            "round_number": round_number,
            "headline": str(gemini_result.get("headline") or f"{replay['map_name']} R{round_number} Breakdown"),
            "turning_point": str(gemini_result["turning_point"]),
            "tactical_takeaway": str(gemini_result.get("tactical_takeaway") or ""),
            "beats": beats,
        }

    # Deterministic broadcast director breakdown when no Gemini key is configured
    winner = outcome.get("winner") or "Unresolved"
    atk = setup.get("attacking_team") or "Attack"
    dfn = setup.get("defending_team") or "Defense"
    atk_econ = str(setup.get("attack_economy_tier") or "unknown").upper()
    def_econ = str(setup.get("defense_economy_tier") or "unknown").upper()
    fb = kills[0] if kills else None
    last_k = kills[-1] if kills else None

    beats: list[dict[str, Any]] = []
    if fb:
        loc = f" at {fb['callout']}" if fb.get("callout") else ""
        beats.append({
            "clock_seconds": float(fb.get("clock_seconds") or 0.0),
            "label": "FIRST BLOOD",
            "commentary": f"{fb['killer']} ({fb.get('weapon_name') or 'rifle'}) drops {fb['victim']}{loc}, swinging early man-advantage to {fb.get('killer_team') or 'their squad'}.",
        })
    if len(kills) >= 3:
        mid = kills[len(kills) // 2]
        beats.append({
            "clock_seconds": float(mid.get("clock_seconds") or 0.0),
            "label": "MID-ROUND SWING",
            "commentary": f"{mid['killer']} secures kill #{mid.get('kill_index', 2)} onto {mid['victim']} with {mid.get('weapon_name') or 'rifle'}, collapsing the rotation.",
        })
    if last_k and last_k is not fb:
        beats.append({
            "clock_seconds": float(last_k.get("clock_seconds") or 0.0),
            "label": "CLOSER",
            "commentary": f"{last_k['killer']} closes the skirmish on {last_k['victim']}, locking in {winner}'s round.",
        })

    if fb:
        turning = (
            f"{winner} converted a {atk_econ} ({atk}) vs {def_econ} ({dfn}) round after "
            f"{fb['killer']} opened with First Blood onto {fb['victim']} across {len(kills)} total eliminations and {len(casts)} utility casts."
        )
        takeaway = (
            f"Contest {fb['callout']} with a trade partner or pre-flash to deny {fb['killer']}'s opening pick."
            if fb.get("callout")
            else f"Pair utility earlier ({len(casts)} casts logged) to trade out {fb['killer']}'s opening duel."
        )
    else:
        turning = f"{winner} secured Round {round_number} ({atk_econ} vs {def_econ}) with {len(casts)} utility casts and {len(kills)} recorded eliminations."
        takeaway = "Review utility timing along the scrubber to confirm site-control spacing."

    return {
        "engine": "deterministic_sql",
        "grounded": True,
        "series_id": str(series_id),
        "map_name": replay["map_name"],
        "round_number": round_number,
        "headline": f"{winner} Closes {replay['map_name']} R{round_number} ({len(kills)}K · {len(casts)}U)",
        "turning_point": turning,
        "tactical_takeaway": takeaway,
        "beats": beats,
    }


def _segment_circle_hit(
    u1: float,
    v1: float,
    u2: float,
    v2: float,
    cx: float,
    cy: float,
    radius: float = 0.048,
) -> bool:
    dx = u2 - u1
    dy = v2 - v1
    fx = u1 - cx
    fy = v1 - cy
    a = dx * dx + dy * dy
    if a < 1e-8:
        return (fx * fx + fy * fy) <= radius * radius
    b = 2.0 * (fx * dx + fy * dy)
    c = fx * fx + fy * fy - radius * radius
    disc = b * b - 4.0 * a * c
    if disc < 0.0:
        return False
    sqrt_d = disc ** 0.5
    t1 = (-b - sqrt_d) / (2.0 * a)
    t2 = (-b + sqrt_d) / (2.0 * a)
    return not (t2 < 0.0 or t1 > 1.0)


def _call_gemini_multimodal_json(
    system_prompt: str,
    user_payload: dict[str, Any],
    image_base64: str | None = None,
    timeout: float = 24.0,
) -> tuple[dict[str, Any] | None, str | None, bool]:
    api_key = _load_env_key("GEMINI_API_KEY") or _load_env_key("GOOGLE_API_KEY")
    if not api_key or api_key == "YOUR_KEY_HERE":
        return None, None, False

    parts: list[dict[str, Any]] = [
        {"text": json.dumps(user_payload, ensure_ascii=False)}
    ]
    vision_attached = False
    if image_base64 and isinstance(image_base64, str):
        cleaned_b64 = image_base64.strip()
        if "," in cleaned_b64 and cleaned_b64.startswith("data:image"):
            cleaned_b64 = cleaned_b64.split(",", 1)[1]
        if len(cleaned_b64) > 200 and len(cleaned_b64) < 6_000_000:
            parts.append(
                {
                    "inlineData": {
                        "mimeType": "image/png",
                        "data": cleaned_b64,
                    }
                }
            )
            vision_attached = True

    body = {
        "systemInstruction": {"parts": [{"text": system_prompt}]},
        "contents": [{"role": "user", "parts": parts}],
        "generationConfig": {
            "temperature": 0.25,
            "responseMimeType": "application/json",
            "maxOutputTokens": 950,
        },
    }
    encoded = json.dumps(body).encode("utf-8")

    for model in GEMINI_MODELS:
        for url, headers, _host in _endpoint_candidates(api_key, model):
            req = urllib.request.Request(
                url,
                data=encoded,
                headers=headers,
                method="POST",
            )
            try:
                with urllib.request.urlopen(req, timeout=timeout) as resp:
                    raw = json.loads(resp.read().decode("utf-8"))
                out_text = (
                    raw.get("candidates", [{}])[0]
                    .get("content", {})
                    .get("parts", [{}])[0]
                    .get("text", "")
                )
                if not out_text:
                    continue
                parsed = json.loads(_strip_json_fences(out_text))
                if isinstance(parsed, dict):
                    return parsed, model, vision_attached
            except (urllib.error.URLError, TimeoutError, ValueError, KeyError, IndexError):
                continue
    return None, None, False


def critique_tactical_strat(
    team: str,
    map_name: str,
    side: str = "all",
    opponent_team: str | None = None,
    stamps: list[dict[str, Any]] | None = None,
    strokes: list[dict[str, Any]] | None = None,
    image_base64: str | None = None,
    store: Store | None = None,
) -> dict[str, Any]:
    store = store or get_store()
    stamps = stamps or []
    strokes = strokes or []

    dossier, _evidence = _build_verified_dossier(
        team=team,
        map_name=map_name,
        side=side,
        opponent_team=opponent_team,
        store=store,
    )
    operator = get_operator_profile(team, map_name=map_name, side=side, store=store)
    matchup = (
        get_matchup_collision(team, opponent_team.strip(), map_name=map_name, store=store)
        if opponent_team and opponent_team.strip() and opponent_team.casefold() != team.casefold()
        else None
    )

    sniper_vectors = [
        v for v in operator.get("sightline_vectors", [])
        if str(v.get("map_name", "")).casefold() == map_name.casefold()
        and (
            v.get("is_sniper")
            or str(v.get("weapon_name") or "").casefold() in {"operator", "marshal", "outlaw"}
        )
    ]

    smokes = [s for s in stamps if s.get("kind") == "smoke"]
    flashes = [s for s in stamps if s.get("kind") == "flash"]
    spikes = [s for s in stamps if s.get("kind") == "spike"]
    arrows = [st for st in strokes if st.get("tool") == "arrow"]

    blocked_vectors = []
    unblocked_vectors = []
    for vec in sniper_vectors:
        hit = any(
            _segment_circle_hit(
                float(vec["killer_u"]),
                float(vec["killer_v"]),
                float(vec["victim_u"]),
                float(vec["victim_v"]),
                float(s["u"]),
                float(s["v"]),
            )
            for s in smokes
        )
        if hit:
            blocked_vectors.append(vec)
        else:
            unblocked_vectors.append(vec)

    total_snipers = len(sniper_vectors)
    blocked_n = len(blocked_vectors)
    block_pct = round((blocked_n / total_snipers) * 100) if total_snipers > 0 else 0

    # Compute deterministic optimal counter-utility recommendations in UV space
    recommended_utility: list[dict[str, Any]] = []
    if unblocked_vectors:
        best_cand: tuple[float, float, int, str] | None = None
        for v in unblocked_vectors:
            u_mid = (float(v["killer_u"]) * 0.62 + float(v["victim_u"]) * 0.38)
            v_mid = (float(v["killer_v"]) * 0.62 + float(v["victim_v"]) * 0.38)
            hits = sum(
                1
                for other in unblocked_vectors
                if _segment_circle_hit(
                    float(other["killer_u"]),
                    float(other["killer_v"]),
                    float(other["victim_u"]),
                    float(other["victim_v"]),
                    u_mid,
                    v_mid,
                )
            )
            callout = str(v.get("callout") or "Primary Sniper Lane")
            if best_cand is None or hits > best_cand[2]:
                best_cand = (u_mid, v_mid, hits, callout)
        if best_cand:
            recommended_utility.append({
                "kind": "smoke",
                "u": round(max(0.05, min(0.95, best_cand[0])), 4),
                "v": round(max(0.05, min(0.95, best_cand[1])), 4),
                "label": f"Counter-Smoke ? {best_cand[3]}",
                "reason": f"Severs {best_cand[2]} open sniper sightline(s) around {best_cand[3]}.",
            })

    # Recommend a pop-flash over the highest-risk collision zone or top danger zone
    flash_target = None
    if matchup and matchup.get("collision_zones"):
        top_c = matchup["collision_zones"][0]
        flash_target = (
            float(top_c["center"]["u"]),
            float(top_c["center"]["v"]),
            str(top_c.get("callout") or "Collision Zone"),
            f"Breaks {opponent_team}'s Red Collision (Risk {top_c['risk_score']}) before entry.",
        )
    elif operator.get("danger_zones"):
        top_z = operator["danger_zones"][0]
        flash_target = (
            float(top_z["center"]["u"]),
            float(top_z["center"]["v"]),
            str(top_z.get("callout") or "Danger Zone"),
            f"Displaces {top_z['sample_count']}K sniper hold before dry contact.",
        )
    if flash_target:
        already_flashed = any(
            ((float(f["u"]) - flash_target[0]) ** 2 + (float(f["v"]) - flash_target[1]) ** 2) ** 0.5 < 0.08
            for f in flashes
        )
        if not already_flashed:
            recommended_utility.append({
                "kind": "flash",
                "u": round(max(0.05, min(0.95, flash_target[0])), 4),
                "v": round(max(0.05, min(0.95, flash_target[1])), 4),
                "label": f"Entry Flash ? {flash_target[2]}",
                "reason": flash_target[3],
            })

    # Check if drawn arrows aim near a Green Exploit lane or into an unsmoked Red Collision zone
    hits_exploit = False
    hits_collision = False
    top_exploit_label = None
    top_collision_label = None
    if matchup:
        if matchup.get("exploit_lanes"):
            top_exploit_label = matchup["exploit_lanes"][0]["label"]
        if matchup.get("collision_zones"):
            top_collision_label = matchup["collision_zones"][0]["callout"]
        for arr in arrows:
            pts = arr.get("points") or []
            if len(pts) < 2:
                continue
            eu, ev = float(pts[-1]["u"]), float(pts[-1]["v"])
            for lane in matchup.get("exploit_lanes", [])[:2]:
                lu, lv = float(lane["center"]["u"]), float(lane["center"]["v"])
                if ((eu - lu) ** 2 + (ev - lv) ** 2) ** 0.5 < 0.14:
                    hits_exploit = True
            for col in matchup.get("collision_zones", [])[:2]:
                cu, cv = float(col["center"]["u"]), float(col["center"]["v"])
                if ((eu - cu) ** 2 + (ev - cv) ** 2) ** 0.5 < 0.12:
                    hits_collision = True

    strat_summary = {
        "stamps_count": {"smokes": len(smokes), "flashes": len(flashes), "spikes": len(spikes)},
        "strokes_count": {"arrows": len(arrows), "pen": len(strokes) - len(arrows)},
        "smoke_physics": {
            "total_sniper_lanes": total_snipers,
            "blocked_sniper_lanes": blocked_n,
            "threat_reduction_pct": block_pct,
        },
        "arrow_alignment": {
            "targets_green_exploit": hits_exploit,
            "enters_red_collision": hits_collision,
        },
        "computed_counter_utility": recommended_utility,
    }

    system_prompt = (
        "You are STRATOS, Cloud9's VCT VALORANT Chief Strategist evaluating a coach's hand-drawn tactical playbook on the minimap. "
        "Inspect BOTH the attached tactical map screenshot (if provided) and the verified SQLite telemetry + geometry JSON. "
        "NEVER invent stats not in the JSON. Return valid JSON with keys: "
        '{"score": integer 0-100, "grade": "S"|"A"|"B"|"C", '
        '"headline": "punchy 6-9 word broadcast verdict", '
        '"verdict": "2 crisp coaching sentences grading the execute against real danger zones", '
        '"strengths": ["2 short verified strengths"], '
        '"vulnerabilities": ["2 short verified holes or missing utility"]}.'
    )

    gemini_out, model_used, vision_used = _call_gemini_multimodal_json(
        system_prompt,
        {"drawn_strat": strat_summary, "verified_telemetry": dossier},
        image_base64=image_base64,
    )

    if gemini_out and isinstance(gemini_out.get("verdict"), str):
        score = max(10, min(100, int(gemini_out.get("score") or 74)))
        grade = str(gemini_out.get("grade") or ("S" if score >= 90 else "A" if score >= 78 else "B" if score >= 62 else "C"))
        strengths = gemini_out.get("strengths") if isinstance(gemini_out.get("strengths"), list) else []
        vulns = gemini_out.get("vulnerabilities") if isinstance(gemini_out.get("vulnerabilities"), list) else []
        return {
            "engine": f"gemini:{model_used}",
            "vision_used": vision_used,
            "grounded": True,
            "score": score,
            "grade": grade,
            "headline": str(gemini_out.get("headline") or f"{map_name} Execute Critique"),
            "verdict": str(gemini_out["verdict"]),
            "strengths": [str(s) for s in strengths[:3]],
            "vulnerabilities": [str(v) for v in vulns[:3]],
            "recommended_utility": recommended_utility,
            "smoke_physics": strat_summary["smoke_physics"],
        }

    # Deterministic geometric tactical critique engine
    score = 52
    strengths: list[str] = []
    vulnerabilities: list[str] = []

    if total_snipers > 0:
        if blocked_n > 0:
            score += min(28, round(block_pct * 0.34))
            strengths.append(f"Smoke discipline severs {blocked_n}/{total_snipers} verified sniper lanes (-{block_pct}% Op lethality).")
        else:
            score -= 10
            vulnerabilities.append(f"0/{total_snipers} verified sniper sightlines are smoked ? dry swinging into long holds is fatal.")
    else:
        score += 10
        strengths.append(f"Clean rifle geometry: 0 verified sniper lanes logged on {map_name} in this filter.")

    if flashes:
        score += 10
        strengths.append(f"{len(flashes)} flash timing stamp(s) layered to break defensive crossfires.")
    else:
        vulnerabilities.append("No entry flash plotted ? defenders can hold first-contact angles uncontested.")

    if arrows:
        score += 6
        if hits_exploit and top_exploit_label:
            score += 12
            strengths.append(f"Execute pathing attacks Green Exploit lane ({top_exploit_label}) with minimal defensive utility.")
        elif hits_collision and top_collision_label:
            score -= 8
            vulnerabilities.append(f"Flow arrow funnels directly into Red Collision zone ({top_collision_label}) ? add pre-flash or split.")
    else:
        vulnerabilities.append("Add a ? FLOW ARROW path to map trade spacing and entry timing onto site.")

    if spikes:
        score += 4
        strengths.append("Spike plant zone locked for post-plant crossfire spacing.")

    score = max(18, min(98, score))
    grade = "S" if score >= 88 else "A" if score >= 76 else "B" if score >= 62 else "C"

    if len(stamps) == 0 and len(strokes) == 0:
        headline = f"{map_name} Baseline Execute Audit Ready"
        verdict = (
            f"No Telestrator utility plotted yet on {map_name}. "
            f"Click 'Plot AI Counter-Utility' below to auto-deploy optimal counter-smoke and entry flash coordinates from {operator['sample_rounds']} verified GRID rounds."
        )
    else:
        headline = f"Grade {grade} ({score}/100) ? {map_name} Tactical Critique"
        verdict = (
            f"Your drawn execute ({len(smokes)} smoke, {len(flashes)} flash, {len(arrows)} flow arrow) blocks "
            f"{blocked_n}/{total_snipers} verified sniper lines (-{block_pct}% threat) across {operator['sample_rounds']} sampled rounds."
        )

    return {
        "engine": "deterministic_geometry",
        "vision_used": False,
        "grounded": True,
        "score": score,
        "grade": grade,
        "headline": headline,
        "verdict": verdict,
        "strengths": strengths[:3] or ["Calibrated to live GRID telemetry coordinates."],
        "vulnerabilities": vulnerabilities[:3] or ["No critical geometric leaks detected ? verify post-plant spacing."],
        "recommended_utility": recommended_utility,
        "smoke_physics": strat_summary["smoke_physics"],
    }

def _endpoint_candidates(*args: str):
    import urllib.parse
    api_key, model = (args[0], args[1]) if len(args) >= 2 else ('', args[0])
    encoded = urllib.parse.quote(api_key, safe='')
    ai_studio = (
        f'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent',
        {'Content-Type': 'application/json', 'x-goog-api-key': api_key},
        'generativelanguage.googleapis.com',
    )
    vertex = (
        f'https://aiplatform.googleapis.com/v1/publishers/google/models/{model}:generateContent?key={encoded}',
        {'Content-Type': 'application/json'},
        'aiplatform.googleapis.com',
    )
    return [vertex, ai_studio] if api_key.startswith('AQ.') else [ai_studio, vertex]

def _strip_json_fences(raw_text: str) -> str:
    cleaned = raw_text.strip()
    if cleaned.startswith("```"):
        lines = cleaned.splitlines()
        if lines and lines[0].startswith("```"):
            lines = lines[1:]
        if lines and lines[-1].strip() == "```":
            lines = lines[:-1]
        cleaned = chr(10).join(lines).strip()
    return cleaned

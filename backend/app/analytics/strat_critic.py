from __future__ import annotations

import json
import math
from typing import Any
import urllib.error
import urllib.request

from backend.app.analytics.ai_coach import (
    GEMINI_MODELS,
    _build_verified_dossier,
    _endpoint_candidates,
    _load_env_key,
    _strip_json_fences,
)
from backend.app.analytics.matchup_engine import get_matchup_collision
from backend.app.analytics.operator_profiler import get_operator_profile
from backend.app.core.store import Store, get_store


def _clamp_uv(val: Any) -> float:
    try:
        num = float(val)
    except (TypeError, ValueError):
        return 0.5
    return round(max(0.05, min(0.95, num)), 4)


def _call_gemini_vision_json(
    system_prompt: str,
    payload: dict[str, Any],
    image_b64: str | None = None,
    timeout: float = 26.0,
) -> tuple[dict[str, Any] | None, str | None]:
    api_key = _load_env_key("GEMINI_API_KEY") or _load_env_key("GOOGLE_API_KEY")
    if not api_key or api_key == "YOUR_KEY_HERE":
        return None, None

    parts: list[dict[str, Any]] = [
        {"text": json.dumps(payload, ensure_ascii=False)},
    ]
    if image_b64:
        parts.append({
            "inlineData": {
                "mimeType": "image/png",
                "data": image_b64,
            }
        })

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
                    return parsed, model
            except (urllib.error.URLError, TimeoutError, ValueError, KeyError, IndexError):
                continue
    return None, None


def _grade_for_score(score: int) -> str:
    if score >= 88:
        return "S"
    if score >= 76:
        return "A"
    if score >= 62:
        return "B"
    return "C"


def _spatial_analysis_and_counters(
    team: str,
    map_name: str,
    side: str,
    economy_tier: str,
    opponent_team: str | None,
    strokes: list[dict[str, Any]],
    stamps: list[dict[str, Any]],
    smoke_blocked_count: int,
    total_sniper_lanes: int,
    store: Store,
) -> dict[str, Any]:
    op_profile = get_operator_profile(
        team,
        map_name=map_name,
        side=side,
        economy_tier=economy_tier,
        store=store,
    )
    matchup = None
    if opponent_team and opponent_team.strip() and opponent_team.casefold() != team.casefold():
        matchup = get_matchup_collision(
            team,
            opponent_team.strip(),
            map_name=map_name,
            economy_tier=economy_tier,
            store=store,
        )

    map_low = map_name.strip().casefold()
    danger_zones = [
        z for z in op_profile["danger_zones"]
        if str(z.get("map_name") or "").casefold() == map_low
    ]
    collision_zones = matchup["collision_zones"] if matchup else []
    exploit_lanes = matchup["exploit_lanes"] if matchup else []

    smokes = [s for s in stamps if str(s.get("kind")) == "smoke"]
    flashes = [s for s in stamps if str(s.get("kind")) == "flash"]
    spikes = [s for s in stamps if str(s.get("kind")) == "spike"]
    arrows = [s for s in strokes if str(s.get("tool")) == "arrow"]

    def _near_any(u: float, v: float, pts: list[dict[str, Any]], thresh: float = 0.085) -> bool:
        return any(
            math.hypot(u - _clamp_uv(p.get("u")), v - _clamp_uv(p.get("v"))) <= thresh
            for p in pts
        )

    uncovered_zones: list[dict[str, Any]] = []
    covered_zones: list[dict[str, Any]] = []
    for z in danger_zones[:5]:
        zu = _clamp_uv((z.get("center") or {}).get("u"))
        zv = _clamp_uv((z.get("center") or {}).get("v"))
        if _near_any(zu, zv, smokes + flashes):
            covered_zones.append(z)
        else:
            uncovered_zones.append(z)

    # Check whether drawn flow arrows target an exploit lane or walk into a collision zone
    arrow_endpoints = [
        pt for s in strokes
        for pt in (s.get("points") or [])[-1:]
        if isinstance(pt, dict)
    ]
    targets_exploit = False
    for lane in exploit_lanes[:2]:
        lu = _clamp_uv((lane.get("center") or {}).get("u"))
        lv = _clamp_uv((lane.get("center") or {}).get("v"))
        if _near_any(lu, lv, arrow_endpoints + spikes, thresh=0.14):
            targets_exploit = True
            break

    walks_into_collision = None
    for col in collision_zones[:2]:
        cu = _clamp_uv((col.get("center") or {}).get("u"))
        cv = _clamp_uv((col.get("center") or {}).get("v"))
        if _near_any(cu, cv, arrow_endpoints, thresh=0.11) and not _near_any(cu, cv, smokes + flashes, thresh=0.09):
            walks_into_collision = col
            break

    # Build actionable counter-utility recommendations with exact UV coordinates
    recommended_stamps: list[dict[str, Any]] = []
    if uncovered_zones:
        top_z = uncovered_zones[0]
        zu = _clamp_uv((top_z.get("center") or {}).get("u"))
        zv = _clamp_uv((top_z.get("center") or {}).get("v"))
        recommended_stamps.append({
            "kind": "smoke",
            "u": zu,
            "v": zv,
            "label": f"Counter-Smoke {top_z.get('callout') or 'Primary Sightline'}",
        })
    if len(uncovered_zones) >= 2:
        sec_z = uncovered_zones[1]
        recommended_stamps.append({
            "kind": "flash",
            "u": _clamp_uv((sec_z.get("center") or {}).get("u")),
            "v": _clamp_uv((sec_z.get("center") or {}).get("v")),
            "label": f"Pop-Flash {sec_z.get('callout') or 'Crossfire Angle'}",
        })
    elif walks_into_collision:
        recommended_stamps.append({
            "kind": "flash",
            "u": _clamp_uv((walks_into_collision.get("center") or {}).get("u")),
            "v": _clamp_uv((walks_into_collision.get("center") or {}).get("v")),
            "label": f"Clear {walks_into_collision.get('callout') or 'Collision Choke'}",
        })
    elif exploit_lanes and not spikes:
        top_ex = exploit_lanes[0]
        recommended_stamps.append({
            "kind": "spike",
            "u": _clamp_uv((top_ex.get("center") or {}).get("u")),
            "v": _clamp_uv((top_ex.get("center") or {}).get("v")),
            "label": f"Target {top_ex.get('label') or 'Exploit Site'}",
        })

    # Score calculation grounded in real tactical coverage
    score = 54
    strengths: list[str] = []
    vulnerabilities: list[str] = []

    if smoke_blocked_count > 0 and total_sniper_lanes > 0:
        pct = round((smoke_blocked_count / total_sniper_lanes) * 100)
        score += min(24, round(pct * 0.28))
        strengths.append(
            f"Smoke geometry severs {smoke_blocked_count}/{total_sniper_lanes} verified sniper sightlines (-{pct}% lane lethality)."
        )
    elif total_sniper_lanes > 0:
        score -= 10
        vulnerabilities.append(
            f"0/{total_sniper_lanes} enemy sniper sightlines are currently occluded — dry swings remain exposed."
        )

    if flashes:
        score += 9
        strengths.append(f"{len(flashes)} flash timing(s) layered to disrupt off-angle anchors.")
    else:
        vulnerabilities.append("No pop-flash stamped on entry choke — pair a flash before breaking smoke.")

    if arrows or strokes:
        score += 7
        strengths.append(f"Clear entry spacing mapped ({len(arrows)} flow arrows, {len(strokes)} drawn paths).")
    else:
        vulnerabilities.append("No entry flow arrows drawn yet — sketch attack pathing so trade spacing is locked.")

    if targets_exploit and exploit_lanes:
        score += 12
        strengths.append(
            f"Execute pressures the Green Exploit ({exploit_lanes[0]['label']}, Score {exploit_lanes[0]['exploit_score']})."
        )

    if walks_into_collision:
        score -= 14
        vulnerabilities.append(
            f"Pathing walks un-flashed into Red Collision at {walks_into_collision['callout']} (Risk {walks_into_collision['risk_score']})."
        )

    if uncovered_zones:
        top_u = uncovered_zones[0]
        vulnerabilities.append(
            f"{top_u.get('callout') or 'Primary Danger Zone'} ({top_u['sample_count']} sniper kills) is still open — deploy counter-smoke."
        )
    elif covered_zones:
        score += 8
        strengths.append(f"Primary Danger Zone ({covered_zones[0].get('callout') or 'hotspot'}) is neutralized by your utility.")

    score = max(25, min(98, score))
    grade = _grade_for_score(score)

    if not strengths:
        strengths.append(f"Baseline tactical surface calibrated on {map_name} ({op_profile['sample_rounds']} verified rounds).")
    if not vulnerabilities:
        vulnerabilities.append("Verify post-plant trade spacing once spike goes down.")

    return {
        "score": score,
        "grade": grade,
        "strengths": strengths[:3],
        "vulnerabilities": vulnerabilities[:3],
        "recommended_stamps": recommended_stamps[:3],
        "spatial_summary": {
            "drawn_strokes": len(strokes),
            "drawn_smokes": len(smokes),
            "drawn_flashes": len(flashes),
            "drawn_spikes": len(spikes),
            "smoke_blocked_sniper_lanes": smoke_blocked_count,
            "total_sniper_lanes": total_sniper_lanes,
            "uncovered_danger_zones": [z.get("callout") for z in uncovered_zones[:3]],
            "targets_exploit_lane": targets_exploit,
        },
    }


def critique_drawn_strat(
    team: str,
    map_name: str,
    side: str = "all",
    economy_tier: str = "all",
    opponent_team: str | None = None,
    image_data_url: str | None = None,
    strokes: list[dict[str, Any]] | None = None,
    stamps: list[dict[str, Any]] | None = None,
    smoke_blocked_count: int = 0,
    total_sniper_lanes: int = 0,
    store: Store | None = None,
) -> dict[str, Any]:
    store = store or get_store()
    strokes = strokes or []
    stamps = stamps or []

    dossier, _evidence = _build_verified_dossier(
        team=team,
        map_name=map_name,
        side=side,
        economy_tier=economy_tier,
        opponent_team=opponent_team,
        store=store,
    )
    spatial = _spatial_analysis_and_counters(
        team=team,
        map_name=map_name,
        side=side,
        economy_tier=economy_tier,
        opponent_team=opponent_team,
        strokes=strokes,
        stamps=stamps,
        smoke_blocked_count=smoke_blocked_count,
        total_sniper_lanes=total_sniper_lanes,
        store=store,
    )

    image_b64: str | None = None
    if image_data_url and isinstance(image_data_url, str) and len(image_data_url) < 4_500_000:
        image_b64 = image_data_url.split(",", 1)[1] if "," in image_data_url else image_data_url

    system_prompt = (
        "You are STRATOS VISION, Cloud9's VCT VALORANT Head Tactical Analyst. "
        "You are given an annotated minimap screenshot of the coach's drawn strat (arrows, smokes, flashes, spike) "
        "PLUS verified SQLite telemetry JSON and spatial occlusion metrics. "
        "Critique the execute strictly grounded in the telemetry and visual placement. NEVER invent players or stats. "
        "Return valid JSON with exact keys: "
        '{"score": integer 0-100, "grade": "S"|"A"|"B"|"C", '
        '"headline": "punchy 5-8 word broadcast verdict", '
        '"verdict": "2 crisp sentences evaluating how this execute plays against the verified danger zones", '
        '"strengths": ["2-3 concise strengths"], '
        '"vulnerabilities": ["2-3 concise risks or crossfire gaps"]}.'
    )

    gemini_result, model_used = _call_gemini_vision_json(
        system_prompt,
        {
            "verified_telemetry": dossier,
            "drawn_strat_analysis": spatial["spatial_summary"],
            "recommended_counters": spatial["recommended_stamps"],
        },
        image_b64=image_b64,
    )

    if gemini_result and isinstance(gemini_result.get("verdict"), str):
        raw_score = gemini_result.get("score")
        score = int(raw_score) if isinstance(raw_score, (int, float)) else spatial["score"]
        score = max(10, min(100, score))
        grade = str(gemini_result.get("grade") or _grade_for_score(score)).upper()[:1]
        if grade not in {"S", "A", "B", "C"}:
            grade = _grade_for_score(score)
        strengths = gemini_result.get("strengths")
        vulns = gemini_result.get("vulnerabilities")
        return {
            "engine": f"gemini-vision:{model_used}",
            "vision_used": bool(image_b64),
            "grounded": True,
            "map_name": map_name,
            "score": score,
            "grade": grade,
            "headline": str(gemini_result.get("headline") or f"{map_name} Execute Review ({grade})"),
            "verdict": str(gemini_result["verdict"]),
            "strengths": [str(s) for s in strengths[:3]] if isinstance(strengths, list) and strengths else spatial["strengths"],
            "vulnerabilities": [str(v) for v in vulns[:3]] if isinstance(vulns, list) and vulns else spatial["vulnerabilities"],
            "recommended_stamps": spatial["recommended_stamps"],
        }

    # Deterministic spatial SQLite critic fallback
    score = spatial["score"]
    grade = spatial["grade"]
    verdict = (
        f"Your {map_name} execute grades {grade} ({score}/100) against {team}'s verified GRID profile "
        f"({dossier['sample']['rounds']}R sampled). "
        + (
            f"Deploy the {len(spatial['recommended_stamps'])} recommended counter-utility pin(s) below to seal remaining crossfires."
            if spatial["recommended_stamps"]
            else "Key sniper lanes and chokepoints are covered — clear for live round execution."
        )
    )
    return {
        "engine": "spatial_sql_critic",
        "vision_used": False,
        "grounded": True,
        "map_name": map_name,
        "score": score,
        "grade": grade,
        "headline": f"{map_name.upper()} Strat Audit · Grade {grade} ({score}/100)",
        "verdict": verdict,
        "strengths": spatial["strengths"],
        "vulnerabilities": spatial["vulnerabilities"],
        "recommended_stamps": spatial["recommended_stamps"],
    }
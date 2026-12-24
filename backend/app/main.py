from __future__ import annotations

import re
import time
from typing import Any

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from backend.app.analytics.brief_engine import (
    answer_deterministic_query,
    generate_coach_brief,
    get_round_replay,
)
from backend.app.analytics.matchup_engine import (
    get_matchup_collision,
    list_featured_matchups,
)
from backend.app.analytics.operator_profiler import get_operator_profile
from backend.app.analytics.utility_profiler import get_utility_profile
from backend.app.core.minimap import MAP_TRANSFORMS
from backend.app.analytics.ai_coach import ask_grounded_ai_coach, critique_tactical_strat, explain_round_replay
from backend.app.analytics.strat_critic import critique_drawn_strat
from backend.app.analytics.player_profiler import get_players_profile
from backend.app.analytics.veto_highlights import get_highlights_vault, get_veto_matrix
from backend.app.analytics.playbooks import auto_build_counter_strat, delete_playbook, list_playbooks, save_playbook
from backend.app.core.riot_assets import get_riot_assets_payload
from backend.app.core.store import get_store


app = FastAPI(title="STRATOS Analytics API", version="2.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:3001",
        "http://127.0.0.1:3001",
    ],
    allow_origin_regex=r"^http://(localhost|127\.0\.0\.1):\d+$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-Process-Time-Ms"],
)


@app.middleware("http")
async def add_process_time_header(request: Request, call_next: Any) -> Any:
    started = time.perf_counter()
    response = await call_next(request)
    elapsed_ms = (time.perf_counter() - started) * 1000.0
    response.headers["X-Process-Time-Ms"] = f"{elapsed_ms:.2f}"
    return response


class CopilotQuery(BaseModel):
    question: str = Field(min_length=1, max_length=1000)
    team: str = Field(min_length=1, max_length=100)
    map_name: str = Field(min_length=1, max_length=100)


def _team_names(raw: str) -> list[str]:
    return [name.strip() for name in re.split(r"\s+(?:vs\.?|versus)\s+", raw, flags=re.IGNORECASE) if name.strip()]


@app.get("/api/health")
def health() -> dict[str, Any]:
    store = get_store()
    count = store.fetch_one("SELECT COUNT(*) AS count FROM series")
    return {"status": "ok", "database": "ready", "ingested_series": count["count"] if count else 0}


@app.get("/api/teams")
def teams() -> dict[str, Any]:
    store = get_store()
    rows = store.fetch_all("SELECT teams, is_cloud9, is_cloud9_gc FROM series")
    names: dict[str, str] = {}
    for row in rows:
        for name in _team_names(row["teams"]):
            names.setdefault(name.casefold(), name)
    ordered = sorted(names.values(), key=lambda name: (
        0 if name.casefold() == "cloud9" else 1 if name.casefold() == "cloud9 gc" else 2,
        name.casefold(),
    ))
    return {"teams": ordered}


@app.get("/api/series")
def series(
    team: str | None = None,
    limit: int = Query(default=100, ge=1, le=500),
) -> dict[str, Any]:
    store = get_store()
    if team:
        rows = store.fetch_all(
            """SELECT * FROM series WHERE lower(teams) LIKE lower(?)
               ORDER BY is_cloud9 DESC, is_cloud9_gc DESC, scheduled_start DESC, series_id LIMIT ?""",
            (f"%{team}%", limit),
        )
    else:
        rows = store.fetch_all(
            """SELECT * FROM series
               ORDER BY is_cloud9 DESC, is_cloud9_gc DESC, scheduled_start DESC, series_id LIMIT ?""",
            (limit,),
        )
    return {"series": rows}


@app.get("/api/maps")
def maps() -> dict[str, Any]:
    return {
        "maps": [
            {"name": name, **values, "display_image_url": values.get("display_image_url", "")}
            for name, values in sorted(MAP_TRANSFORMS.items())
        ]
    }


@app.get("/api/analytics/operator")
def operator_analytics(
    team: str,
    player: str | None = None,
    map_name: str | None = None,
    side: str = "all",
    economy_tier: str = "all",
    clock_bucket: str = "all",
) -> dict[str, Any]:
    try:
        return get_operator_profile(team, player, map_name, side, economy_tier, clock_bucket)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@app.get("/api/analytics/utility")
def utility_analytics(
    team: str,
    map_name: str | None = None,
    side: str = "all",
    agent: str | None = None,
    ability_name: str | None = None,
) -> dict[str, Any]:
    try:
        return get_utility_profile(team, map_name, side, agent, ability_name)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@app.get("/api/matchups/featured")
def featured_matchups(
    team: str | None = None,
    map_name: str | None = None,
    limit: int = Query(default=12, ge=1, le=50),
) -> dict[str, Any]:
    return {"matchups": list_featured_matchups(team=team, map_name=map_name, limit=limit)}


@app.get("/api/analytics/matchup")
def matchup_analytics(
    attack_team: str,
    defense_team: str,
    map_name: str,
    economy_tier: str = "all",
) -> dict[str, Any]:
    if attack_team.strip().casefold() == defense_team.strip().casefold():
        raise HTTPException(status_code=422, detail="attack_team and defense_team must be different teams")
    try:
        return get_matchup_collision(attack_team, defense_team, map_name, economy_tier)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@app.get("/api/replay/{series_id}/{map_name}/{round_number}")
def round_replay(series_id: str, map_name: str, round_number: int) -> dict[str, Any]:
    try:
        return get_round_replay(series_id, map_name, round_number)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.get("/api/brief/{team}/{map_name}")
def coach_brief(team: str, map_name: str) -> dict[str, Any]:
    return generate_coach_brief(team, map_name)


@app.get("/api/analytics/players")
def analytics_players(
    team: str | None = Query(default=None),
    map_name: str | None = Query(default=None),
    limit: int = Query(default=40, ge=1, le=100),
) -> dict[str, Any]:
    return get_players_profile(team=team, map_name=map_name, limit=limit)


@app.get("/api/analytics/veto")
def analytics_veto(
    team_a: str = Query(..., min_length=1),
    team_b: str = Query(..., min_length=1),
) -> dict[str, Any]:
    return get_veto_matrix(team_a=team_a, team_b=team_b)


@app.get("/api/analytics/highlights")
def analytics_highlights(
    category: str = Query(default="all"),
    team: str | None = Query(default=None),
    map_name: str | None = Query(default=None),
    limit: int = Query(default=36, ge=1, le=100),
) -> dict[str, Any]:
    return get_highlights_vault(category=category, team=team, map_name=map_name, limit=limit)


class PlaybookSaveRequest(BaseModel):
    id: str | None = Field(default=None)
    name: str = Field(..., min_length=1, max_length=120)
    map_name: str = Field(..., min_length=1, max_length=80)
    team: str = Field(default="Cloud9", max_length=120)
    side: str = Field(default="attack")
    notes: str = Field(default="", max_length=1000)
    payload: dict[str, Any] = Field(default_factory=dict)


@app.get("/api/playbooks")
def get_playbooks_route(map_name: str | None = Query(default=None)) -> dict[str, Any]:
    return list_playbooks(map_name=map_name)


@app.post("/api/playbooks")
def post_playbook_route(payload: PlaybookSaveRequest) -> dict[str, Any]:
    return save_playbook(payload.model_dump())


class PlaybookAutoBuildRequest(BaseModel):
    team: str = Field(default="Cloud9", min_length=1, max_length=120)
    opponent_team: str | None = Field(default=None, max_length=120)
    map_name: str = Field(..., min_length=1, max_length=80)
    side: str = Field(default="attack")


@app.post("/api/playbooks/auto-build")
def post_auto_build_playbook(payload: PlaybookAutoBuildRequest) -> dict[str, Any]:
    return auto_build_counter_strat(
        team=payload.team,
        opponent_team=payload.opponent_team,
        map_name=payload.map_name,
        side=payload.side,
    )


@app.delete("/api/playbooks/{playbook_id}")
def delete_playbook_route(playbook_id: str) -> dict[str, Any]:
    return delete_playbook(playbook_id)


@app.get("/api/assets")
def riot_assets() -> dict[str, Any]:
    return get_riot_assets_payload()


class AICoachRequest(BaseModel):
    question: str = Field(..., min_length=2, max_length=400)
    team: str = Field(..., min_length=1, max_length=120)
    map_name: str = Field(..., min_length=1, max_length=80)
    side: str = Field(default="all")
    economy_tier: str = Field(default="all")
    opponent_team: str | None = Field(default=None)


class ExplainRoundRequest(BaseModel):
    series_id: str = Field(..., min_length=1, max_length=80)
    map_name: str = Field(..., min_length=1, max_length=80)
    round_number: int = Field(..., ge=1, le=99)


@app.post("/api/ai/coach")
def ai_coach(payload: AICoachRequest) -> dict[str, Any]:
    try:
        return ask_grounded_ai_coach(
            question=payload.question,
            team=payload.team,
            map_name=payload.map_name,
            side=payload.side,
            economy_tier=payload.economy_tier,
            opponent_team=payload.opponent_team,
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"AI Coach error: {exc}") from exc


class StratCritiqueRequest(BaseModel):
    team: str = Field(..., min_length=1, max_length=120)
    map_name: str = Field(..., min_length=1, max_length=80)
    side: str = Field(default="all")
    economy_tier: str = Field(default="all")
    opponent_team: str | None = Field(default=None)
    image_data_url: str | None = Field(default=None)
    strokes: list[dict[str, Any]] = Field(default_factory=list)
    stamps: list[dict[str, Any]] = Field(default_factory=list)
    smoke_blocked_count: int = Field(default=0, ge=0)
    total_sniper_lanes: int = Field(default=0, ge=0)


@app.post("/api/ai/critique-strat")
def ai_critique_strat(payload: StratCritiqueRequest) -> dict[str, Any]:
    try:
        return critique_drawn_strat(
            team=payload.team,
            map_name=payload.map_name,
            side=payload.side,
            economy_tier=payload.economy_tier,
            opponent_team=payload.opponent_team,
            image_data_url=payload.image_data_url,
            strokes=payload.strokes,
            stamps=payload.stamps,
            smoke_blocked_count=payload.smoke_blocked_count,
            total_sniper_lanes=payload.total_sniper_lanes,
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Strat Critic error: {exc}") from exc


@app.post("/api/ai/explain-round")
def ai_explain_round(payload: ExplainRoundRequest) -> dict[str, Any]:
    try:
        return explain_round_replay(
            series_id=payload.series_id,
            map_name=payload.map_name,
            round_number=payload.round_number,
        )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


class CritiqueStratRequest(BaseModel):
    team: str = Field(..., min_length=1, max_length=120)
    map_name: str = Field(..., min_length=1, max_length=80)
    side: str = Field(default="all")
    opponent_team: str | None = Field(default=None)
    stamps: list[dict[str, Any]] = Field(default_factory=list)
    strokes: list[dict[str, Any]] = Field(default_factory=list)
    image_base64: str | None = Field(default=None)


@app.post("/api/ai/critique-strat")
def ai_critique_strat(payload: CritiqueStratRequest) -> dict[str, Any]:
    try:
        return critique_tactical_strat(
            team=payload.team,
            map_name=payload.map_name,
            side=payload.side,
            opponent_team=payload.opponent_team,
            stamps=payload.stamps,
            strokes=payload.strokes,
            image_base64=payload.image_base64,
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Strat critique error: {exc}") from exc


@app.post("/api/copilot/query")
def copilot_query(payload: CopilotQuery) -> dict[str, Any]:
    return answer_deterministic_query(payload.question, payload.team, payload.map_name)
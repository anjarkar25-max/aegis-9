from __future__ import annotations

import re
from typing import Any

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from backend.app.analytics.brief_engine import (
    answer_deterministic_query,
    generate_coach_brief,
    get_round_replay,
)
from backend.app.analytics.operator_profiler import get_operator_profile
from backend.app.analytics.utility_profiler import get_utility_profile
from backend.app.core.minimap import MAP_TRANSFORMS
from backend.app.core.store import get_store


app = FastAPI(title="STRATOS Analytics API", version="2.0.0")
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
)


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


@app.get("/api/replay/{series_id}/{map_name}/{round_number}")
def round_replay(series_id: str, map_name: str, round_number: int) -> dict[str, Any]:
    try:
        return get_round_replay(series_id, map_name, round_number)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.get("/api/brief/{team}/{map_name}")
def coach_brief(team: str, map_name: str) -> dict[str, Any]:
    return generate_coach_brief(team, map_name)


@app.post("/api/copilot/query")
def copilot_query(payload: CopilotQuery) -> dict[str, Any]:
    return answer_deterministic_query(payload.question, payload.team, payload.map_name)
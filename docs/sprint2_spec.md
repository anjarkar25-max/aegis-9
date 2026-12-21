# Sprint 2 Specification — STRATOS Analytics Engine, SQL Store & FastAPI

Build Sprint 2 inside `backend/` and `data/` using `.venv`, strictly obeying `.junie/guidelines.md` (zero GRID raw data or `.sqlite` files committed to Git):

1. Relational Analytical Store & Incremental Ingest (`data/migrations/001_schema.sql`, `backend/app/core/store.py`, `backend/app/cli/ingest.py`)
   - Create `data/migrations/001_schema.sql` defining indexed relational tables: `series`, `maps`, `rounds`, `kills`, and `ability_casts` (with calibrated minimap `u`, `v` coordinates, `placement_confidence`, `is_sniper`, `economy_tier`, and `clock_seconds`).
   - Implement `backend/app/core/store.py` managing a gitignored SQLite cache at `data/cache/stratos.sqlite` (configured via `.env` `STRATOS_DB_PATH` with Postgres-compatible standard SQL so DataGrip can connect directly and run query plans).
   - Implement CLI `python -m backend.app.cli.ingest --team "Cloud9" --limit 15` that streams matching Cloud9 / Cloud9 GC series from `STL_DATA_DIR` and populates `stratos.sqlite` idempotently (skipping already-ingested series unless `--force` is passed).

2. State-Conditioned Operator & Sniper Profiler (`backend/app/analytics/operator_profiler.py`)
   - Filter kills/engagements by `team`, optional `player`, `map_name`, `side` (`attack`/`defense`/`all`), `economy_tier` (`full`/`half`/`force`/`eco`/`all`), and `clock_bucket` (`early` 0-30s, `mid` 30-70s, `late` 70s+, `all`).
   - Compute spatial Danger-Zone clusters (using `scikit-learn` DBSCAN/HDBSCAN or KDE hotspots over calibrated `(u, v)` coordinates), weapon splits (`Operator`, `Marshal`, `Outlaw`), opening-duel & sniper kill/death rates, and sightline vectors `(killer_u, killer_v, victim_u, victim_v)`.
   - Enforce statistical rigor on every response: `sample_rounds`, `sample_matches`, `single_match_spike` boolean warning, `confidence_label` (`high`/`medium`/`low_sample`), and clickable `evidence_rounds` (`[{series_id, map_name, round_number}]`).

3. 3D Utility Placement & Timing Gap Engine (`backend/app/analytics/utility_profiler.py`)
   - Filter joined `ability_casts` by `team`, `map_name`, `side`, optional `agent`, optional `ability_name`.
   - Strictly preserve `placement_confidence` (`confirmed_placement` | `cast_origin` | `aim_inferred`) and return minimap points, cast-to-aim vectors (when orientation/interpolated data exists), spatial clusters, and timing consistency stats (median round-clock timestamp, IQR spread, early/mid/late cadence, and exploitable timing gaps) with `evidence_rounds`.

4. Round Evidence Replay & 1-Page Stage Coach Brief (`backend/app/analytics/brief_engine.py`)
   - `get_round_replay(series_id, map_name, round_number)`: returns ordered timeline events (economy setup, ability casts with `(u, v)` + confidence, kills with sightlines, round outcome) for 60fps 2D minimap playback.
   - `generate_coach_brief(team, map_name)`: produces a deterministic pre-match Counter-Strat Brief containing top Operator threats, top Utility habits/gaps, economy vulnerabilities, and 3-5 concrete counter-strats—each backed by exact `k/N` stats, `evidence_rounds`, and an explicit `invalidation_condition` (what opponent adaptation retires the read).
   - `answer_deterministic_query(question, team, map_name)`: parses natural-language coach questions (e.g., sniper tendencies on force buys, early utility on defense, top Operator player) into deterministic SQL/analytics calls—zero hallucinated stats, always citing exact sample denominators and `evidence_rounds`.

5. FastAPI Application (`backend/app/main.py`)
   - Expose CORS-enabled endpoints (allowing `http://localhost:3000`):
     - `GET /api/health`
     - `GET /api/teams` & `GET /api/series` (Cloud9 & Cloud9 GC pinned first)
     - `GET /api/maps` (official minimap metadata + `valorant-api.com` display URLs)
     - `GET /api/analytics/operator`
     - `GET /api/analytics/utility`
     - `GET /api/replay/{series_id}/{map_name}/{round_number}`
     - `GET /api/brief/{team}/{map_name}`
     - `POST /api/copilot/query`

6. Saved DataGrip Analytics Queries (`data/queries/coach_scouting_queries.sql`)
   - Add 4 clean, commented coaching SQL queries (Sniper Lethality by Economy Tier, Utility Timing Cadence, First-Blood Map Control, Single-Match Outlier Audit) ready to open and run in DataGrip.

7. Verification (`backend/tests/test_sprint2_analytics.py`)
   - Ingest at least 3 real Cloud9 series (including `2748746`) into `data/cache/stratos.sqlite` via the CLI.
   - Test every analytics module and every FastAPI endpoint via `fastapi.testclient.TestClient`, asserting real non-empty Cloud9 data, valid `[0, 1]` minimap coordinates, statistical rigor fields, and zero git-tracked DB/GRID files.
   - Run `pytest -v backend/tests/` using `.venv` until all Sprint 1 and Sprint 2 tests pass.

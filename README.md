# AEGIS-9 — VCT & Premier Tactical War Room

[![Frontend · Vercel](https://img.shields.io/badge/Frontend-Vercel-000000?logo=vercel&logoColor=white)](https://aegis-9.vercel.app)
[![Backend API Docs · Railway](https://img.shields.io/badge/Backend%20API%20Docs-Railway-6B42CF?logo=railway&logoColor=white)](https://aegis-9-production.up.railway.app/docs)

AEGIS-9 turns indexed VALORANT telemetry into a broadcast-style tactical workstation for scouting, match preparation, replay review, and coaching. The monorepo contains a Next.js frontend and a FastAPI backend backed by a local SQLite analytical store.

## The problem

Useful VCT and Premier match evidence is spread across match, round, player, kill, and ability events. AEGIS-9 brings those records into one coach-facing workspace so teams can inspect map tendencies, review round evidence, prepare counter-strategies, and communicate concise timeout calls. Recommendations depend on the telemetry currently indexed in the configured SQLite database; empty or sparse samples are not a substitute for a complete match archive.

## Product highlights

- **Tactical War Room & Telestrator 2.0** — coordinate the selected teams, map, side, and economy context; inspect tactical and replay views; draw, critique, and place strategy marks on the map.
- **Volumetric 3D Holo Arena** — `frontend/src/components/HoloArena3D.tsx` renders the 3D map and replay layers. Its visibility overlay checks sightline segments against active smoke circles, colors the split sightline segments red/green, marks intersections with shield rings, and displays the `SIGHTLINES SEVERED` counter. This is a visual telemetry/geometric occlusion aid, not a game-server visibility verdict.
- **60-Second VCT Timeout Room** — `frontend/src/components/VctTimeoutRoom.tsx` presents a spoken IGL callout, two custom-lobby practice drills, a one-click Discord card, and Stage PDF export. Where indexed kill-origin coordinates or ability timing gaps are available, the drills can use them; otherwise the UI supplies general practice drills instead of claiming player-specific evidence.
- **Intel Desk & provenance** — navigate tactical intel panels and inspect database counts, file size, and measured cache/query timing.
- **Player Dossier Lab** — review player and agent telemetry, ability timing, behavioral profile, radar axes, and tagged highlight rounds when supported by the indexed sample.
- **Veto Lab** — compare team/map veto information through the backend's veto analytics route.
- **Playbook Studio** — draw, save, and auto-build tactical playbooks with a 2D canvas and synchronized 3D view.
- **Grounded AI Coach** — ask map/team-scoped questions and inspect indexed evidence. The backend has deterministic SQLite-backed query/brief paths and optional Gemini integration; model-generated content depends on configuration and availability.

The frontend is centered on `frontend/src/components/WarRoom.tsx`; backend routes and application wiring live in `backend/app/main.py`.

## Architecture

```text
┌─────────────────────────────────────┐
│ Browser                             │
│ Next.js · React · TypeScript        │
│ TacticalCanvas · HoloArena3D        │
└──────────────────┬──────────────────┘
                   │ NEXT_PUBLIC_API_BASE (HTTP/JSON)
                   ▼
┌─────────────────────────────────────┐
│ FastAPI · backend/app/main.py       │
│ analytics · replay · AI · playbooks │
└───────────────┬───────────────┬─────┘
                │               └────── Optional Gemini API
                ▼
┌─────────────────────────────────────┐
│ SQLite analytical store             │
│ STRATOS_DB_PATH                      │
└──────────────────▲──────────────────┘
                   │ ingest selected series
┌──────────────────┴──────────────────┐
│ Licensed GRID source (`STL_DATA_DIR`)│
│ `backend/app/cli/ingest.py`          │
└─────────────────────────────────────┘
```

| Layer | Verified technology |
| --- | --- |
| Frontend | Next.js `16.5.3`, React/React DOM `19.3.1`, TypeScript `^5`, Three.js `^0.188.0`, and `lucide-react` `^1.94.0` (`frontend/package.json`) |
| Frontend tooling | ESLint `^10`, `eslint-config-next` `16.5.3`, Tailwind CSS `4.3.3`, and `@tailwindcss/turbopack` `4.3.3` |
| Backend | FastAPI `>=0.115,<1`, Uvicorn `>=0.30,<1`, Pydantic `>=2.7,<3`, and Pydantic Settings `>=2.3,<3` (`backend/requirements.txt`) |
| Backend analytics / ingestion | NumPy `>=1.26,<3`, scikit-learn `>=1.4,<2`, and zstandard `>=0.23,<1` |
| Configuration | `python-dotenv` `>=1,<2`; SQLite via Python's standard library |

## API

Interactive OpenAPI documentation is available at [the deployed Railway API docs](https://aegis-9-production.up.railway.app/docs) and, when running locally, at `http://127.0.0.1:8001/docs`. The following routes are declared in `backend/app/main.py`:

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | API/database readiness and indexed series count |
| `GET` | `/api/teams` | Teams found in the store |
| `GET` | `/api/series` | Series listing, optionally filtered by team and limited |
| `GET` | `/api/maps` | Supported maps and minimap transform metadata |
| `GET` | `/api/analytics/operator` | Operator/sniper profile with optional filters |
| `GET` | `/api/analytics/utility` | Utility analytics with optional map, side, agent, and ability filters |
| `GET` | `/api/matchups/featured` | Featured team/map matchup summaries |
| `GET` | `/api/analytics/matchup` | Attack/defense matchup analysis for a map and economy tier |
| `GET` | `/api/replay/{series_id}/{map_name}/{round_number}` | Round replay timeline |
| `GET` | `/api/brief/{team}/{map_name}` | Team/map coach brief |
| `GET` | `/api/analytics/players` | Player scouting profiles |
| `GET` | `/api/analytics/veto` | Team-vs-team veto board |
| `GET` | `/api/analytics/highlights` | Filterable highlights vault |
| `GET` | `/api/playbooks` | List saved playbooks, optionally by map |
| `POST` | `/api/playbooks` | Save a playbook |
| `POST` | `/api/playbooks/auto-build` | Build a counter-strategy playbook |
| `DELETE` | `/api/playbooks/{playbook_id}` | Delete a saved playbook |
| `GET` | `/api/assets` | Riot asset catalog payload used by the frontend |
| `POST` | `/api/ai/coach` | Team/map-scoped coach question |
| `POST` | `/api/ai/critique-strat` | Critique a submitted tactical strategy |
| `POST` | `/api/ai/explain-round` | Explain a cited replay round |
| `POST` | `/api/copilot/query` | Deterministic team/map query |
| `GET` | `/api/provenance` | SQLite counts, cache state, and measured timings |
| `POST` | `/api/timeout/brief` | Timeout briefing built from scoped team/map evidence |

## Local development

Requirements: Python 3.12 (the backend container base), Node.js/npm, and a licensed telemetry source or SQLite snapshot for populated analytics. Commands below use Windows PowerShell from the repository root.

### Install

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
```

The runtime requirements do not include test packages. Install them separately to run the backend suite:

```powershell
.\.venv\Scripts\python.exe -m pip install pytest httpx
```

### Configure telemetry (optional but needed for populated analytics)

By default, the backend uses `data/cache/stratos.sqlite`. On startup, if the configured database path does not exist and `STRATOS_DB_URL` is set, the backend downloads a raw SQLite snapshot or a `.sqlite.gz` snapshot, validates it, and publishes it at the configured path. Without a snapshot or ingestion, the store initializes its schema but analytics will have no indexed match data.

To ingest selected series from a licensed GRID starter directory, set `STL_DATA_DIR` to that directory and run the existing CLI from the repository root:

```powershell
$env:STL_DATA_DIR = "D:\path\to\licensed-grid-starter"
.\.venv\Scripts\python.exe -m backend.app.cli.ingest --team "Cloud9" --limit 15
```

The default `STL_DATA_DIR` is `../stl-hackathon-2026-grid-starter`. The ingestion code reads compressed event feeds through the streaming parser; do not extract `.jsonl.zst` files to disk. Follow the source dataset's license and do not commit or redistribute raw GRID feeds, validation data, or ability supplements.

### Start backend and frontend

Run the backend in one PowerShell terminal from the repository root:

```powershell
.\.venv\Scripts\python.exe -m uvicorn backend.app.main:app --reload --host 127.0.0.1 --port 8001
```

In a second terminal, install frontend packages and start Next.js on the local port allowed by the default CORS configuration:

```powershell
Set-Location frontend
npm install
npm run dev -- --port 3001
```

Open `http://localhost:3001`. The frontend API helper defaults to `http://127.0.0.1:8001`; no local API variable is required for this setup.

### Tests and checks

Run the backend suite from the repository root:

```powershell
.\.venv\Scripts\python.exe -m pytest -q --basetemp=.pytest_tmp
```

Run the frontend checks from `frontend/`:

```powershell
npx tsc --noEmit
npm run lint
npm run build
```

## Environment variables

| Variable | Default / example | Use |
| --- | --- | --- |
| `STRATOS_DB_PATH` | `data/cache/stratos.sqlite` locally; `/data/stratos.sqlite` for the Railway volume | SQLite analytical database location. Relative local paths resolve from the project root. |
| `STRATOS_DB_URL` | Unset; for example, a licensed snapshot URL | Optional raw `.sqlite` or `.sqlite.gz` snapshot source. Used only when `STRATOS_DB_PATH` does not already exist. |
| `GEMINI_API_KEY` | Unset | Enables the code's optional Gemini-backed AI path where the Google GenAI SDK is available; without a usable Gemini path, deterministic SQLite-backed flows remain available. The SDK is not listed in `backend/requirements.txt`. |
| `CORS_ORIGINS` | `http://localhost:3001,http://127.0.0.1:3001` | Comma-separated explicit browser origins. HTTPS Vercel subdomains are also allowed; local port `3000` is accepted by the configured development-origin pattern. Add custom frontend domains explicitly. |
| `NEXT_PUBLIC_API_BASE` | `http://127.0.0.1:8001` | Frontend API origin. Trailing slashes are removed by `frontend/src/lib/api.ts`. Set this to the Railway base URL for a deployed frontend. |
| `STL_DATA_DIR` | `../stl-hackathon-2026-grid-starter` | Optional path to licensed GRID source files used by the ingestion CLI. |

For deployment details, persistent volume configuration, and database bootstrap behavior, see [`docs/deployment.md`](docs/deployment.md) and [`railway.json`](railway.json).

## v2 roadmap

- Permanent scrim and Premier archive.
- Clickable VOD timestamps.
- Untraded first-death overlays.

## Credits

Built by **Ashlesha Anjarkar** ([@anjarkar25-max](https://github.com/anjarkar25-max)) for the **Cloud9 x VALORANT Hackathon** — **Category 1: VAL/GC**.
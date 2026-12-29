<div align="center">
  <img src="docs/media/aegis9-banner.svg" alt="AEGIS-9 — VCT & Premier Tactical War Room" width="100%" />
  <h1>Turn VALORANT telemetry into clear, coach-ready decisions.</h1>
  <p>Evidence-led scouting, tactical replay, and timeout preparation in one broadcast-style workstation.</p>
  <p>
    <a href="https://aegis-9.vercel.app"><img src="https://img.shields.io/badge/Live%20App-Vercel-000000?logo=vercel&logoColor=white" alt="Live App on Vercel" /></a>
    <a href="https://aegis-9-production.up.railway.app/docs"><img src="https://img.shields.io/badge/API%20Docs-Railway-6B42CF?logo=railway&logoColor=white" alt="Railway API Docs" /></a>
    <img src="https://img.shields.io/badge/Next.js-16.5.3-000000?logo=nextdotjs&logoColor=white" alt="Next.js 16.5.3" />
    <img src="https://img.shields.io/badge/Three.js-3D%20Replay-000000?logo=threedotjs&logoColor=white" alt="Three.js" />
    <img src="https://img.shields.io/badge/FastAPI-Backend-009688?logo=fastapi&logoColor=white" alt="FastAPI" />
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-00D8FF.svg" alt="MIT License" /></a>
  </p>
  <p>
    <a href="#live-demo">Live Demo</a> ·
    <a href="#judge-walkthrough">60s Tour</a> ·
    <a href="#architecture">Architecture</a> ·
    <a href="#api-reference">API Reference</a> ·
    <a href="#local-setup">Local Setup</a> ·
    <a href="#roadmap-v2">Roadmap</a>
  </p>
</div>

AEGIS-9 turns indexed VALORANT telemetry into a coach-facing tactical workstation for scouting, match preparation, replay review, and timeout calls. This monorepo pairs a Next.js frontend with a FastAPI backend and SQLite analytical store.

> [!IMPORTANT]
> **Zero-hallucination telemetry provenance:** deterministic scouting and query paths are grounded in the records indexed in the configured SQLite database. AI-assisted text is optional; sparse or missing evidence must not be read as a complete match archive or as proof of an unrecorded event.

> [!NOTE]
> **GRID data boundary:** use only data you are licensed to access. Never commit or redistribute raw GRID payloads, validation data, or ability supplements. Compressed `.jsonl.zst` feeds are streamed by the ingestion code and must not be decompressed to disk.

## Live Demo

Explore the [AEGIS-9 Vercel app](https://aegis-9.vercel.app) and the [Railway API documentation](https://aegis-9-production.up.railway.app/docs). These links identify the deployed destinations; feature data depends on the backend's availability and the telemetry indexed there.

<a id="judge-walkthrough"></a>

## Try AEGIS-9 in 60 Seconds (Judge Walkthrough)

1. **Tactical War Room & Provenance** — open the [Live App](https://aegis-9.vercel.app), enter the War Room, inspect the Intel Desk's indexed round evidence, and explore the What-If Simulator. What-If results are modeled scenarios, not observed match outcomes.
2. **3D Volumetric Sightline Denial** — open the 3D Hold Arena and use `AUTO-SMOKE` when a sniper sightline is available. The geometric smoke-occlusion raycast shows crimson-to-emerald sightline segments and the `SIGHTLINES SEVERED` HUD; it is a visual aid, not a game-server visibility verdict.
3. **60-Second Stage Timeout Command** — open `60s TIMEOUT`, trigger `SPEAK IGL CALL`, then review the two Custom Lobby Drills, use `COPY DISCORD CARD`, and export the Stage PDF. Player/map-specific drill evidence depends on available coordinates and timings; otherwise the drills remain general practice guidance.

## The Workstation

<table>
  <tr>
    <td width="50%" valign="top"><h3>TACTICAL WAR ROOM</h3><p>Choose team, opponent, map, side, and economy context; inspect tactical and replay views; mark up the map with telestrator tools.</p><p><code>frontend/src/components/WarRoom.tsx</code></p></td>
    <td width="50%" valign="top"><h3>VOLUMETRIC HOLO ARENA</h3><p><code>HoloArena3D</code> renders 3D map/replay layers with smoke-circle sightline checks, red/green split segments, shield-ring markers, and a <code>SIGHTLINES SEVERED</code> counter. It does not assert game-server visibility.</p><p><code>frontend/src/components/HoloArena3D.tsx</code></p></td>
  </tr>
  <tr>
    <td width="50%" valign="top"><h3>60-SECOND TIMEOUT ROOM</h3><p>Spoken IGL callout, two Custom Lobby Drills, one-click Discord card, and Stage PDF export. Drills use scoped evidence when available and general practice guidance when it is not.</p><p><code>frontend/src/components/VctTimeoutRoom.tsx</code></p></td>
    <td width="50%" valign="top"><h3>INTEL DESK & PROVENANCE</h3><p>Inspect indexed tactical evidence and database counts, file size, cache state, and measured query/response timing.</p><p><code>frontend/src/components/ProvenanceModal.tsx</code></p></td>
  </tr>
  <tr>
    <td width="50%" valign="top"><h3>PLAYER DOSSIER LAB</h3><p>Explore player and agent telemetry, ability timing, behavior profile, radar axes, and tagged highlight rounds supported by the indexed sample.</p><p><code>frontend/src/components/PlayerDossierLab.tsx</code></p></td>
    <td width="50%" valign="top"><h3>VETO LAB</h3><p>Compare team/map veto information through the backend's veto analytics route.</p><p><code>frontend/src/components/VetoLab.tsx</code></p></td>
  </tr>
  <tr>
    <td width="50%" valign="top"><h3>PLAYBOOK STUDIO</h3><p>Draw, save, and auto-build tactical playbooks with a 2D canvas and synchronized 3D view.</p><p><code>frontend/src/components/PlaybookStudio.tsx</code></p></td>
    <td width="50%" valign="top"><h3>GROUNDED AI COACH</h3><p>Ask team/map-scoped questions and inspect indexed evidence. Deterministic SQLite-backed query/brief paths are available; Gemini integration is optional and depends on configuration and SDK availability.</p><p><code>backend/app/main.py</code></p></td>
  </tr>
</table>

## Architecture

```mermaid
flowchart LR
    Browser[Coach browser]
    Vercel[Vercel<br/>Next.js 16 + Three.js]
    Railway[Railway<br/>FastAPI + deterministic engine<br/>+ optional Gemini]
    SQLite[(Persistent SQLite volume<br/>/data/stratos.sqlite)]
    Snapshot[Configured SQLite snapshot URL<br/>may point to a GitHub Release asset]
    Ingest[Licensed GRID ingest CLI<br/>backend/app/cli/ingest.py]

    Browser <--> Vercel
    Vercel <-->|HTTP JSON · NEXT_PUBLIC_API_BASE| Railway
    Railway <--> SQLite
    Snapshot --> |STRATOS_DB_URL bootstrap| SQLite
    Ingest --> |selected licensed series| SQLite
```

The frontend is centered on `frontend/src/components/WarRoom.tsx`; backend routes and application wiring live in `backend/app/main.py`. Railway persistence and database bootstrap details are in [`docs/deployment.md`](docs/deployment.md) and [`railway.json`](railway.json).

## Verified Tech Stack

| Layer | Verified technology |
| --- | --- |
| Frontend | Next.js `16.5.3`, React/React DOM `19.3.1`, TypeScript `^5`, Three.js `^0.188.0`, and `lucide-react` `^1.94.0` (`frontend/package.json`) |
| Frontend tooling | ESLint `^10`, `eslint-config-next` `16.5.3`, Tailwind CSS `4.3.3`, and `@tailwindcss/turbopack` `4.3.3` |
| Backend | FastAPI `>=0.115,<1`, Uvicorn `>=0.30,<1`, Pydantic `>=2.7,<3`, and Pydantic Settings `>=2.3,<3` (`backend/requirements.txt`) |
| Backend analytics / ingestion | NumPy `>=1.26,<3`, scikit-learn `>=1.4,<2`, and zstandard `>=0.23,<1` |
| Configuration | `python-dotenv` `>=1,<2`; SQLite via Python's standard library |

## API Reference

Interactive OpenAPI docs: [Railway](https://aegis-9-production.up.railway.app/docs) · Local: `http://127.0.0.1:8001/docs`.

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | API/database readiness and indexed series count |
| `GET` | `/api/analytics/players` | Player scouting profiles |
| `GET` | `/api/replay/{series_id}/{map_name}/{round_number}` | Round replay timeline |
| `POST` | `/api/timeout/brief` | Timeout briefing built from scoped team/map evidence |
| `POST` | `/api/copilot/query` | Deterministic team/map query |

<details>
  <summary>Full API route reference (24 routes)</summary>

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

</details>

## Local Setup

<details>
  <summary>Quick Start · Windows PowerShell</summary>

Requirements: Python 3.12 (the backend container base), Node.js/npm, and a licensed telemetry source or SQLite snapshot for populated analytics. Run the backend commands from the repository root and the frontend commands from `frontend/`.

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
.\.venv\Scripts\python.exe -m uvicorn backend.app.main:app --reload --host 127.0.0.1 --port 8001
```

In a second terminal:

```powershell
Set-Location frontend
npm install
npm run dev -- --port 3001
```

Open `http://localhost:3001`. The frontend API helper defaults to `http://127.0.0.1:8001`.

</details>

<details>
  <summary>Detailed Local Development, Telemetry & Tests</summary>

### Install and test dependencies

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

### Run the checks

Run the backend suite from the repository root:

```powershell
.\.venv\Scripts\python.exe -m pytest -q --basetemp=.pytest_tmp
```

Run frontend checks from `frontend/`:

```powershell
npx tsc --noEmit
npm run lint
npm run build
```

</details>

<details>
  <summary>Environment Variables</summary>

| Variable | Default / example | Use |
| --- | --- | --- |
| `STRATOS_DB_PATH` | `data/cache/stratos.sqlite` locally; `/data/stratos.sqlite` for the Railway volume | SQLite analytical database location. Relative local paths resolve from the project root. |
| `STRATOS_DB_URL` | Unset; for example, a licensed snapshot URL | Optional raw `.sqlite` or `.sqlite.gz` snapshot source. Used only when `STRATOS_DB_PATH` does not already exist. |
| `GEMINI_API_KEY` | Unset | Enables the code's optional Gemini-backed AI path where the Google GenAI SDK is available; without a usable Gemini path, deterministic SQLite-backed flows remain available. The SDK is not listed in `backend/requirements.txt`. |
| `CORS_ORIGINS` | `http://localhost:3001,http://127.0.0.1:3001` | Comma-separated explicit browser origins. HTTPS Vercel subdomains are also allowed; local port `3000` is accepted by the configured development-origin pattern. Add custom frontend domains explicitly. |
| `NEXT_PUBLIC_API_BASE` | `http://127.0.0.1:8001` | Frontend API origin. Trailing slashes are removed by `frontend/src/lib/api.ts`. Set this to the Railway base URL for a deployed frontend. |
| `STL_DATA_DIR` | `../stl-hackathon-2026-grid-starter` | Optional path to licensed GRID source files used by the ingestion CLI. |

</details>

For deployment details, persistent volume configuration, and database bootstrap behavior, see [`docs/deployment.md`](docs/deployment.md) and [`railway.json`](railway.json).

## Roadmap (v2)

| Planned upgrade | Direction |
| --- | --- |
| Permanent Scrim & Premier Archive | Build a durable archive for scrim and Premier review. |
| Clickable VOD Timestamps | Connect round evidence to VOD moments. |
| Untraded First-Death Overlays | Surface first-death situations without a subsequent trade. |

<div align="center">
  <hr />
  <p><strong>Built by Ashlesha Anjarkar</strong> · <a href="https://github.com/anjarkar25-max">@anjarkar25-max</a></p>
  <p>Cloud9 x VALORANT Hackathon · <strong>Category 1: VAL/GC</strong></p>
</div>
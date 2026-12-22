# Sprint 3 Specification — STRATOS Broadcast-Grade 60fps VALORANT War Room (`frontend/`)

Build a broadcast-grade, dark-obsidian esports tactical scouting War Room in `frontend/` (Next.js App Router + TypeScript + Tailwind CSS) connected to the live FastAPI backend at `NEXT_PUBLIC_API_URL` (default `http://127.0.0.1:8000`).

## Design Language
- Broadcast War Room aesthetic: deep obsidian surfaces (`#070B14`, `#0E1525`), crisp 1px slate borders, Cloud9 electric cyan (`#00AEEF`) primary accents, tactical amber (`#F59E0B`) for cast origins / warnings, crimson (`#EF4444`) for sniper lethality / danger zones, emerald (`#10B981`) for confirmed placements.
- Monospace tabular numerals for every stat (`k/N rounds`, percentages, round clock timestamps). Zero generic light-mode cards or placeholder mock data.

## Core Architecture & Features
1. **Typed API Client (`frontend/src/lib/api.ts`)**
   - Strictly typed TypeScript interfaces matching all FastAPI endpoints: `/api/teams`, `/api/series`, `/api/maps`, `/api/analytics/operator`, `/api/analytics/utility`, `/api/replay/{series_id}/{map_name}/{round_number}`, `/api/brief/{team}/{map_name}`, and `POST /api/copilot/query`.

2. **Top Command Bar & Filter Rail (`frontend/src/components/CommandBar.tsx`)**
   - Team selector (Cloud9 & Cloud9 GC pinned at top), Map selector (active maps with ingested data highlighted), Side toggle (`All | Attack | Defense`), Economy Tier filter (`All | Full | Half | Force | Eco`), and Clock Bucket (`All | Early 0-30s | Mid 30-70s | Late 70s+`).
   - Integrated **Deterministic Coach Copilot** search bar (`POST /api/copilot/query`) that displays grounded answers, exact `k/N` sample counts, and clickable `evidence_rounds` chips that jump straight into 2D Round Replay.

3. **60fps Interactive HTML5 Minimap Canvas (`frontend/src/components/TacticalCanvas.tsx`)**
   - High-DPI (`devicePixelRatio`-scaled) HTML5 `<canvas>` rendering the official VALORANT map display image from `/api/maps` (with graceful grid fallback if an image fails to load).
   - **Operator & Sniper Layer:** Renders danger-zone cluster halos, glowing directional sightline vectors `(killer_u, killer_v) -> (victim_u, victim_v)` color-coded by weapon (`Operator`, `Marshal`, `Outlaw`), hover tooltips, and click-to-replay on any engagement.
   - **3D Utility Placement Layer:** Strictly distinguishes `confirmed_placement` (solid emerald diamond), `cast_origin` (amber ring), and `aim_inferred` (cyan cast-to-aim directional ray/cone) with an interactive layer toggle legend and timing cadence readout.
   - **2D Round Evidence Replay Mode:** Smooth `requestAnimationFrame` timeline playback (`Play/Pause`, `0.5x / 1x / 2x`, round-clock scrubber) animating economy setup, sequential utility casts, and kill sightlines for any clicked `evidence_round`.

4. **Statistical Rigor & Tactical Intelligence Sidebar (`frontend/src/components/IntelSidebar.tsx`)**
   - Always surfaces sample denominators (`sample_rounds`, `sample_matches`), `confidence_label` badge, and prominent amber warning banner whenever `single_match_spike` is true.
   - Mode tabs: **Operator Profiler**, **3D Utility & Gaps**, **Stage Coach Brief** (including a **Print / Export 1-Page Coach Brief** button styled cleanly with `@media print` showing every counter-strat, exact `k/N` evidence, clickable proof rounds, and explicit **Invalidation Condition**).

5. **Verification**
   - Ensure `npm run build` and `npm run lint` pass with zero TypeScript or ESLint errors.
   - Verify live rendering against the FastAPI server (`uvicorn backend.app.main:app --port 8000`) on real Cloud9 telemetry.

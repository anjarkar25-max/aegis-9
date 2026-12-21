# STRATOS — Engineering & GRID Telemetry Guidelines

## 1. Strict Data License Compliance (Zero-Leak Rule)
- NEVER copy, commit, or redistribute any raw GRID files (`*.zst`, `*.jsonl`, `meta/*.csv`, `val/`, `val-ability-supplements/`).
- ALWAYS read GRID data from the `STL_DATA_DIR` environment variable (defaulting to `../stl-hackathon-2026-grid-starter`).
- NEVER decompress `.jsonl.zst` files to disk; always stream compressed frames in memory.

## 2. GRID Telemetry Integrity Invariants
- Split every event feed by `grid-started-feed` sessions and respect `session_valid` checks.
- Merge partial `seriesState` snapshots only against the latest `includesFullState: true` frame.
- Respect `!`-prefixed rollback events (e.g., `series-!started-game`, `player-!purchased-item`) so undone actions never pollute stats.
- Explicitly reset round state and indices on map/game transitions to prevent phantom rounds.
- Join `val/events_{sid}_grid.jsonl.zst` to `val-ability-supplements/{sid}.jsonl.zst` via `grid_event_id` (filtering `in_grid == true` and flagging `gap_exceeded` frames).

## 3. Spatial & Statistical Rigor
- Never map raw `(x, y)` coordinates naively onto `[0, 1]`; always apply official VALORANT minimap transforms (`xMultiplier`, `yMultiplier`, `xScalarToAdd`, `yScalarToAdd`).
- Clearly separate Confirmed Placements, Cast Origins, and 3D Aim-Ray Inferred Zones on the minimap.
- Every metric returned by the API must include exact sample counts (`k / N rounds`, match count) and a small-sample warning flag.
- Zero LLM hallucinations: natural-language queries must execute deterministic SQL/Python queries and return verifiable round IDs.

## 4. Verification Before Done
- Every backend feature must include `pytest` coverage, including an automated git-hygiene test verifying zero GRID files are tracked in Git.

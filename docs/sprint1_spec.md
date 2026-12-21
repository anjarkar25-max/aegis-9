# Sprint 1 Specification — STRATOS Backend Data Spine

Build Sprint 1 inside `backend/` using the existing `.venv` (Python 3.13) while strictly obeying `.junie/guidelines.md`:

1. `backend/app/core/config.py`
   - Load `STL_DATA_DIR` from `.env` (default `../stl-hackathon-2026-grid-starter`) using `pydantic-settings`.

2. `backend/app/core/grid_stream.py`
   - Implement `read_jsonl_zst(path)` streaming `.jsonl.zst` line-by-line in memory (use `compression.zstd` on Python 3.14+ and `zstandard` on Python 3.13). Never write decompressed files to disk.
   - Implement `load_val_series_index()` reading `{STL_DATA_DIR}/val/series.csv`, flagging Cloud9 and Cloud9 GC series so they sort first.
   - Implement `load_ability_supplements(series_id)` indexing `{STL_DATA_DIR}/val-ability-supplements/{series_id}.jsonl.zst` by `grid_event_id` (filtering `in_grid == True`, preserving interpolated position, orientation/aim vector if present, and `gap_exceeded` flags).

3. `backend/app/core/telemetry_parser.py`
   - Parse any VALORANT series (`val/events_{sid}_grid.jsonl.zst`) with full integrity invariants:
     - Handle `grid-started-feed` sessions and `includesFullState` snapshots.
     - Respect `!`-prefixed rollback events so undone purchases/rounds never leak.
     - Reset round/economy state cleanly on map transitions.
   - Return structured Pydantic models (`SeriesTelemetry`) containing:
     - Maps played & final team scores
     - Per-round records (round number, map name, attack/defense teams, economy tier per team, winner, clock)
     - Kill events (occurredAt, round number, killer, victim, weapon name, `is_sniper` flag for operator/marshal/outlaw, killer & victim `(x, y)` coordinates)
     - Joined ability cast events linked to `val-ability-supplements` (ability name, agent, player, round number, cast position, aim/interpolated metadata, `placement_confidence`: `"confirmed_placement" | "cast_origin" | "aim_inferred"`).

4. `backend/app/core/minimap.py`
   - Store official VALORANT map transform constants (`xMultiplier`, `yMultiplier`, `xScalarToAdd`, `yScalarToAdd`, plus display image URL from `valorant-api.com/v1/maps`) for the active pro map pool (Abyss, Ascent, Bind, Breeze, Corrode, Fracture, Haven, Icebox, Lotus, Pearl, Split, Sunset) with a helper to refresh from `https://valorant-api.com/v1/maps`.
   - Implement `world_to_minimap(map_name, x, y)` applying the exact VALORANT axis-swapped transform: `u = y * xMultiplier + xScalarToAdd`, `v = x * yMultiplier + yScalarToAdd`, returning normalized `(u, v)` and flagging out-of-bounds points.

5. `backend/tests/test_sprint1_grid.py`
   - `test_git_compliance_no_grid_files`: run `git ls-files` and assert zero `.zst`, `.jsonl`, `.parquet`, `.sqlite`, `.duckdb`, or `stl-hackathon-2026-grid-starter` paths are tracked.
   - `test_parse_cloud9_series_2748746`: stream and parse real series `2748746` (`NRG vs Cloud9`), asserting non-empty maps, scores, kills, at least one sniper kill or round buy, and joined ability supplement casts.
   - `test_minimap_projection_bounds`: project all kill coordinates from `2748746` via `world_to_minimap` and assert >95% fall cleanly inside `[0.0, 1.0]`.

Verification: Run `pytest -v backend/tests/test_sprint1_grid.py` using `.venv` and fix any issues until all tests pass.

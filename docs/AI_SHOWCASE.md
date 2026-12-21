# STRATOS — JetBrains Air, Junie & IDE Engineering Log

Chronological proof for the $1,000 Best AI-Powered Workflow Story bonus prize.

## Sprint 1 — Streaming GRID Telemetry & Minimap Calibration (Dec 21, 2026)
- **Tooling:** PyCharm Pro + Junie CLI (Junie Lite) guided by .junie/guidelines.md and docs/sprint1_spec.md.
- **What Shipped:** Streaming .jsonl.zst reader, integrity-checked VALORANT telemetry parser (734 LOC handling session splits, full/partial state merges, ! rollbacks, and map resets), al-ability-supplements joiner, and 12-map axis-swapped minimap projection.
- **Verification:** pytest -v backend/tests/test_sprint1_grid.py — 11/11 passed on live NRG vs Cloud9 (series 2748746) plus automated Git data-hygiene test.

## Sprint 2 — SQL Analytical Store, Operator & 3D Utility Profilers, and FastAPI (Dec 21, 2026)
- **Tooling:** PyCharm Pro + Junie CLI (Junie Lite) driven by docs/sprint2_spec.md.
- **What Shipped:** Indexed relational schema (data/migrations/001_schema.sql), incremental CLI ingestion (ackend/app/cli/ingest.py), state-conditioned Operator/Sniper Profiler (operator_profiler.py), 3D Utility Placement & Timing Gap Analyzer (utility_profiler.py), 2D Round Replay + Counter-Strat Brief + Deterministic Copilot (rief_engine.py), FastAPI layer (main.py), and 4 coaching SQL queries (data/queries/coach_scouting_queries.sql).
- **Verification:** pytest -v backend/tests/ — 19/19 passed with real Cloud9 pro telemetry and verified .gitignore hygiene.

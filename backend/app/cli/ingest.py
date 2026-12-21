from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Sequence

from backend.app.core.config import settings
from backend.app.core.grid_stream import load_val_series_index
from backend.app.core.store import PROJECT_ROOT, Store
from backend.app.core.telemetry_parser import parse_series_telemetry


def _data_dir() -> Path:
    configured = Path(settings.STL_DATA_DIR)
    return configured if configured.is_absolute() else PROJECT_ROOT / configured


def ingest_team(team: str, limit: int = 15, force: bool = False) -> dict[str, int]:
    data_dir = _data_dir()
    store = Store()
    selected = [
        row
        for row in load_val_series_index(data_dir)
        if team.casefold() in row.get("teams", "").casefold()
        and (data_dir / "val" / f"events_{row.get('series_id')}_grid.jsonl.zst").is_file()
    ][:max(0, limit)]

    counts = {"selected": len(selected), "ingested": 0, "skipped": 0, "invalid": 0}
    for metadata in selected:
        series_id = str(metadata["series_id"])
        if store.has_series(series_id) and not force:
            counts["skipped"] += 1
            continue
        telemetry = parse_series_telemetry(series_id, data_dir=data_dir)
        if not telemetry.valid:
            counts["invalid"] += 1
            continue
        if force and store.has_series(series_id):
            store.delete_series(series_id)
        store.ingest_series(metadata, telemetry)
        counts["ingested"] += 1
    return counts


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Incrementally ingest GRID VALORANT series.")
    parser.add_argument("--team", required=True, help="Team name to match, such as Cloud9")
    parser.add_argument("--limit", type=int, default=15, help="Maximum matching series to inspect")
    parser.add_argument("--force", action="store_true", help="Rebuild already-ingested series")
    args = parser.parse_args(argv)
    if args.limit < 0:
        parser.error("--limit must be zero or greater")
    print(json.dumps(ingest_team(args.team, args.limit, args.force), sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
import csv
import io
import json
import re
import sys
from pathlib import Path
from typing import Any, Iterator

from backend.app.core.config import settings


def read_jsonl_zst(path: str | Path) -> Iterator[dict[str, Any]]:
    """Yield JSON objects from a compressed JSONL feed without materializing it."""
    source_path = Path(path)
    if sys.version_info >= (3, 14):
        from compression.zstd import open as zstd_open

        with zstd_open(source_path, mode="rt", encoding="utf-8") as stream:
            for line in stream:
                if line.strip():
                    yield json.loads(line)
        return

    import zstandard

    with source_path.open("rb") as compressed:
        reader = zstandard.ZstdDecompressor().stream_reader(compressed)
        with io.TextIOWrapper(reader, encoding="utf-8") as stream:
            for line in stream:
                if line.strip():
                    yield json.loads(line)


def _data_dir(data_dir: str | Path | None = None) -> Path:
    return Path(data_dir) if data_dir is not None else Path(settings.STL_DATA_DIR)


def load_val_series_index(data_dir: str | Path | None = None) -> list[dict[str, Any]]:
    """Load series metadata and sort Cloud9 and Cloud9 GC series first."""
    path = _data_dir(data_dir) / "val" / "series.csv"
    with path.open("r", encoding="utf-8-sig", newline="") as csv_file:
        series = list(csv.DictReader(csv_file))

    for row in series:
        team_names = row.get("teams", "").casefold()
        is_cloud9_gc = re.search(r"\bcloud\s*9\s+gc\b", team_names) is not None
        is_cloud9 = is_cloud9_gc or re.search(r"\bcloud\s*9\b", team_names) is not None
        row["is_cloud9"] = is_cloud9
        row["is_cloud9_gc"] = is_cloud9_gc
        row["sort_priority"] = 0 if is_cloud9 else 1

    return sorted(series, key=lambda row: row["sort_priority"])


def _gap_exceeded(record: dict[str, Any]) -> bool:
    if record.get("gap_exceeded") is True or record.get("quality") == "gap_exceeded":
        return True
    for key in ("frame_before", "frame_after", "interpolated"):
        frame = record.get(key)
        if isinstance(frame, dict) and frame.get("gap_exceeded") is True:
            return True
    return False


def load_ability_supplements(
    series_id: str | int, data_dir: str | Path | None = None
) -> dict[str, dict[str, Any]]:
    """Index in-grid ability supplement records by their originating GRID event."""
    path = _data_dir(data_dir) / "val-ability-supplements" / f"{series_id}.jsonl.zst"
    if not path.is_file():
        return {}

    supplements: dict[str, dict[str, Any]] = {}
    for record in read_jsonl_zst(path):
        if record.get("in_grid") is not True:
            continue
        event_id = record.get("grid_event_id")
        if event_id is None:
            continue
        enriched = dict(record)
        enriched["gap_exceeded"] = _gap_exceeded(record)
        supplements[str(event_id)] = enriched
    return supplements
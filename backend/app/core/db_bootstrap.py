from __future__ import annotations

import gzip
import os
import shutil
import sqlite3
import tempfile
from pathlib import Path
from typing import BinaryIO
from urllib.parse import urlparse
from urllib.request import urlopen

from backend.app.core.config import settings


PROJECT_ROOT = Path(__file__).resolve().parents[3]
SQLITE_HEADER = b"SQLite format 3\x00"


def _resolve_path(path: str | Path) -> Path:
    resolved = Path(path).expanduser()
    return resolved if resolved.is_absolute() else PROJECT_ROOT / resolved


def _copy_database(response: BinaryIO, destination: BinaryIO, *, compressed: bool) -> None:
    if compressed:
        with gzip.GzipFile(fileobj=response, mode="rb") as decompressed:
            shutil.copyfileobj(decompressed, destination)
    else:
        shutil.copyfileobj(response, destination)


def _validate_sqlite(path: Path) -> None:
    with path.open("rb") as database_file:
        if database_file.read(len(SQLITE_HEADER)) != SQLITE_HEADER:
            raise ValueError("download does not contain a SQLite database")

    connection = sqlite3.connect(path)
    try:
        result = connection.execute("PRAGMA quick_check").fetchone()
        if result is None or result[0] != "ok":
            raise ValueError("downloaded SQLite database failed its integrity check")
        series_table = connection.execute(
            "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'series'"
        ).fetchone()
        if series_table is None:
            raise ValueError("downloaded SQLite database is missing the series table")
    finally:
        connection.close()


def bootstrap_database(
    db_path: str | Path | None = None,
    database_url: str | None = None,
) -> Path | None:
    """Download a configured SQLite snapshot once, publishing it atomically."""
    configured_path = os.getenv("STRATOS_DB_PATH", str(settings.STRATOS_DB_PATH)) if db_path is None else db_path
    target = _resolve_path(configured_path)
    if target.exists():
        if target.is_file():
            return target
        raise RuntimeError(f"STRATOS_DB_PATH is not a file: {target}")

    source_url = os.getenv("STRATOS_DB_URL") if database_url is None else database_url
    if not source_url:
        return None

    target.parent.mkdir(parents=True, exist_ok=True)
    temp_path: str | None = None
    compressed = urlparse(source_url).path.lower().endswith(".sqlite.gz")
    try:
        with tempfile.NamedTemporaryFile(
            mode="wb", prefix=f".{target.name}.", suffix=".tmp", dir=target.parent, delete=False
        ) as temporary_file:
            temp_path = temporary_file.name
            with urlopen(source_url, timeout=60) as response:
                _copy_database(response, temporary_file, compressed=compressed)

        temporary_path = Path(temp_path)
        _validate_sqlite(temporary_path)
        os.replace(temporary_path, target)
        temp_path = None
        return target
    except Exception as exc:
        raise RuntimeError(f"Unable to bootstrap STRATOS database at {target}: {exc}") from exc
    finally:
        if temp_path is not None:
            Path(temp_path).unlink(missing_ok=True)
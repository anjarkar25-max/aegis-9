from __future__ import annotations

import gzip
import io
import sqlite3
from pathlib import Path
from typing import BinaryIO

import pytest
from fastapi.testclient import TestClient

from backend.app import main
from backend.app.core import db_bootstrap


def _sqlite_payload(path: Path) -> bytes:
    connection = sqlite3.connect(path)
    try:
        connection.execute("CREATE TABLE telemetry (id INTEGER PRIMARY KEY, label TEXT NOT NULL)")
        connection.execute("CREATE TABLE series (series_id TEXT PRIMARY KEY)")
        connection.execute("INSERT INTO telemetry (label) VALUES ('ready')")
        connection.commit()
    finally:
        connection.close()
    return path.read_bytes()


def _fake_urlopen(monkeypatch: pytest.MonkeyPatch, payload: bytes) -> list[str]:
    seen: list[str] = []

    def open_url(url: str, timeout: int) -> BinaryIO:
        assert timeout == 60
        seen.append(url)
        return io.BytesIO(payload)

    monkeypatch.setattr(db_bootstrap, "urlopen", open_url)
    return seen


@pytest.fixture
def valid_sqlite_payload(tmp_path: Path) -> bytes:
    return _sqlite_payload(tmp_path / "source.sqlite")


def test_bootstrap_downloads_raw_sqlite_and_creates_parent_directories(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, valid_sqlite_payload: bytes
) -> None:
    url = "https://storage.example/stratos.sqlite?signature=one"
    monkeypatch.setenv("STRATOS_DB_URL", url)
    seen = _fake_urlopen(monkeypatch, valid_sqlite_payload)
    target = tmp_path / "nested" / "persistent" / "stratos.sqlite"
    monkeypatch.setenv("STRATOS_DB_PATH", str(target))

    assert db_bootstrap.bootstrap_database() == target
    assert seen == [url]
    connection = sqlite3.connect(target)
    try:
        assert connection.execute("SELECT label FROM telemetry").fetchone() == ("ready",)
    finally:
        connection.close()


def test_bootstrap_decompresses_gzip_url_with_query_string(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, valid_sqlite_payload: bytes
) -> None:
    url = "https://storage.example/stratos.sqlite.gz?signature=two"
    _fake_urlopen(monkeypatch, gzip.compress(valid_sqlite_payload))
    target = tmp_path / "stratos.sqlite"

    assert db_bootstrap.bootstrap_database(target, url) == target
    assert target.read_bytes() == valid_sqlite_payload


def test_bootstrap_does_not_replace_an_existing_database(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, valid_sqlite_payload: bytes
) -> None:
    target = tmp_path / "stratos.sqlite"
    target.write_bytes(valid_sqlite_payload)

    def unexpected_download(*args: object, **kwargs: object) -> BinaryIO:
        raise AssertionError("existing database should not be downloaded over")

    monkeypatch.setattr(db_bootstrap, "urlopen", unexpected_download)
    assert db_bootstrap.bootstrap_database(target, "https://storage.example/stratos.sqlite") == target
    assert target.read_bytes() == valid_sqlite_payload


def test_bootstrap_without_url_leaves_missing_database_for_local_store(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    monkeypatch.delenv("STRATOS_DB_URL", raising=False)
    target = tmp_path / "stratos.sqlite"

    assert db_bootstrap.bootstrap_database(target) is None
    assert not target.exists()


@pytest.mark.parametrize(
    ("url", "payload"),
    [
        ("https://storage.example/stratos.sqlite", b"not sqlite"),
        ("https://storage.example/stratos.sqlite.gz", b"not gzip"),
    ],
)
def test_bootstrap_rejects_invalid_download_and_removes_temporary_file(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, url: str, payload: bytes
) -> None:
    _fake_urlopen(monkeypatch, payload)
    target = tmp_path / "nested" / "stratos.sqlite"

    with pytest.raises(RuntimeError, match="Unable to bootstrap STRATOS database"):
        db_bootstrap.bootstrap_database(target, url)

    assert not target.exists()
    assert list(target.parent.iterdir()) == []


def test_bootstrap_rejects_valid_but_empty_sqlite_database(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    empty_database = tmp_path / "empty.sqlite"
    connection = sqlite3.connect(empty_database)
    connection.execute("CREATE TABLE unrelated (id INTEGER PRIMARY KEY)")
    connection.commit()
    connection.close()
    _fake_urlopen(monkeypatch, empty_database.read_bytes())
    target = tmp_path / "nested" / "stratos.sqlite"

    with pytest.raises(RuntimeError, match="missing the series table"):
        db_bootstrap.bootstrap_database(target, "https://storage.example/stratos.sqlite")

    assert not target.exists()
    assert list(target.parent.iterdir()) == []


def test_bootstrap_wraps_download_failures_and_removes_temporary_file(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    def fail_download(url: str, timeout: int) -> BinaryIO:
        raise OSError("network unavailable")

    monkeypatch.setattr(db_bootstrap, "urlopen", fail_download)
    target = tmp_path / "nested" / "stratos.sqlite"

    with pytest.raises(RuntimeError, match="network unavailable"):
        db_bootstrap.bootstrap_database(target, "https://storage.example/stratos.sqlite")

    assert not target.exists()
    assert list(target.parent.iterdir()) == []


def test_cors_allows_configured_local_and_vercel_origins_but_not_other_hosts() -> None:
    client = TestClient(main.app)
    origins = (
        "http://localhost:3000",
        "http://localhost:3001",
        "http://127.0.0.1:3000",
        "http://127.0.0.1:3001",
        "https://stratos-preview-abc.vercel.app",
    )
    for origin in origins:
        response = client.options(
            "/api/health",
            headers={"Origin": origin, "Access-Control-Request-Method": "GET"},
        )
        assert response.headers.get("access-control-allow-origin") == origin

    for origin in ("http://preview.vercel.app", "https://vercel.app.attacker.example"):
        response = client.options(
            "/api/health",
            headers={"Origin": origin, "Access-Control-Request-Method": "GET"},
        )
        assert "access-control-allow-origin" not in response.headers


def test_cors_origin_list_parses_comma_separated_values_and_ignores_blanks() -> None:
    assert main._configured_cors_origins(" https://one.example/ , , https://two.example ") == [
        "https://one.example",
        "https://two.example",
    ]


def test_app_startup_runs_database_bootstrap(monkeypatch: pytest.MonkeyPatch) -> None:
    calls: list[bool] = []
    monkeypatch.setattr(main, "bootstrap_database", lambda: calls.append(True))

    with TestClient(main.app):
        pass

    assert calls == [True]
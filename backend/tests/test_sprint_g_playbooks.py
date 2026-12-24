from __future__ import annotations

from fastapi.testclient import TestClient

from backend.app.main import app


client = TestClient(app)


def test_playbook_crud_lifecycle() -> None:
    listed = client.get("/api/playbooks")
    assert listed.status_code == 200
    assert listed.json()["count"] >= 2

    created = client.post(
        "/api/playbooks",
        json={
            "name": "Pytest Smoke Execute",
            "map_name": "Ascent",
            "team": "Cloud9",
            "side": "attack",
            "notes": "Test note",
            "payload": {"tokens": [], "triggers": []},
        },
    )
    assert created.status_code == 200
    pid = created.json()["id"]

    deleted = client.delete(f"/api/playbooks/{pid}")
    assert deleted.status_code == 200
    assert deleted.json()["deleted"] is True

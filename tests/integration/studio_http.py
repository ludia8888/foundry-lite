"""Shared authenticated Studio HTTP fixture and commands."""

from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from foundry_lite.application.foundry import FoundryLite
from foundry_lite.infrastructure import schema as db
from foundry_lite_api import runtime
from foundry_lite_api.main import app
from sqlalchemy import select

ROOT = "/api/aip/studio"
FILES = ROOT + "/files"
DRAFT = FILES + "/orders-agent"
SAVE = DRAFT + "/versions"
PUBLIC = FILES + "/published-orders"
PUBLISH = PUBLIC + "/publish"
AUTHOR = {"X-Tenant-ID": "tenant-demo", "X-User-ID": "anna", "X-Roles": "data_engineer"}
OTHER = {"X-User-ID": "bert", "X-Roles": "viewer"}
INSTRUCTION = "private-instruction-marker"
QUESTION = "private-question-marker"


@pytest.fixture(name="api")
def studio_client(foundry: FoundryLite, monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> TestClient:
    monkeypatch.setenv("FOUNDRY_LITE_HOME", str(tmp_path / "request-runtime"))
    monkeypatch.setattr(runtime, "foundry", foundry)
    return TestClient(app, headers=AUTHOR)


def write(
    api: TestClient,
    path: str,
    key: str,
    body: dict | None = None,
    *,
    headers: dict | None = None,
    method: str = "POST",
    status: int = 200,
) -> dict:
    response = api.request(method, path, json=body, headers={"Idempotency-Key": key, **(headers or {})})
    assert response.status_code == status, response.text
    assert response.headers["X-Request-ID"]
    return response.json()


def project(api: TestClient) -> tuple[str, str]:
    pid = write(api, "/api/projects", "project", {"displayName": "Operations"})["project"]["id"]
    return pid, f"/api/projects/{pid}/grants/user/bert"


def draft(revision: int = 0, **overrides: Any) -> dict:
    return {
        "kind": "agent",
        "expectedRevision": revision,
        "name": "Orders",
        "description": "Inspect orders",
        "definition": {"systemPrompt": INSTRUCTION, "modelAlias": "default-completion", **overrides},
    }


def publication(revision: int = 1, version: int = 0) -> dict:
    return {
        "sourceRef": "orders-agent",
        "sourceRevision": revision,
        "expectedVersion": version,
        "name": "Published orders",
    }


def assert_studio_events(foundry: FoundryLite, events: list[str]) -> None:
    with foundry.engine.begin() as conn:
        for table in (db.audit_events, db.outbox_events):
            rows = conn.execute(select(table).where(table.c.event_type.like("aip.studio.%"))).mappings().all()
            assert sorted(row["event_type"] for row in rows) == sorted("aip.studio." + e for e in events)
            assert INSTRUCTION not in str(rows) and QUESTION not in str(rows)
        commands = conn.execute(select(db.resource_idempotency_records)).mappings().all()
        assert INSTRUCTION not in str(commands) and QUESTION not in str(commands)


START = DRAFT + "/sessions"
PREVIEW = {"version": 1, "origin": "preview"}
CHAT = {"version": 1, "origin": "manager"}


def open_path(result: dict) -> str:
    return ROOT + "/sessions/" + result["session"]["id"]


def send(revision: int, text: str = QUESTION) -> dict:
    return {"operation": "message", "expectedRevision": revision, "message": text}

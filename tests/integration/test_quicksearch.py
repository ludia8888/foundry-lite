"""Cross-surface discovery must never manufacture grants, rows or catalog registrations."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from foundry_lite.application.foundry import FoundryLite
from foundry_lite_api import runtime
from foundry_lite_api.main import app

from tests.conftest import prepare_indexed_demo

URL = "/api/resources/quicksearch"
ADMIN = {"X-Tenant-ID": "tenant-demo", "X-User-ID": "search-owner", "X-Roles": "admin"}
VIEWER = {**ADMIN, "X-User-ID": "search-viewer", "X-Roles": "viewer"}


@pytest.fixture
def browser(foundry: FoundryLite, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.setattr(runtime, "foundry", foundry)
    return TestClient(app, headers=VIEWER)


def test_jump_only_matches_titles_while_full_search_checks_visible_columns_and_identifiers(
    browser: TestClient,
    foundry: FoundryLite,
) -> None:
    prepare_indexed_demo(foundry)
    initial = browser.get("/api/resources").json()

    def search(text: str, mode: str = "jump", headers: dict[str, str] = VIEWER):
        response = browser.post(URL, headers=headers, json={"query": text, "mode": mode})
        assert response.status_code == 200, response.text
        return response.json()["items"]

    orders = search("clean.orders")
    assert orders[0]["title"] == "clean.orders"
    assert "storage_uri" not in str(orders)
    assert not search("amount")
    full = search("amount", "full")
    assert any("amount" in h["matchedColumns"] for h in full if h["category"] == "datasets")
    assert not [h for h in search("margin", "full") if h.get("matchedColumns")]
    assert any("margin" in h.get("matchedColumns", []) for h in search("margin", "full", ADMIN))
    assert not search("C-101")
    assert any(h.get("objectId") == "C-101" for h in search("C-101", "full"))
    customer = search("bLuE rIvEr")[0]
    assert customer["title"] == "Blue River Retail" and customer["objectId"] == "C-101"
    assert "properties" not in customer
    assert browser.get("/api/resources").json() == initial


def test_query_scope_pagination_and_empty_tenant(browser: TestClient, foundry: FoundryLite) -> None:
    prepare_indexed_demo(foundry)
    response = browser.post(URL, json={"limit": 1}).json()
    assert response["isLimited"] and len(response["items"]) == 1
    assert sum(response["counts"].values()) > 1
    for headers in [{"X-Tenant-ID": "other"}, {"X-Roles": "unknown"}]:
        result = browser.post(URL, json={"mode": "full", "query": "acme"}, headers=headers)
        assert result.status_code == 200, result.text
        assert result.json()["items"] == []
    for payload in [{"limit": 0}, {"limit": 201}, {"query": "a" * 257}, {"mode": "sql"}, {"tenantId": "other"}]:
        assert browser.post(URL, json=payload).status_code == 422


def test_files_follow_grants_favorites_and_trash_and_never_expose_raw_metadata(browser: TestClient) -> None:
    project = browser.post(
        "/api/projects",
        headers={**ADMIN, "Idempotency-Key": "quick-project"},
        json={"displayName": "Radar", "metadata": {}},
    ).json()["project"]
    project_id = project["id"]
    resource = browser.post(
        "/api/resources/register",
        headers={**ADMIN, "Idempotency-Key": "quick-item"},
        json={
            "displayName": "Northwind",
            "projectId": project_id,
            "resourceType": "workshop_module",
            "sourceSurface": "workshop",
            "sourceRef": "northwind",
            "operationsPath": "/workshop",
            "metadata": {"tags": ["operations"], "extra": "unpublished-note", "description": "region dashboard"},
        },
    )
    assert resource.status_code == 200, resource.text
    rid = resource.json()["resource"]["rid"]
    assert browser.post(URL, json={}).json()["items"] == []
    for role in ["discoverer", "viewer"]:
        grant = browser.put(
            f"/api/projects/{project_id}/grants/user/search-viewer",
            headers={**ADMIN, "Idempotency-Key": "quick-grant-" + role},
            json={"role": role},
        )
        assert grant.status_code == 200, grant.text
        result = browser.post(URL, json={"query": "operations", "mode": "full", "projectId": project_id})
        assert result.status_code == 200, result.text
        if role == "discoverer":
            assert result.json()["items"] == []
    assert "unpublished-note" not in result.text
    assert result.json()["items"][0]["rid"] == rid
    assert not browser.post(URL, json={"query": "operations"}).json()["items"]
    assert (
        browser.put(f"/api/resources/{rid}/favorite", headers={"Idempotency-Key": "search-favorite"}).status_code == 200
    )
    favorites = browser.post(URL, json={"onlyFavorites": True}).json()["items"]
    assert [item["rid"] for item in favorites] == [rid]
    assert not browser.post(URL, json={"onlyFavorites": True}, headers=ADMIN).json()["items"]
    assert (
        browser.post(f"/api/resources/{rid}/trash", headers={**ADMIN, "Idempotency-Key": "search-trash"}).status_code
        == 200
    )
    assert not browser.post(URL, json={"query": "Northwind"}).json()["items"]
    assert browser.post(URL, json={"onlyTrashed": True}).json()["items"][0]["rid"] == rid


def test_scoped_object_search_limits_candidates_and_never_falls_back_to_files(
    browser: TestClient, foundry: FoundryLite
) -> None:
    prepare_indexed_demo(foundry)
    original = browser.get("/api/resources").json()

    def results(key: str, types: list[str], **options: object) -> dict:
        response = browser.post(URL, json={"query": key, "mode": "full", "objectTypes": types, **options})
        assert response.status_code == 200, response.text
        return response.json()

    customers = results("blue river", ["Customer"])
    assert customers["counts"] == {"datasets": 0, "objects": 1, "files": 0, "apps": 0}
    assert customers["items"][0]["objectId"] == "C-101"
    assert "properties" not in customers["items"][0]
    for item in results("C-101", ["Order"])["items"]:
        assert item["ref"] == "Order" and item["kind"] == "object"
    assert results("Blue River", ["Order"])["items"] == []
    assert results("clean.orders", ["Customer", "Order"])["items"] == []
    assert results("Blue River", ["unknown"])["items"] == []
    assert results("Blue River", ["[LOG] ApproveOrder"])["items"] == []
    assert results("C-", ["Customer"], limit=1)["isLimited"]
    assert browser.get("/api/resources").json() == original


def test_explicit_object_search_rejects_accidental_broadening_and_ignores_hidden_types(
    browser: TestClient, foundry: FoundryLite
) -> None:
    prepare_indexed_demo(foundry)
    payload = {"query": "Acme", "mode": "full", "objectTypes": ["Customer"]}
    for types in [None, [], [1], "Order", ["Order"] * 251]:
        assert browser.post(URL, json={**payload, "objectTypes": types}).status_code == 422
    overrides: list[dict[str, object]] = [
        {"query": ""},
        {"objectTypes": ["Customer", "Customer"]},
        {"objectTypes": [" "]},
        {"mode": "jump"},
        {"projectId": "p"},
        {"onlyFavorites": True},
        {"onlyTrashed": True},
    ]
    for invalid in overrides:
        assert browser.post(URL, json={**payload, **invalid}).status_code == 400
    for headers in [{"X-Tenant-ID": "other"}, {"X-Roles": "unknown"}]:
        response = browser.post(URL, headers=headers, json=payload)
        assert response.status_code == 200 and response.json()["items"] == []

"""Linked exploration uses actual visible relationships without creating a saved list."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from foundry_lite.application.foundry import FoundryLite
from foundry_lite_api import runtime
from foundry_lite_api.main import app

from tests.conftest import prepare_indexed_demo

ROUTE = "/api/object-sets/search-around"
HEADERS = {"X-Tenant-ID": "tenant-demo", "X-User-ID": "explorer", "X-Roles": "viewer"}


@pytest.fixture
def explorer(monkeypatch: pytest.MonkeyPatch, foundry: FoundryLite) -> TestClient:
    prepare_indexed_demo(foundry)
    monkeypatch.setattr(runtime, "foundry", foundry)
    return TestClient(app, headers=HEADERS)


def test_search_around_keeps_the_starting_filter_and_never_persists_a_list(explorer: TestClient) -> None:
    payload = {
        "fromObjectType": "Customer",
        "linkTypes": ["OrderCustomer"],
        "filter": {"property": "customerId", "op": "eq", "value": "C-100"},
    }
    before = explorer.get("/api/object-sets").json()
    result = explorer.post(ROUTE, json=payload)
    assert result.status_code == 200, result.text
    assert result.json()["objectType"] == "Order"
    assert set(result.json()["objectIds"]) == {"O-1001", "O-1003"}
    assert "items" not in result.json()
    assert explorer.get("/api/object-sets").json() == before
    back = explorer.post(ROUTE, json={**payload, "linkTypes": ["OrderCustomer", "OrderCustomer"]})
    assert back.json()["objectIds"] == ["C-100"]
    empty = explorer.post(ROUTE, json={**payload, "filter": {"property": "customerId", "op": "eq", "value": "X"}})
    assert empty.json()["count"] == 0
    assert empty.json()["objectIds"] == []


def test_search_around_enforces_all_access_paths(explorer: TestClient) -> None:
    payload = {"fromObjectType": "Order", "linkTypes": ["OrderCustomer"]}
    assert explorer.post(ROUTE, json=payload, headers={"X-Roles": "unknown"}).status_code == 403
    assert explorer.post(ROUTE, json=payload, headers={"X-Tenant-ID": "other"}).status_code == 404
    assert explorer.post(ROUTE, json={**payload, "linkTypes": []}).status_code == 422
    assert explorer.post(ROUTE, json={**payload, "linkTypes": ["OrderCustomer"] * 4}).status_code == 422
    bad = explorer.post(ROUTE, json={**payload, "linkTypes": ["unknown"]})
    assert bad.status_code == 400 and bad.json()["detail"]["request_id"]
    masked = explorer.post(ROUTE, json={**payload, "filter": {"property": "margin", "op": "gte", "value": 1}})
    assert masked.status_code == 400 and masked.json()["detail"]["request_id"]
    assert "masked property" in masked.json()["detail"]["message"]

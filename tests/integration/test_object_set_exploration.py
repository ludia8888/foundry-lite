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


def test_home_summaries_omit_rows_and_private_definitions(
    explorer: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from foundry_lite.application.services.object_store.sets import ObjectSetsService

    resource = "/api/object-sets"
    private = {
        "name": "고객 실습",
        "objectType": "Customer",
        "setType": "static",
        "ids": ["C-100"],
        "visibility": "private",
    }
    public = {
        "name": "주문 목록",
        "objectType": "Order",
        "setType": "dynamic",
        "filter": {"property": "orderId", "op": "eq", "value": "O-1001"},
        "visibility": "public",
    }
    for payload in [private, public]:
        created = explorer.post(resource, json=payload, headers={"X-Roles": "data_engineer"})
        assert created.status_code == 200, created.text
    members = explorer.get(resource).json()["items"]
    assert any("C-100" in row["objectIds"] for row in members)

    def unexpected(*args: object, **kwargs: object) -> None:
        pytest.fail("a summary must not navigate object IDs or evaluate stored filters")

    monkeypatch.setattr(ObjectSetsService, "_object_set_members", unexpected)
    url = resource + "?view=summary"
    response = explorer.get(url)
    assert response.status_code == 200, response.text
    items = response.json()["items"]
    assert {r["name"] for r in items} == {"고객 실습", "주문 목록"}
    assert all(
        set(r) == {"id", "objectType", "name", "setType", "accessScope", "lifecycle", "createdAt"} for r in items
    )
    assert all(s not in response.text for s in ("C-100", "O-1001", "orderId", "ownerUserId"))
    one = explorer.get(url + "&objectType=Customer").json()
    assert [r["name"] for r in one["items"]] == ["고객 실습"]
    other = explorer.get(url, headers={"X-User-ID": "other"}).json()
    assert [r["name"] for r in other["items"]] == ["주문 목록"]
    assert explorer.get(url, headers={"X-Tenant-ID": "another"}).json()["items"] == []
    assert explorer.get(url, headers={"X-Roles": "unknown"}).status_code == 403
    assert explorer.get(resource + "?view=invalid").status_code == 422

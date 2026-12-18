"""Check producer identity and real connected datasets through the API used by Data Lineage."""

from __future__ import annotations

from dataclasses import replace

import pytest
from fastapi.testclient import TestClient
from foundry_lite.application.foundry import FoundryLite
from foundry_lite.domain.context import demo_admin_context
from foundry_lite.domain.errors import PermissionDenied
from foundry_lite_api import runtime
from foundry_lite_api.main import app

from tests.conftest import DEMO_ROOT, prepare_indexed_demo

BASE = "/api/operations/lineage"
HEADERS = {"X-Tenant-ID": "tenant-demo", "X-User-ID": "observer", "X-Roles": "data_engineer,finance"}


@pytest.fixture
def browser(monkeypatch: pytest.MonkeyPatch, foundry: FoundryLite) -> TestClient:
    monkeypatch.setattr(runtime, "foundry", foundry)
    prepare_indexed_demo(foundry)
    return TestClient(app, headers=HEADERS)


def _dataset(graph: dict, ref: str) -> dict:
    return next(d for d in graph["datasets"] if d["namespace"] + "." + d["name"] == ref)


def _query(client: TestClient, path: str = "/graph", **params: str) -> dict:
    response = client.get(BASE + path, params=params)
    assert response.status_code == 200, response.text
    return response.json()


def test_graph_pins_the_consumed_input_when_the_latest_source_changes(
    foundry: FoundryLite, browser: TestClient
) -> None:
    graph = _query(browser)
    source = _dataset(graph, "raw.erp_orders")
    target = _dataset(graph, "clean.orders")
    previous = source["version"]["id"]
    assert "storage_uri" not in str(graph) and "manifest_uri" not in str(graph)
    assert not graph["isLimited"]
    assert source["transactionType"] == "SNAPSHOT"
    assert "risk_score" in target["columns"]
    edge = next(e for e in graph["links"] if e["targetVersionId"] == target["version"]["id"])
    assert edge["sourceVersionId"] == previous
    assert edge["sourceDatasetId"] == source["id"]
    current = foundry.datasets.upload_csv(
        "raw.erp_orders", str(DEMO_ROOT / "data" / "orders.csv"), ctx=demo_admin_context()
    )
    fresh = _query(browser)
    assert _dataset(fresh, "raw.erp_orders")["version"]["id"] == current.version_id
    assert edge in fresh["links"]
    assert edge["sourceVersionId"] != current.version_id
    pinned = _query(browser, versionId=previous)
    assert pinned["pinnedVersionId"] == previous
    assert _dataset(pinned, "raw.erp_orders")["version"]["id"] == previous
    foundry.transforms.run("clean_orders", ctx=demo_admin_context())
    rebuilt = _query(browser)
    assert edge not in rebuilt["links"]
    assert edge in _query(browser, versionId=target["version"]["id"])["links"]


def test_logic_matches_only_the_producing_run_and_has_no_paths(browser: TestClient) -> None:
    graph = _query(browser)
    output = _dataset(graph, "clean.orders")["version"]["id"]
    result = _query(browser, "/logic", versionId=output)
    assert result["reason"] is None, result
    assert result["runId"] == next(e["runId"] for e in graph["links"] if e["targetVersionId"] == output)
    assert result["transform"] == "clean_orders"
    assert len(result["sourceHash"]) == 64
    assert "/Users/" not in str(result)
    assert "entrypoint" not in str(result)
    risk = next(item for item in result["columns"] if item["column"] == "risk_score")
    assert risk["inputs"] == [{"datasetRef": "raw.erp_orders", "column": "amount"}]
    assert "CASE" in risk["expression"]
    source = _dataset(graph, "raw.erp_orders")["version"]["id"]
    assert _query(browser, "/logic", versionId=source)["reason"] == "no_transform"


def test_graph_and_logic_respect_read_roles_and_tenant_isolation(browser: TestClient, foundry: FoundryLite) -> None:
    graph = _query(browser, branch="other")
    output = _dataset(graph, "clean.orders")["version"]
    assert output["branch"] == "main" and graph["branch"] == "other"
    masked = browser.get(BASE + "/graph", headers={"X-Roles": "data_engineer"}).json()
    assert "margin" not in _dataset(masked, "clean.orders")["columns"]
    logic = browser.get(BASE + "/logic", headers={"X-Roles": "data_engineer"}, params={"versionId": output["id"]})
    assert logic.status_code == 200
    assert "margin" not in str(logic.json()) and logic.json()["sql"] is None
    for path in ["/graph", "/logic"]:
        response = browser.get(BASE + path, headers={"X-Roles": "viewer"}, params={"versionId": output["id"]})
        assert response.status_code == 403
        assert (
            browser.get(
                BASE + path, headers={"X-Tenant-ID": "elsewhere"}, params={"versionId": output["id"]}
            ).status_code
            == 404
        )
        assert browser.get(BASE + path, params={"versionId": "missing"}).status_code == 404
    assert browser.get(BASE + "/graph", params={"branch": ""}).status_code == 422
    assert not browser.get(BASE + "/graph", headers={"X-Tenant-ID": "elsewhere"}).json()["datasets"]
    with pytest.raises(PermissionDenied):
        foundry.operations.lineage_graph(ctx=replace(demo_admin_context(), application_id="scoped-app"))

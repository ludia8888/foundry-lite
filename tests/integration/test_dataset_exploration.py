"""End-to-end contracts for the same version across history, preview and exploration."""

from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from foundry_lite.application.foundry import FoundryLite
from foundry_lite.domain.context import demo_admin_context
from foundry_lite_api import runtime
from foundry_lite_api.main import app

from tests.conftest import prepare_indexed_demo

BASE = "/api/datasets/clean/sales"
HEADERS = {"X-Tenant-ID": "tenant-demo", "X-User-ID": "reader", "X-Roles": "viewer"}


@pytest.fixture
def browser(monkeypatch: pytest.MonkeyPatch, foundry: FoundryLite) -> TestClient:
    monkeypatch.setattr(runtime, "foundry", foundry)
    return TestClient(app, headers=HEADERS)


@pytest.fixture
def version_ids(foundry: FoundryLite, tmp_path: Path) -> tuple[str, str]:
    ctx = demo_admin_context()
    foundry.datasets.ensure("clean.sales", primary_key=["id"], ctx=ctx)
    source = tmp_path / "sales.csv"
    source.write_text("id,amount,city\nS0,1,Paris\n", encoding="utf-8")
    first = foundry.datasets.upload_csv("clean.sales", source, ctx=ctx)
    source.write_text(
        "id,amount,city\n" + "".join(f"S{i},{i},Paris\n" for i in range(60)) + "S60,60,Seoul\nS61,61,\n",
        encoding="utf-8",
    )
    second = foundry.datasets.upload_csv("clean.sales", source, ctx=ctx)
    return first.version_id, second.version_id


def test_preview_and_explore_read_the_selected_commit(browser: TestClient, version_ids: tuple[str, str]) -> None:
    first, second = version_ids
    old = browser.get(f"{BASE}/preview", params={"version": first})
    assert old.status_code == 200
    assert old.json() == [{"id": "S0", "amount": 1, "city": "Paris"}]
    assert len(browser.get(f"{BASE}/preview").json()) == 62
    assert browser.get(f"{BASE}/preview", params={"version": "absent"}).status_code == 404
    assert browser.get(f"{BASE}/preview", params={"version": second, "limit": 1}).json()[0]["amount"] == 0
    result = browser.post(f"{BASE}/explore", json={"version": first, "profile": "city"})
    assert result.status_code == 200
    assert result.json()["versionId"] == first
    assert result.json()["rows"] == old.json()


def test_full_query_filters_sorts_pages_and_profiles_beyond_sample(
    browser: TestClient, version_ids: tuple[str, str]
) -> None:
    response = browser.post(
        f"{BASE}/explore",
        json={
            "version": version_ids[1],
            "filters": [{"column": "amount", "operator": "gte", "value": 58}],
            "sort": {"column": "amount", "direction": "desc"},
            "limit": 2,
            "offset": 1,
            "profile": "city",
        },
    )
    assert response.status_code == 200, response.text
    data = response.json()
    assert (data["rowCount"], data["filteredRowCount"]) == (62, 4)
    assert [row["id"] for row in data["rows"]] == ["S60", "S59"]
    assert data["profile"]["nullCount"] == 1
    assert data["profile"]["distinctCount"] == 2
    assert data["profile"]["values"] == [{"value": "Paris", "count": 2}, {"value": "Seoul", "count": 1}]
    selected = browser.post(
        f"{BASE}/explore",
        json={
            "filters": [{"column": "city", "operator": "eq", "value": "Seoul"}],
            "profile": "amount",
        },
    ).json()
    assert selected["rows"] == [{"id": "S60", "amount": 60, "city": "Seoul"}]
    assert selected["profile"]["mean"] == 60
    assert selected["profile"]["min"] == selected["profile"]["max"] == 60


@pytest.mark.parametrize(
    ("field", "value", "status"),
    [
        ("version", "unrelated", 404),
        ("sort", {"column": "not_present", "direction": "asc"}, 400),
        ("profile", "not_present", 400),
        ("filters", [{"column": "city", "operator": "gt", "value": 2}], 400),
        ("limit", 1001, 422),
        ("offset", -1, 422),
    ],
)
def test_invalid_exploration_is_rejected_with_request_id(
    browser: TestClient, version_ids: tuple[str, str], field: str, value: object, status: int
) -> None:
    response = browser.post(f"{BASE}/explore", json={field: value})
    assert response.status_code == status, response.text
    assert response.json()["detail"]["request_id"]


def test_exploration_respects_viewer_masking_and_tenant_scope(browser: TestClient, foundry: FoundryLite) -> None:
    prepare_indexed_demo(foundry)
    url = "/api/datasets/clean/orders/explore"
    result = browser.post(url, json={})
    assert result.status_code == 200
    assert all(row["margin"] == "***MASKED***" for row in result.json()["rows"])
    for payload in [
        {"profile": "margin"},
        {"sort": {"column": "margin", "direction": "asc"}},
        {"filters": [{"column": "margin", "operator": "gt", "value": 0}]},
    ]:
        assert browser.post(url, json=payload).status_code == 403
    assert browser.post(url, json={}, headers={"X-Tenant-ID": "another"}).status_code == 404
    assert browser.post(url, json={}, headers={"X-Roles": "unknown"}).status_code == 403

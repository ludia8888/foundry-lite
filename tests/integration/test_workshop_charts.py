"""Persistent chart options, scoped filters and restricted publication via the real API."""

from typing import Any

import pytest
from fastapi.testclient import TestClient
from foundry_lite.application.foundry import FoundryLite

from tests.integration.test_workshop_versions import (
    BASE,
    OTHER,
    REGISTER,
    SAVE,
    evidence,
    publication,
    save,
    write,
)
from tests.integration.test_workshop_versions import api as api


def _widgets(body: dict) -> list[dict[str, Any]]:
    config = {
        "objectApiName": "Order",
        "groupByProperty": "customerId",
        "seriesProperty": "status",
        "chartOptions": {"showLabels": False, "segmentMode": "percentage", "filterWidgetIds": ["orders", "metric"]},
    }
    widgets = [
        {"id": "byCustomer", "kind": "barChart", "config": config},
        {"id": "orders", "kind": "objectTable", "config": {"objectApiName": "Order"}},
        {"id": "metric", "kind": "metricCard", "config": {"objectApiName": "Order"}},
    ]
    body.get("metadata", body)["definition"]["page"]["sections"][0]["widgets"] = widgets
    return widgets


def test_chart_wiring_does_not_store_runtime_selections(api: TestClient, foundry: FoundryLite) -> None:
    body = publication()
    widgets = _widgets(body)
    result = write(api, REGISTER, "version", body)
    assert result == write(api, REGISTER, "version", body)
    current = api.get(BASE + "?published=true").json()
    assert current["definition"]["page"]["sections"][0]["widgets"] == widgets
    update = save(1)
    draft = _widgets(update)
    draft[0]["config"]["chartOptions"]["segmentMode"] = "grouped"
    write(api, SAVE, "unauthorized", update, headers=OTHER, status=403)
    write(api, SAVE, "new", update)
    assert api.get(BASE + "?published=true").json()["publishedVersion"] == 1
    write(api, SAVE + "/2/publish", "confirm", {"expectedRevision": 2})
    assert api.get(BASE + "?published=true").json()["definition"]["pages"][0]["sections"][0]["widgets"] == draft
    evidence(foundry, ["save_and_publish", "save", "publish"])


@pytest.mark.parametrize(
    "field,value",
    [
        ("showLabels", "true"),
        ("legendPosition", "middle"),
        ("legendPosition", False),
        ("showLabels", 0),
        ("segmentMode", "bubble"),
        ("filterWidgetIds", "orders"),
        ("filterWidgetIds", ["orders", "orders"]),
        ("filterWidgetIds", [""]),
        ("filterWidgetIds", [1]),
        ("selectedKeys", ["hidden"]),
    ],
)
def test_malformed_chart_settings_cannot_enter_history(api: TestClient, field: str, value: object) -> None:
    body = save()
    _widgets(body)[0]["config"]["chartOptions"][field] = value
    write(api, SAVE, "invalid", body, status=400)
    assert api.get(BASE).json()["headVersion"] == 0


@pytest.mark.parametrize("problem", ["missing", "ambiguous", "cycle", "axis", "type", "other-page", "source"])
def test_broken_chart_targets_can_be_repaired_but_cannot_be_published(
    api: TestClient, foundry: FoundryLite, problem: str
) -> None:
    original = publication()
    _widgets(original)
    write(api, REGISTER, "first", original)
    new = save(1)
    widgets = _widgets(new)
    if problem == "missing":
        widgets.pop()
    elif problem == "ambiguous":
        new["definition"]["page"]["sections"].append({"id": "also", "widgets": [dict(widgets[2])]})
    elif problem == "cycle":
        widgets[1]["kind"] = "barChart"
    elif problem == "axis":
        widgets[0]["config"]["groupByProperty"] = None
    elif problem == "type":
        widgets[1]["config"]["objectApiName"] = "Customer"
    elif problem == "other-page":
        section = {"id": "b", "widgets": [widgets.pop()]}
        new["definition"]["pages"].append({"id": "p2", "name": "Other", "sections": [section]})
    else:
        new["definition"]["page"]["sections"].append({"id": "also", "widgets": [dict(widgets[0])]})
    write(api, SAVE, "incomplete", new)
    write(api, SAVE + "/2/publish", "confirm", {"expectedRevision": 2}, status=400)
    broken = publication(2)
    broken["metadata"]["definition"] = new["definition"]
    write(api, REGISTER, "corrected", broken, status=400)
    assert api.get(BASE + "?published=true").json()["publishedVersion"] == 1
    repaired = publication(2)
    _widgets(repaired)
    assert write(api, REGISTER, "corrected", repaired)["publishedVersion"] == 3
    evidence(foundry, ["save_and_publish", "save", "save_and_publish"])

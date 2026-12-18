"""Row-specific reviewed action requests via HTTP and the public facade."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from foundry_lite.application.foundry import FoundryLite
from foundry_lite.application.ports.action_repository import ObjectEditRecord
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ConflictDetected, ValidationFailed
from foundry_lite.infrastructure.repositories.action_repository import SqlAlchemyActionRepository
from foundry_lite_api import runtime
from foundry_lite_api.main import app

from tests.integration.test_action_batch_apply import (
    _batch_edit_rows,
    _prepare_demo_with_ontology,
    _review_ontology,
    _rows_for_key,
)

PREVIEW = "/api/actions/ApproveOrder/preview-batch"
SUBMIT = "/api/actions/ApproveOrder/apply-batch"
KEY = "review-both-orders"
HEADERS = {"Idempotency-Key": KEY}
ORDERS = ["O-1002", "O-1001"]


def _targets(foundry: FoundryLite, ctx: RequestContext) -> list[dict]:
    return [
        {
            "objectId": key,
            "expectedObjectVersion": foundry.objects.get("Order", key, ctx=ctx)["objectVersion"],
            "params": {"reason": "specific value " + key},
        }
        for key in ORDERS
    ]


@pytest.fixture
def screen(foundry: FoundryLite, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> tuple[TestClient, RequestContext]:
    ctx = _prepare_demo_with_ontology(foundry, _review_ontology(tmp_path))
    monkeypatch.setenv("FOUNDRY_LITE_HOME", str(tmp_path / "api"))
    monkeypatch.setattr(runtime, "foundry", foundry)
    headers = {"X-Tenant-ID": ctx.tenant_id, "X-User-ID": "row-editor", "X-Roles": "ops_manager"}
    return TestClient(app, headers=headers), ctx


def test_row_review_binds_actor_order_values_and_row_versions(
    foundry: FoundryLite, screen: tuple[TestClient, RequestContext]
) -> None:
    api, ctx = screen
    rows = _targets(foundry, ctx)
    body = {"objectType": "Order", "targets": rows, "params": {}}
    snapshot = foundry.operations.list_runs(ctx=ctx)
    preview = api.post(PREVIEW, json=body)
    assert preview.status_code == 200, preview.text
    result = preview.json()
    assert result["result"] == "VALID" and len(result["planHash"]) == 64
    assert [row["objectId"] for row in result["targets"]] == ORDERS
    assert "specific value" not in str(result) and set(result["changedProperties"]) == {"status", "operatorNote"}
    _require_review(api, body, rows, result["planHash"])
    for category in ("actionRuns", "objectEdits"):
        assert foundry.operations.list_runs(ctx=ctx)[category] == snapshot[category]
    reviewed = {**body, "expectedPlanHash": result["planHash"]}
    response = api.post(SUBMIT, headers=HEADERS, json=reviewed)
    assert response.status_code == 200, response.text
    replay = api.post(SUBMIT, headers=HEADERS, json=reviewed).json()
    assert replay["idempotentReplay"] and replay["actionRunId"] == response.json()["actionRunId"]
    assert replay["results"] == response.json()["results"]
    assert api.post(SUBMIT, headers={**HEADERS, "X-Roles": "viewer"}, json=reviewed).status_code == 403
    for target, entry in zip(rows, replay["results"], strict=True):
        order = foundry.objects.get("Order", target["objectId"], ctx=ctx)
        assert order["objectVersion"] == entry["newObjectVersion"] == target["expectedObjectVersion"] + 1
        assert entry["objectId"] == target["objectId"]
        assert entry["patch"]["operatorNote"] == order["properties"]["operatorNote"] == target["params"]["reason"]
    _assert_evidence(foundry, ctx, response.json()["actionRunId"])


def _require_review(api: TestClient, body: dict, rows: list[dict], fingerprint: str) -> None:
    approved = {**body, "expectedPlanHash": fingerprint}
    assert api.post(SUBMIT, json=body, headers=HEADERS).status_code == 400
    assert api.post(SUBMIT, json=approved, headers={**HEADERS, "X-User-ID": "other"}).status_code == 409
    assert api.post(PREVIEW, json=body, headers={"X-Roles": "viewer"}).status_code == 403
    first, second = rows
    for alternative in (
        rows[::-1],
        [first],
        [first, {**second, "params": first["params"]}],
        [{**first, "expectedObjectVersion": first["expectedObjectVersion"] + 1}, second],
        [{**first, "params": second["params"]}, {**second, "params": first["params"]}],
    ):
        response = api.post(SUBMIT, json={**approved, "targets": alternative}, headers=HEADERS)
        assert response.status_code == 409, response.text


def _assert_evidence(foundry: FoundryLite, ctx: RequestContext, run_id: str) -> None:
    runs = foundry.operations.list_runs(ctx=ctx)
    assert len(_rows_for_key(runs, "actionRuns", KEY)) == 1
    assert len(_batch_edit_rows(runs, KEY)) == 2
    audit = [
        event
        for event in runs["auditEvents"]
        if event["event_type"] == "action.run.committed" and event["resource_id"] == run_id
    ]
    assert len(audit) == 1
    assert "changed_properties" in str(audit) and "operatorNote" in str(audit)
    assert "specific value" not in str(audit) and "specific value" not in str(runs["outboxEvents"])


def test_invalid_row_mixed_input_and_changed_plan_cannot_apply_a_subset(
    foundry: FoundryLite, screen: tuple[TestClient, RequestContext]
) -> None:
    api, ctx = screen
    rows = _targets(foundry, ctx)
    body = {"objectType": "Order", "targets": rows, "params": {}}
    bad = {**body, "targets": [rows[0], {**rows[1], "params": {}}]}
    preview = api.post(PREVIEW, json=bad).json()
    assert preview["result"] == "INVALID" and preview["planHash"] is None and not preview["changedProperties"]
    assert [r["code"] for r in preview["targets"]] == [None, "VALIDATION_FAILED"]
    assert "specific value" not in str(preview)
    for invalid in (
        {"params": {"reason": "shared"}},
        {"targets": [rows[0], {**rows[1], "params": None}]},
        {"targets": [{**rows[0], "params": {"reason": ["nested"]}}]},
        {"targets": [{**rows[0], "params": {"reason": {"nested": "string"}}}]},
        {"targets": [{**rows[0], "objectId": str(i)} for i in range(501)]},
    ):
        assert api.post(PREVIEW, json={**body, **invalid}).status_code == 400
    assert _targets(foundry, ctx) == rows
    assert not _rows_for_key(foundry.operations.list_runs(ctx=ctx), "actionRuns", KEY)


def _facade_rows(foundry: FoundryLite, ctx: RequestContext) -> list[dict]:
    return [
        {
            "object_id": item["objectId"],
            "expected_object_version": item["expectedObjectVersion"],
            "params": item["params"],
        }
        for item in _targets(foundry, ctx)
    ]


def test_failing_second_edit_rolls_back_run_and_first_row_then_allows_the_same_reviewed_retry(
    foundry: FoundryLite,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    ctx = _prepare_demo_with_ontology(foundry, _review_ontology(tmp_path))
    rows = _facade_rows(foundry, ctx)
    selection = {"object_type": "Order", "targets": rows, "params": {}, "ctx": ctx}
    before = [foundry.objects.get("Order", key, ctx=ctx) for key in ORDERS]
    snapshot = foundry.operations.list_runs(ctx=ctx)
    review = foundry.actions.preview_batch("ApproveOrder", **selection)
    assert review["result"] == "VALID"
    executed = []
    original = SqlAlchemyActionRepository.insert_object_edit

    def insert_then_fail(self: SqlAlchemyActionRepository, *, transaction: Any, record: ObjectEditRecord) -> None:
        original(self, transaction=transaction, record=record)
        executed.append(record.object_id)
        if len(executed) == 2:
            raise RuntimeError("induced failure at second edit")

    command = {**selection, "expected_plan_hash": review["planHash"], "idempotency_key": KEY}
    with monkeypatch.context() as patch:
        patch.setattr(SqlAlchemyActionRepository, "insert_object_edit", insert_then_fail)
        with pytest.raises(RuntimeError, match="second edit"):
            foundry.actions.apply_batch("ApproveOrder", **command)
    assert executed == sorted(ORDERS)
    assert [foundry.objects.get("Order", key, ctx=ctx) for key in ORDERS] == before
    rolled_back = foundry.operations.list_runs(ctx=ctx)
    for category in ("actionRuns", "objectEdits", "outboxEvents"):
        assert rolled_back[category] == snapshot[category]
    applied = foundry.actions.apply_batch("ApproveOrder", **command)
    assert not applied.get("idempotentReplay")
    _assert_evidence(foundry, ctx, applied["actionRunId"])


def test_facade_forbids_invalid_scalar_inputs_and_stale_rows_before_writing(
    foundry: FoundryLite, tmp_path: Path
) -> None:
    ctx = _prepare_demo_with_ontology(foundry, _review_ontology(tmp_path))
    rows = _facade_rows(foundry, ctx)
    shared = {"object_type": "Order", "params": {}, "ctx": ctx}
    for values in ([1], {"reason": float("inf")}, {"reason": float("nan")}, {1: 2}, {"": 2}, {"reason": ["invalid"]}):
        with pytest.raises(ValidationFailed):
            foundry.actions.preview_batch("ApproveOrder", **shared, targets=[{**rows[0], "params": values}])
    checked = foundry.actions.preview_batch("ApproveOrder", **shared, targets=rows)
    foundry.actions.apply_batch(
        "ApproveOrder",
        object_type="Order",
        targets=[{k: v for k, v in rows[1].items() if k != "params"}],
        params={"reason": "external"},
        ctx=ctx,
        idempotency_key="concurrent",
    )
    with pytest.raises(ConflictDetected):
        foundry.actions.apply_batch(
            "ApproveOrder", **shared, targets=rows, expected_plan_hash=checked["planHash"], idempotency_key=KEY
        )
    assert _facade_rows(foundry, ctx)[0] == rows[0]
    assert foundry.objects.get("Order", ORDERS[1], ctx=ctx)["properties"]["operatorNote"] == "external"
    assert not _batch_edit_rows(foundry.operations.list_runs(ctx=ctx), KEY)

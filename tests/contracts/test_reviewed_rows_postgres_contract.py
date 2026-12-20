"""Exercise duplicate reviewed submissions and opposite row orders on live PostgreSQL."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier

from foundry_lite.application.foundry import FoundryLite
from foundry_lite.domain.context import RequestContext, demo_admin_context
from foundry_lite.domain.errors import ConflictDetected
from foundry_lite.infrastructure.local_runtime import create_local_core_dependencies
from foundry_lite.security.tenant_context import tenant_context

from tests.contracts.conftest import PostgresFixture, skip_if_no_postgres
from tests.integration.test_action_batch_apply import (
    _batch_edit_rows,
    _prepare_demo_with_ontology,
    _review_ontology,
    _rows_for_key,
)

ACTION = "ApproveOrder"
IDS = ("O-1002", "O-1001")


def _review(foundry: FoundryLite, ctx: RequestContext, key: str) -> dict:
    ids = IDS if key == "left" else tuple(reversed(IDS))
    targets = [
        {
            "object_id": item,
            "expected_object_version": foundry.objects.get("Order", item, ctx=ctx)["objectVersion"],
            "params": {"reason": key + " " + item},
        }
        for item in ids
    ]
    preview = foundry.actions.preview_batch(ACTION, object_type="Order", targets=targets, params={}, ctx=ctx)
    assert preview["result"] == "VALID"
    return {
        "object_type": "Order",
        "targets": targets,
        "params": {},
        "ctx": ctx,
        "expected_plan_hash": preview["planHash"],
        "idempotency_key": key,
    }


def _race(foundry: FoundryLite, ctx: RequestContext) -> list[tuple[str, dict | None]]:
    barrier = Barrier(4, timeout=25)
    requests = {key: _review(foundry, ctx, key) for key in ("left", "right")}

    def worker(key: str) -> tuple[str, dict | None]:
        with tenant_context(ctx.tenant_id):
            barrier.wait()
            try:
                return key, dict(foundry.actions.apply_batch(ACTION, **requests[key]))
            except ConflictDetected:
                return key, None

    with ThreadPoolExecutor(max_workers=4) as executor:
        return list(executor.map(worker, ("left", "right", "left", "right")))


@skip_if_no_postgres
def test_opposite_selection_order_and_duplicate_row_inputs_have_one_atomic_winner(
    postgres_fixture: PostgresFixture, tmp_path: Path
) -> None:
    foundry = FoundryLite(
        dependencies=create_local_core_dependencies(
            db_url=postgres_fixture.engine.url.render_as_string(hide_password=False),
            storage_root=tmp_path / "actions",
        )
    )
    try:
        with tenant_context(demo_admin_context().tenant_id):
            ctx = _prepare_demo_with_ontology(foundry, _review_ontology(tmp_path))
            results = _race(foundry, ctx)
            applied = [(k, r) for k, r in results if r is not None and r["status"] == "succeeded"]
            assert len(applied) == 2
            (winner, first), (copied, retry) = applied
            assert winner == copied and first["actionRunId"] == retry["actionRunId"]
            assert first["results"] == retry["results"]
            assert bool(first.get("idempotentReplay")) != bool(retry.get("idempotentReplay"))
            ids = IDS if winner == "left" else tuple(reversed(IDS))
            assert tuple(item["objectId"] for item in first["results"]) == ids
            for row in first["results"]:
                key = row["objectId"]
                order = foundry.objects.get("Order", key, ctx=ctx)
                assert order["properties"]["operatorNote"] == row["patch"]["operatorNote"] == winner + " " + key
                assert order["objectVersion"] == row["newObjectVersion"]
            runs = foundry.operations.list_runs(ctx=ctx)
            loser = "right" if winner == "left" else "left"
            assert len(_batch_edit_rows(runs, winner)) == 2
            assert not _batch_edit_rows(runs, loser)
            # The first rejected write raises. Its duplicate replays the persisted
            # conflict receipt, which is a response but never a successful edit.
            rejected = [r for key, r in results if key == loser]
            assert len(rejected) == 2 and rejected.count(None) == 1
            stored = next(r for r in rejected if r is not None)
            assert stored["status"] == "conflict" and stored["idempotentReplay"]
            assert not stored["results"] and stored["actionRunId"] != first["actionRunId"]
            runs_by_key = {key: _rows_for_key(runs, "actionRuns", key) for key in (winner, loser)}
            assert len(runs_by_key[winner]) == len(runs_by_key[loser]) == 1
            assert runs_by_key[loser][0]["id"] == stored["actionRunId"]
            assert runs_by_key[winner][0]["id"] == first["actionRunId"]
    finally:
        foundry.close()

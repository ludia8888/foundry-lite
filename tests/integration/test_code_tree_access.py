"""Bounded, request-scoped authorization of branch definitions and historical evidence."""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import replace
from typing import Any, cast
from uuid import uuid4

import pytest
from foundry_lite.application.foundry import FoundryLite
from foundry_lite.application.ports.transform_repository import TransformRow
from foundry_lite.application.services.code_commands import BranchStart, FileChange, Head
from foundry_lite.application.services.code_tree_access import tree_access
from foundry_lite.domain.context import RequestContext, demo_admin_context
from foundry_lite.domain.errors import InvariantViolation, NotFound, PermissionDenied
from foundry_lite.infrastructure import schema as db
from sqlalchemy import event, select, update
from sqlalchemy.engine import Engine

from tests.conftest import prepare_indexed_demo

REVIEWER = RequestContext(actor_user_id="reviewer", roles=("ops_manager", "finance"))
LIMITED = RequestContext(actor_user_id="reviewer", roles=("ops_manager",))


@contextmanager
def _statements() -> Iterator[list[str]]:
    reads: list[str] = []

    def collect(conn: Any, cursor: Any, statement: str, parameters: Any, context: Any, executemany: bool) -> None:
        if statement.lstrip().upper().startswith("SELECT"):
            reads.append(statement)

    event.listen(Engine, "before_cursor_execute", collect)
    try:
        yield reads
    finally:
        event.remove(Engine, "before_cursor_execute", collect)


def _branch(foundry: FoundryLite, name: str = "users/analysis") -> Head:
    opened = foundry.code.create_branch(BranchStart(name), ctx=demo_admin_context(), idempotency_key=str(uuid4()))
    return Head(opened["branchId"], opened["commitId"])


def _change(foundry: FoundryLite, head: Head, name: str, source: str, output: str) -> Head:
    change = FileChange(
        name,
        "select order_id, amount from {{ input('" + source + "') }}",
        {"orders": source},
        output,
        "snapshot",
        [],
        "Read order amounts",
    )
    saved = foundry.code.commit(head, change, ctx=demo_admin_context(), idempotency_key=str(uuid4()))
    return Head(saved["branchId"], saved["commitId"])


def _files(foundry: FoundryLite, head: Head, ctx: RequestContext) -> set[str]:
    tree = foundry.code.get_branch(head.branch_id, ctx=ctx)
    return {row["apiName"] for row in cast(list[dict[str, str]], tree["files"])}


def test_wide_sql_tree_batches_reads_without_hiding_a_changed_main_source(foundry: FoundryLite) -> None:
    actor = prepare_indexed_demo(foundry)
    names = [f"review_{index}" for index in range(12)]
    for name in names:
        foundry.datasets.ensure("reports." + name, ctx=actor)
        foundry.transforms.register_sql(
            name,
            ctx=actor,
            sql="select order_id from {{input('clean.orders')}}",
            inputs={"orders": "clean.orders"},
            output_dataset_ref="reports." + name,
        )
    head = _change(foundry, _branch(foundry), "clean_orders", "raw.erp_orders", "clean.orders")
    with _statements() as detail:
        assert set(names) <= _files(foundry, head, REVIEWER)
    with _statements() as impact:
        nodes = foundry.code.impact(head.branch_id, ctx=REVIEWER)["nodes"]
    assert len(detail) <= 12 and len(impact) <= 12
    rows = cast(list[dict[str, Any]], nodes)
    assert {node["apiName"] for node in rows if not node["isDirect"]} == set(names)
    assert not any(n["isStale"] for n in rows)
    file = foundry.transforms.get_sql_file(names[0], ctx=actor)
    foundry.transforms.register_sql(
        names[0],
        ctx=actor,
        sql=file["sql"] + " LIMIT 1",
        expected_revision=file["revision"],
        inputs=file["inputs"],
        output_dataset_ref=file["outputDatasetRef"],
    )
    again = cast(list[dict[str, Any]], foundry.code.impact(head.branch_id, ctx=REVIEWER)["nodes"])
    assert [node["apiName"] for node in again if node["isStale"]] == names[:1]


def test_listing_refreshes_current_checks_in_one_read_and_never_promotes_old_passes(foundry: FoundryLite) -> None:
    actor = prepare_indexed_demo(foundry)
    heads = [_branch(foundry, "users/branch-" + str(i)) for i in range(8)]
    changed = _change(foundry, heads[0], "sales_view", "clean.orders", "reports.sales")
    assert foundry.code.check(changed, ctx=actor, idempotency_key=str(uuid4()))["status"] == "passed"
    with _statements() as listing:
        rows = cast(list[dict[str, Any]], foundry.code.list_repository(ctx=REVIEWER)["branches"])
    assert len(rows) == 8 and len(listing) <= 5
    completed = [row for row in rows if row["check"]]
    assert len(completed) == 1 and completed[0]["check"]["status"] == "passed"
    _change(foundry, changed, "another_view", "clean.orders", "reports.another")
    new_rows = cast(list[dict[str, Any]], foundry.code.list_repository(ctx=REVIEWER)["branches"])
    assert not any(row["check"] for row in new_rows)


def test_access_covers_all_batches_and_cannot_be_reused_by_another_request(foundry: FoundryLite) -> None:
    actor = prepare_indexed_demo(foundry)
    with foundry.engine.begin() as txn:
        main = foundry.transform_repository.transform_by_api_name(
            transaction=txn, tenant_id=actor.tenant_id, api_name="clean_orders"
        )
        assert main is not None
        rows: list[TransformRow] = [main]
        for offset in range(0, 800, 80):
            inputs = {str(i): f"planned.part_{i}" for i in range(offset, offset + 80)}
            rows.append({**main, "inputs": inputs})
        with _statements() as reads:
            access = tree_access(foundry.dataset_repository, txn, REVIEWER, foundry.policy, rows, frozenset())
        assert len(reads) == 3
        assert access.active(REVIEWER, "clean.orders")
        assert access.active(REVIEWER, "raw.erp_orders")
        assert not access.active(REVIEWER, "planned.part_799")
        with pytest.raises(InvariantViolation, match="outside the current request"):
            access.active(replace(REVIEWER), "clean.orders")
        with pytest.raises(InvariantViolation, match="outside the current request"):
            access.active(REVIEWER, "clean.customers")
        with pytest.raises(NotFound):
            access.require_published(REVIEWER, rows[-1])
        broken = replace(access, evidence={"clean.orders": {**access.evidence["clean.orders"], "transaction_id": None}})
        with pytest.raises(InvariantViolation, match="security evidence is unavailable"):
            broken.active(REVIEWER, "clean.orders")


def _protect_latest(foundry: FoundryLite) -> None:
    d, v, t = db.datasets, db.dataset_versions, db.dataset_transactions
    with foundry.engine.begin() as conn:
        txid = conn.execute(
            select(v.c.transaction_id)
            .select_from(v)
            .join(d, d.c.id == v.c.dataset_id)
            .where(d.c.tenant_id == REVIEWER.tenant_id, d.c.namespace == "clean", d.c.name == "orders")
            .order_by(v.c.version_number.desc())
            .limit(1)
        ).scalar_one()
        metadata = conn.execute(select(t.c.metadata).where(t.c.id == txid)).scalar_one()
        edited = {**metadata, "securityContract": {"allowedPrincipalSetIds": ["legal-team"]}}
        conn.execute(update(t).where(t.c.tenant_id == REVIEWER.tenant_id, t.c.id == txid).values(metadata=edited))


def test_latest_principal_contract_protects_children_and_existing_check_history(foundry: FoundryLite) -> None:
    actor = prepare_indexed_demo(foundry)
    first = _change(foundry, _branch(foundry), "sales_view", "clean.orders", "reports.sales")
    assert foundry.code.check(first, ctx=actor, idempotency_key=str(uuid4()))["status"] == "passed"
    second = _change(foundry, first, "rollup", "reports.sales", "reports.rollup")
    files = _files(foundry, second, REVIEWER)
    assert {"sales_view", "rollup", "clean_orders", "clean_customers"} <= files
    assert "clean_order_finance" in files
    assert "clean_order_finance" not in _files(foundry, second, LIMITED)
    _protect_latest(foundry)
    restricted = _files(foundry, second, REVIEWER)
    assert not {"sales_view", "rollup", "clean_orders"} & restricted
    assert "clean_customers" in restricted
    checks = cast(list[dict[str, Any]], foundry.code.get_branch(second.branch_id, ctx=REVIEWER)["checks"])
    assert checks and not checks[0]["evidence"]
    with pytest.raises(PermissionDenied):
        foundry.code.impact(second.branch_id, ctx=REVIEWER)
    assert files == _files(foundry, second, actor)
    foundry.transforms.run("clean_orders", ctx=actor)
    assert files == _files(foundry, second, REVIEWER)

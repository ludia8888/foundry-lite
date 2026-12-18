"""Code Repositories from SQL snapshots and a human review through transactional publication."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from foundry_lite.application.foundry import FoundryLite
from foundry_lite.domain.context import demo_admin_context
from foundry_lite.infrastructure import schema as db
from foundry_lite_api import runtime
from foundry_lite_api.main import app
from sqlalchemy import Connection, select

from tests.conftest import prepare_indexed_demo

BASE = "/api/code/branches"
PULL = "/api/code/pull-requests/"
MAIN = "/api/transforms/clean_orders/source"
AUTHOR = {"X-Tenant-ID": "tenant-demo", "X-User-ID": "author", "X-Roles": "data_engineer,ops_manager,finance"}
REVIEWER = {"X-User-ID": "reviewer", "X-Roles": "ops_manager,finance"}
NEW_SQL = "select order_id, amount, region, amount * 2 as double_amount from {{ input('clean.orders') }}"
FILE = {
    "apiName": "sales_review",
    "inputs": {"orders": "clean.orders"},
    "outputDatasetRef": "sales.checked",
    "sql": NEW_SQL,
    "message": "Add amounts",
}


@pytest.fixture
def api(foundry: FoundryLite, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.setattr(runtime, "foundry", foundry)
    prepare_indexed_demo(foundry)
    return TestClient(app, headers=AUTHOR)


def post(
    api: TestClient,
    path: str,
    payload: dict[str, Any],
    *,
    key: str | None = None,
    headers: dict[str, str] | None = None,
    status: int = 200,
) -> dict[str, Any]:
    r = api.post(path, json=payload, headers={"Idempotency-Key": key or str(uuid4()), **(headers or {})})
    assert r.status_code == status, r.text
    return r.json()


def branch(api: TestClient) -> tuple[str, dict[str, Any]]:
    receipt = post(api, BASE, {"name": "users/alice/orders"}, key="new")
    return BASE + "/" + receipt["branchId"], {"expectedCommit": receipt["commitId"]}


def commit(api: TestClient, url: str, head: dict[str, Any], change: dict[str, Any]) -> dict[str, Any]:
    receipt = post(api, url + "/commits", {**head, **change})
    return {"expectedCommit": receipt["commitId"]}


def propose(api: TestClient, url: str, head: dict[str, Any]) -> str:
    return (
        PULL
        + post(api, url + "/pull-requests", {**head, "title": "Order amounts", "description": "Compare fields"})[
            "resourceId"
        ]
    )


def test_author_can_commit_and_reviewer_can_only_approve_checked_code(api: TestClient, foundry: FoundryLite) -> None:
    url, start = branch(api)
    saved = post(api, BASE, {"name": "users/alice/orders"}, key="new")
    assert saved["commitId"] == start["expectedCommit"]
    post(api, BASE, {"name": "other"}, key="new", status=409)
    post(api, BASE, {"name": "users/alice/orders"}, key="new", headers={"X-User-ID": "different"}, status=409)
    assert api.get(url + "/files/clean_orders").json()["sql"] == api.get(MAIN).json()["sql"]
    assert "entrypoint" not in api.get(url).text and "entrypoint" not in api.get(url + "/files/clean_orders").text
    head = commit(api, url, start, FILE)
    assert api.get(url + "/files/sales_review").json()["sql"] == NEW_SQL
    assert api.get("/api/transforms/sales_review/source").status_code == 404
    assert "checked" not in api.get("/api/datasets").text
    post(api, url + "/commits", {**start, **FILE}, status=409)
    post(api, url + "/tags", {**head, "name": "v1"})
    post(api, url + "/tags", {**head, "name": "v1"}, status=409)
    pull = propose(api, url, head)
    post(api, url + "/pull-requests", {**head, "title": "Duplicate"}, status=409)
    post(api, pull + "/reviews", {**head, "kind": "approve"}, status=403)
    post(api, pull + "/reviews", {**head, "kind": "approve"}, headers=REVIEWER, status=409)
    post(
        api,
        pull + "/reviews",
        {**head, "kind": "comment", "message": "Invalid line", "apiName": "sales_review", "lineNumber": 12},
        headers=REVIEWER,
        status=400,
    )
    post(
        api,
        pull + "/reviews",
        {**head, "kind": "comment", "message": "Confirm multiplier", "apiName": "sales_review", "lineNumber": 1},
        headers=REVIEWER,
    )
    note = api.get(pull, headers=REVIEWER).json()["events"][0]
    assert note["actor"] == "reviewer" and note["line"] == 1
    assert post(api, url + "/checks", head, key="check")["status"] == "passed"
    assert post(api, url + "/checks", head, key="check")["status"] == "passed"
    detail = api.get(url).json()
    assert len(detail["checks"]) == 1
    assert "double_amount" in detail["checks"][0]["evidence"][0]["addedColumns"]
    assert "O-1001" not in str(detail) and "visibility" not in str(detail)
    for changed in (REVIEWER, {"X-Roles": "data_engineer,finance"}):
        evidence = api.get(url, headers=changed).json()["checks"][0]["evidence"]
        assert evidence[0]["status"] == "passed"
        assert set(evidence[0]) == {"status", "apiName", "outputDatasetRef", "revision"}
    post(api, pull + "/merge", head, status=409)
    post(api, pull + "/reviews", {**head, "kind": "approve"}, headers=REVIEWER)
    merged = post(api, pull + "/merge", head, key="merge")
    assert post(api, pull + "/merge", head, key="merge") == merged
    assert merged["status"] == "merged"
    assert api.get(pull).json()["pullRequest"]["status"] == "merged"
    assert api.get(pull).json()["files"][0]["isStale"] is False
    assert api.get("/api/transforms/sales_review/source").json()["sql"] == NEW_SQL
    assert api.get(BASE).json()["tags"][0]["commitId"] == head["expectedCommit"]
    post(api, url + "/commits", {**head, **FILE}, status=409)
    built = foundry.transforms.run("sales_review", ctx=demo_admin_context())
    assert built.dataset_ref == "sales.checked" and built.row_count == 3
    with foundry.engine.begin() as conn:
        for table in (db.audit_events, db.outbox_events):
            events = conn.execute(select(table).where(table.c.event_type.like("code.%"))).mappings().all()
            assert len(events) == 8
            assert [x["event_type"] for x in events].count("code.merge") == 1
            assert "double_amount" not in str(events) and "Confirm multiplier" not in str(events)


def test_checks_fail_safely_and_a_new_commit_voids_approval(api: TestClient) -> None:
    url, base = branch(api)
    invalid = commit(api, url, base, {**FILE, "sql": "select missing from {{ input('clean.orders') }}"})
    assert post(api, url + "/checks", invalid)["status"] == "failed"
    pull = propose(api, url, invalid)
    post(api, pull + "/reviews", {**invalid, "kind": "approve"}, headers=REVIEWER, status=409)
    post(api, pull + "/reviews", {**invalid, "kind": "request_changes", "message": "Unknown column"}, headers=REVIEWER)
    assert api.get(pull).json()["pullRequest"]["status"] == "changes_requested"
    head = commit(api, url, invalid, FILE)
    post(api, url + "/checks", head)
    post(api, pull + "/reviews", {**head, "kind": "approve"}, headers=REVIEWER)
    changed = commit(api, url, head, {**FILE, "sql": NEW_SQL + " LIMIT 1"})
    pending = api.get(pull).json()["pullRequest"]
    assert pending["status"] == "open" and pending["reviewer"] is None
    assert api.get(pull).json()["branch"]["check"] is None
    post(api, pull + "/merge", head, status=409)
    post(api, pull + "/merge", changed, status=409)
    post(api, pull + "/reviews", {**head, "kind": "approve"}, headers=REVIEWER, status=409)
    post(api, url + "/archive", changed, status=409)
    post(api, pull + "/reviews", {**changed, "kind": "close"})
    assert post(api, url + "/archive", changed)["status"] == "archived"
    assert api.get("/api/transforms/sales_review/source").status_code == 404


def test_pinned_tag_branch_fork_and_cross_tenant_access(api: TestClient) -> None:
    url, base = branch(api)
    old = commit(api, url, base, FILE)
    post(api, url + "/tags", {**old, "name": "historical"})
    head = commit(api, url, old, {**FILE, "sql": NEW_SQL + " LIMIT 2"})
    historical = api.get(url + "/files/sales_review", params={"commitId": old["expectedCommit"]})
    assert historical.json()["sql"] == NEW_SQL
    tagged = post(api, url + "/tags", {**head, "name": "earlier", "commitId": old["expectedCommit"]})
    assert tagged["commitId"] == old["expectedCommit"]
    assert api.get(BASE).json()["tags"][0]["commitId"] == old["expectedCommit"]
    post(api, url + "/tags", {**old, "name": "stale", "commitId": old["expectedCommit"]}, status=409)
    fork = post(api, BASE, {"name": "fork", "fromBranchId": url.split("/")[-1], "fromCommitId": head["expectedCommit"]})
    other = BASE + "/" + fork["branchId"]
    assert api.get(other + "/files/sales_review").json()["sql"].endswith("LIMIT 2")
    post(
        api,
        other + "/tags",
        {"expectedCommit": fork["commitId"], "name": "foreign", "commitId": old["expectedCommit"]},
        status=404,
    )
    assert api.get(other + "/files/sales_review", params={"commitId": old["expectedCommit"]}).status_code == 404
    assert api.get(url + "/files/clean_orders", headers={"X-Roles": "data_engineer"}).status_code == 403
    outsider = {"X-Tenant-ID": "outside"}
    assert api.get(url, headers=outsider).status_code == 404
    assert api.get(BASE, headers=outsider).json()["branches"] == []
    assert api.get(BASE, headers={"X-Roles": "viewer"}).status_code == 403
    assert api.post(BASE, json={"name": "missing-key"}).status_code == 422
    post(api, url + "/commits", {**head, **FILE}, headers={"X-User-ID": "not-author"}, status=403)
    post(api, BASE, {"name": "main"}, status=400)
    post(api, BASE, {"name": "../other"}, status=400)
    post(api, BASE, {"name": "users/alice/orders"}, status=409)


def test_changed_inputs_require_new_checks_and_conflicting_main_prevents_partial_write(
    api: TestClient, foundry: FoundryLite
) -> None:
    url, base = branch(api)
    # The new file sorts first. A stale second file must leave the entire proposed tree unpublished.
    head = commit(api, url, base, {**FILE, "apiName": "a_new", "outputDatasetRef": "sales.new"})
    original = api.get(MAIN).json()
    modified = {key: original[key] for key in ("apiName", "inputs", "outputDatasetRef", "mode", "checks")}
    proposed = {**modified, "sql": original["sql"].replace("order_id,", "order_id, 1 as extra,"), "message": "Extra"}
    head = commit(api, url, head, proposed)
    pull = propose(api, url, head)
    post(api, url + "/checks", head)
    proof = api.get(url).json()["checks"][0]["evidence"]
    assert proof[1]["addedColumns"] == ["extra"]
    post(api, pull + "/reviews", {**head, "kind": "approve"}, headers=REVIEWER)
    foundry.transforms.run("clean_orders", ctx=demo_admin_context())
    post(api, pull + "/merge", head, status=409)
    post(api, url + "/checks", head)
    post(
        api,
        "/api/transforms/sql",
        {**modified, "sql": original["sql"] + "\n-- A separate main change", "expectedRevision": original["revision"]},
    )
    assert api.get(pull).json()["files"][1]["isStale"] is True
    post(api, pull + "/merge", head, status=409)
    assert api.get("/api/transforms/a_new/source").status_code == 404
    assert api.get(MAIN).json()["sql"].endswith("A separate main change")
    fork = post(
        api,
        BASE,
        {"name": "from_old_branch", "fromBranchId": url.split("/")[-1], "fromCommitId": head["expectedCommit"]},
    )
    other = propose(api, BASE + "/" + fork["branchId"], {"expectedCommit": fork["commitId"]})
    assert api.get(other).json()["files"][1]["isStale"] is True
    assert api.get(pull).json()["pullRequest"]["status"] == "approved"


def test_reverted_pull_can_still_be_opened_and_closed(api: TestClient) -> None:
    url, base = branch(api)
    original = api.get(MAIN).json()
    change = {key: original[key] for key in ("apiName", "inputs", "outputDatasetRef", "mode", "checks", "sql")}
    head = commit(api, url, base, {**change, "sql": change["sql"] + "\n-- Comment", "message": "Edit"})
    pull = propose(api, url, head)
    back = commit(api, url, head, {**change, "message": "Undo"})
    assert api.get(pull).json()["files"] == []
    post(api, pull + "/reviews", {**back, "kind": "approve"}, headers=REVIEWER, status=400)
    post(api, pull + "/reviews", {**back, "kind": "close"})
    assert api.get(pull).json()["pullRequest"]["status"] == "closed"
    assert post(api, url + "/archive", back)["status"] == "archived"


def test_concurrent_commits_and_retried_review_serialize_the_active_tree(api: TestClient) -> None:
    url, start = branch(api)

    def write(index: int) -> int:
        return api.post(
            url + "/commits",
            headers={"Idempotency-Key": f"w-{index}"},
            json={**start, **FILE, "sql": NEW_SQL + f" LIMIT {index}"},
        ).status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(write, [1, 2])) == [200, 409]
    info = api.get(url).json()
    assert len(info["commits"]) == 2
    head = {"expectedCommit": info["branch"]["commitId"]}
    pull = propose(api, url, head)

    def repeat(_: int) -> dict[str, Any]:
        return post(
            api,
            pull + "/reviews",
            {**head, "kind": "comment", "message": "One note"},
            headers=REVIEWER,
            key="same-comment",
        )

    with ThreadPoolExecutor(max_workers=2) as pool:
        left, right = pool.map(repeat, [1, 2])
    assert left == right
    assert len(api.get(pull).json()["events"]) == 1


def test_sync_reconciles_on_a_new_branch_with_fresh_review_and_exactly_once_receipt(
    api: TestClient, foundry: FoundryLite
) -> None:
    url, base = branch(api)
    original = api.get(MAIN).json()
    props = {k: original[k] for k in ("apiName", "inputs", "outputDatasetRef", "mode", "checks")}
    local = original["sql"] + "\n-- branch version"
    head = commit(api, url, base, {**props, "sql": local, "message": "Local edit"})
    head = commit(api, url, head, FILE)
    pull = propose(api, url, head)
    post(api, url + "/checks", head)
    post(api, pull + "/reviews", {**head, "kind": "approve"}, headers=REVIEWER)
    request = {"name": "sync-orders", "fromBranchId": url.split("/")[-1], "fromCommitId": head["expectedCommit"]}
    preview = url + "?includeSync=true"
    before = api.get(preview).json()["sync"]
    assert before["local"] == ["clean_orders", "sales_review"] and before["conflicts"] == []
    assert api.get(preview, headers=REVIEWER).status_code == 403
    assert api.get(preview, headers={"X-User-ID": "other-author"}).status_code == 403
    assert api.get(preview, headers={"X-Tenant-ID": "other-tenant"}).status_code == 404
    remote = original["sql"] + "\n-- incoming version"
    post(api, "/api/transforms/sql", {**props, "sql": remote, "expectedRevision": original["revision"]})
    post(api, BASE, {**request, "sync": {"expectedMain": before["expectedMain"], "resolutions": {}}}, status=409)
    incoming = api.get(preview).json()["sync"]
    assert incoming["conflicts"][0]["main"]["sql"] == remote
    assert incoming["conflicts"][0]["base"]["sql"] == original["sql"]
    assert incoming["conflicts"][0]["branch"]["sql"] == local
    assert "entrypoint" not in str(incoming)
    sync = {"expectedMain": incoming["expectedMain"], "resolutions": {"clean_orders": "branch"}}
    post(api, BASE, {**request, "sync": {**sync, "resolutions": {}}}, status=400)
    post(api, BASE, {**request, "sync": sync}, headers={"X-User-ID": "other-author"}, status=403)
    payload = {**request, "sync": sync}
    receipt = post(api, BASE, payload, key="sync-once")
    assert post(api, BASE, payload, key="sync-once") == receipt
    post(api, BASE, {**payload, "name": "another"}, key="sync-once", status=409)
    copied = BASE + "/" + receipt["branchId"]
    assert api.get(copied).json()["checks"] == []
    assert api.get(copied + "/files/clean_orders").json()["sql"] == local
    assert api.get(copied + "/files/sales_review").json()["sql"] == NEW_SQL
    assert api.get(copied + "/impact").json()["nodes"][0]["isStale"] is False
    assert api.get(pull).json()["pullRequest"]["status"] == "approved"
    assert api.get(url).json()["branch"]["commitId"] == head["expectedCommit"]
    assert api.get(MAIN).json()["sql"] == remote
    alternate = {**sync, "resolutions": {"clean_orders": "main"}}
    other = post(api, BASE, {**request, "name": "choose-main", "sync": alternate})
    assert api.get(BASE + "/" + other["branchId"]).json()["changed"] == ["sales_review"]
    with foundry.engine.begin() as conn:
        assert isinstance(conn, Connection)
        for table in (db.audit_events, db.outbox_events):
            events = conn.execute(select(table).where(table.c.event_type == "code.synchronized")).mappings().all()
            assert len(events) == 2
            assert "branch version" not in str(events)


def test_sync_preserves_disjoint_edits_and_rejects_moved_head(api: TestClient) -> None:
    url, base = branch(api)
    original = api.get(MAIN).json()
    props = {k: original[k] for k in ("apiName", "inputs", "outputDatasetRef", "mode", "checks")}
    post(
        api,
        "/api/transforms/sql",
        {**props, "sql": original["sql"] + "\n-- incoming", "expectedRevision": original["revision"]},
    )
    preview = api.get(url + "?includeSync=true").json()["sync"]
    assert preview["incoming"] == ["clean_orders"] and preview["local"] == []
    request = {
        "name": "sync-disjoint",
        "fromBranchId": url.split("/")[-1],
        "fromCommitId": base["expectedCommit"],
        "sync": {"expectedMain": preview["expectedMain"], "resolutions": {}},
    }
    head = commit(api, url, base, FILE)
    post(api, BASE, request, status=409)
    result = post(api, BASE, {**request, "fromCommitId": head["expectedCommit"]})
    copied = BASE + "/" + result["branchId"]
    assert api.get(copied).json()["changed"] == ["sales_review"]
    assert api.get(copied + "/files/clean_orders").json()["sql"].endswith("-- incoming")
    assert api.get(url + "/files/clean_orders").json()["sql"] == original["sql"]

"""End-to-end assertions for isolated full SQL builds, lineage, verification and fallback reads."""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from foundry_lite.application.foundry import FoundryLite
from foundry_lite.domain.context import demo_admin_context
from foundry_lite.infrastructure import schema as db
from foundry_lite_api import runtime
from foundry_lite_api.main import app
from sqlalchemy import Connection, select

from tests.conftest import DEMO_ROOT, prepare_indexed_demo
from tests.integration.test_code_repositories import AUTHOR, BASE, FILE, MAIN, REVIEWER, branch, commit, post, propose

SECOND = {
    "apiName": "regional_sales",
    "sql": "select region, sum(double_amount) as total from {{ input('sales.checked') }} group by region",
    "inputs": {"orders": "sales.checked"},
    "outputDatasetRef": "sales.regional",
    "checks": [{"type": "row_count_min", "min": 1}],
    "message": "Aggregate the branch output",
}


@pytest.fixture
def api(foundry: FoundryLite, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.setattr(runtime, "foundry", foundry)
    prepare_indexed_demo(foundry)
    return TestClient(app, headers=AUTHOR)


def test_branch_only_chain_builds_exactly_once_and_explores_without_serving_writes(
    api: TestClient, foundry: FoundryLite
) -> None:
    datasets = api.get("/api/datasets").json()
    url, base = branch(api)
    first = commit(api, url, base, FILE)
    post(api, url + "/builds", {**first, "includeHead": False}, status=400)
    head = commit(api, url, first, SECOND)
    assert len(api.get(url + "/impact").json()["nodes"]) == 2
    pull = propose(api, url, head)
    post(api, url + "/builds", head, headers=REVIEWER, status=403)
    receipt = post(api, url + "/builds", head, key="run")
    path = url + "/builds/" + receipt["resourceId"]
    page = api.get(path)
    assert page.status_code == 200, page.text
    proof = page.json()
    assert proof["status"] == "passed", proof
    assert post(api, url + "/builds", head, key="run") == receipt
    assert len(api.get(url + "/impact").json()["builds"]) == 1
    post(api, url + "/builds", {**head, "targets": ["regional_sales"]}, key="run", status=409)
    assert "manifestUri" not in page.text and "contentHash" not in page.text
    before, after = proof["outputs"]
    assert before["datasetRef"] == "sales.checked" and before["rowCount"] == 3
    assert after["inputs"] == {"sales.checked": before["versionId"]}
    assert after["checks"] == [{"type": "row_count_min", "status": "PASS"}]
    assert api.get("/api/datasets").json() == datasets
    assert api.get("/api/transforms/regional_sales/source").status_code == 404
    body = {
        "version": before["versionId"],
        "profile": "double_amount",
        "sort": {"column": "double_amount", "direction": "desc"},
        "filters": [{"column": "double_amount", "operator": "gt", "value": 0}],
        "limit": 1,
    }
    result = api.post(path + "/explore", json=body, headers=REVIEWER)
    assert result.status_code == 200, result.text
    data = result.json()
    assert data["filteredRowCount"] == 3 and len(data["rows"]) == 1
    assert data["profile"]["max"] == data["rows"][0]["double_amount"]
    assert api.post(path + "/explore", json={"version": "missing"}).status_code == 404
    assert api.get(path, headers={"X-Tenant-ID": "other"}).status_code == 404
    assert api.get(path, headers={"X-Roles": "viewer"}).status_code == 403
    assert api.get(path.replace(url, BASE + "/wrong")).status_code == 404
    with foundry.engine.begin() as conn:
        assert isinstance(conn, Connection)
        for table in (db.audit_events, db.outbox_events):
            events = conn.execute(select(table).where(table.c.event_type == "code.built")).mappings().all()
            assert len(events) == 1
    post(api, pull + "/reviews", {**head, "kind": "approve"}, headers=REVIEWER)
    post(api, pull + "/merge", head)
    assert api.get("/api/transforms/regional_sales/source").json()["sql"] == SECOND["sql"]


def test_branch_build_fails_atomically_and_retains_prior_success(api: TestClient, foundry: FoundryLite) -> None:
    url, base = branch(api)
    first = commit(api, url, base, FILE)
    previous = post(api, url + "/builds", first)
    assert previous["status"] == "passed"
    failed = commit(api, url, first, {**SECOND, "checks": [{"type": "row_count_min", "min": 100}]})
    post(api, url + "/builds", first, status=409)
    pull = propose(api, url, failed)
    result = post(api, url + "/builds", failed)
    current = api.get(url + "/builds/" + result["resourceId"]).json()
    assert current["status"] == "failed" and current["outputs"] == []
    assert current["failure"]["apiName"] == "regional_sales" and current["failure"]["stage"] == "expectation"
    assert current["failure"]["check"] == "row_count_min"
    post(api, pull + "/reviews", {**failed, "kind": "approve"}, headers=REVIEWER, status=409)
    old = api.get(url + "/builds/" + previous["resourceId"]).json()
    assert old["isCurrentCommit"] is False and len(old["outputs"]) == 1
    assert "sales.regional" not in api.get("/api/datasets").text
    assert len(list(foundry.root.rglob("version=cbv_*/manifest.json"))) == 1


def test_impact_analysis_expands_derived_outputs_and_records_freshness(api: TestClient, foundry: FoundryLite) -> None:
    ctx = demo_admin_context()
    # Register a real chain on main, then change only its ancestor on the SQL branch.
    for file in [
        FILE,
        SECOND,
        {
            "apiName": "regional_report",
            "outputDatasetRef": "sales.report",
            "inputs": {"totals": "sales.regional", "customers": "clean.customers"},
            "sql": "select s.region, s.total, c.customer_id from {{input('sales.regional')}} s "
            "left join {{input('clean.customers')}} c on s.region=c.region",
        },
    ]:
        post(api, "/api/transforms/sql", {k: v for k, v in file.items() if k != "message"})
        foundry.transforms.run(str(file["apiName"]), ctx=ctx)
    url, base = branch(api)
    original = api.get(MAIN).json()
    proposed = {k: original[k] for k in ("apiName", "inputs", "outputDatasetRef", "mode", "checks")}
    sql = original["sql"].replace("order_id,", "order_id, 1 as new_marker,")
    head = commit(api, url, base, {**proposed, "sql": sql, "message": "Additional marker"})
    impact = api.get(url + "/impact").json()
    assert {item["apiName"] for item in impact["nodes"] if item["isDirect"]} == {"clean_orders"}
    downstream = [node["apiName"] for node in impact["nodes"] if not node["isDirect"]]
    assert set(downstream) == {"sales_review", "regional_sales", "regional_report"}, impact
    post(api, url + "/builds", {**head, "targets": ["not_a_dependency"]}, status=400)
    built = post(api, url + "/builds", {**head, "targets": ["regional_report"]})
    path = url + "/builds/" + built["resourceId"]
    record = api.get(path).json()
    assert record["status"] == "passed", record
    before, after = ({o["apiName"]: o for o in record["outputs"] if o["side"] == side} for side in ("base", "head"))
    assert "new_marker" not in before["clean_orders"]["columns"]
    assert "new_marker" in after["clean_orders"]["columns"]
    assert before["clean_orders"]["inputs"] == after["clean_orders"]["inputs"]
    assert any(o["inputs"].get("clean.orders") == after["clean_orders"]["versionId"] for o in after.values())
    assert api.get(MAIN).json()["sql"] == original["sql"]
    assert api.get(path, headers={"X-Roles": "data_engineer"}).status_code == 403
    foundry.transforms.run("clean_customers", ctx=ctx)
    assert "clean.customers" in api.get(path).json()["changedInputs"]
    assert api.get(path).json()["isCurrentCommit"] is True


def test_choose_sides_without_certifying_head_from_a_baseline(api: TestClient) -> None:
    url, base = branch(api)
    original = api.get(MAIN).json()
    proposed = {k: original[k] for k in ("apiName", "inputs", "outputDatasetRef", "mode", "checks")}
    head = commit(api, url, base, {**proposed, "sql": original["sql"] + "\n-- head", "message": "Small edit"})
    node = api.get(url + "/impact").json()["nodes"][0]
    assert node["baseDatasetRef"] == node["datasetRef"] == "clean.orders"
    assert node["baseInputs"] == node["inputs"]
    pull = propose(api, url, head)
    post(api, url + "/builds", {**head, "includeBase": False, "includeHead": False}, status=400)
    before = post(api, url + "/builds", {**head, "includeHead": False})
    record = api.get(url + "/builds/" + before["resourceId"]).json()
    assert record["selected"] == ["clean_orders"]
    assert [o["side"] for o in record["outputs"]] == ["base"]
    assert not api.get(url).json()["checks"]
    post(api, pull + "/reviews", {**head, "kind": "approve"}, headers=REVIEWER, status=409)
    after = post(api, url + "/builds", {**head, "includeBase": False})
    record = api.get(url + "/builds/" + after["resourceId"]).json()
    assert [o["side"] for o in record["outputs"]] == ["head"]
    post(api, pull + "/reviews", {**head, "kind": "approve"}, headers=REVIEWER)


def test_files_have_independent_review_progress_and_rejection_invalidates_approval(api: TestClient) -> None:
    url, base = branch(api)
    head = commit(api, url, base, FILE)
    pull = propose(api, url, head)
    action = pull + "/reviews"
    file = {**head, "apiName": "sales_review", "kind": "approve_file"}
    post(api, action, file, status=403)
    post(api, action, file, headers={"X-User-ID": "other", "X-Roles": "data_engineer,finance"}, status=403)
    for invalid in [{"apiName": "clean_orders"}, {"apiName": None}, {"lineNumber": 1}]:
        post(api, action, {**file, **invalid}, headers=REVIEWER, status=400)
    assert post(api, action, file, headers=REVIEWER)["status"] == "open"
    post(api, url + "/builds", head)
    post(api, pull + "/merge", head, status=409)
    post(api, action, {**head, "kind": "approve"}, headers=REVIEWER)
    rejected = {**file, "kind": "reject_file"}
    post(api, action, rejected, headers=REVIEWER, status=400)
    receipt = post(api, action, {**rejected, "message": "Verify the grouping"}, headers=REVIEWER)
    assert receipt["status"] == "changes_requested"
    post(api, pull + "/merge", head, status=409)
    assert post(api, action, file, headers=REVIEWER)["status"] == "changes_requested"
    records = api.get(pull).json()["events"]
    assert sum(1 for row in records if row["apiName"] == "sales_review" and not row["line"]) == 3


def test_a_sample_cannot_override_a_failed_full_build(api: TestClient) -> None:
    url, base = branch(api)
    head = commit(api, url, base, {**FILE, "checks": [{"type": "row_count_min", "min": 100}]})
    assert post(api, url + "/builds", head)["status"] == "failed"
    post(api, url + "/checks", head, status=409)
    assert api.get(url).json()["checks"][0]["status"] == "failed"


def test_compare_only_complete_authorized_pairs_and_their_pinned_inputs(
    api: TestClient, foundry: FoundryLite, tmp_path: Path
) -> None:
    url, base = branch(api)
    original = api.get(MAIN).json()
    proposed = {k: original[k] for k in ("apiName", "inputs", "outputDatasetRef", "mode", "checks")}
    sql = original["sql"].replace("order_id,", "order_id, 1 as marker,") + "\nwhere order_id <> 'O-1001'"
    head = commit(api, url, base, {**proposed, "sql": sql, "message": "Filter one order and add a column"})
    receipt = post(api, url + "/builds", head)
    path = url + "/builds/" + receipt["resourceId"]
    query = {"source": "output", "name": "clean_orders", "key": "order_id"}
    response = api.get(path + "/compare", params=query, headers=REVIEWER)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["counts"] == {"added": 0, "removed": 1, "modified": 2, "same": 0}
    assert body["changes"][0]["key"] == "O-1001"
    assert body["changes"][1]["after"] == {"marker": 1}
    assert body["changes"][1]["before"] == {}
    assert "manifestUri" not in response.text
    assert api.get(path + "/compare", params=query, headers={"X-Roles": "data_engineer"}).status_code == 403
    assert api.get(path + "/compare", params=query, headers={"X-Tenant-ID": "elsewhere"}).status_code == 404
    assert api.get(path + "/compare", params={**query, "key": "marker"}).status_code == 400
    assert api.get(path + "/compare", params={**query, "key": "customer_id"}).status_code == 400
    source = {"source": "input", "name": "raw.erp_orders", "key": "order_id"}
    assert api.get(path + "/compare", params={**source, "name": "clean.customers"}).status_code == 404
    assert api.get(path).json()["inputKeys"]["raw.erp_orders"] == ["order_id"]
    now = api.get(path + "/compare", params=source).json()
    assert now["counts"]["same"] == 3 and not now["changes"]
    assert now["beforeVersion"] == now["afterVersion"]
    assert api.get(MAIN).json() == original

    updated = tmp_path / "orders.csv"
    updated.write_text((DEMO_ROOT / "data" / "orders.csv").read_text().replace("1200.0", "1500.0"))
    foundry.datasets.upload_csv("raw.erp_orders", updated, ctx=demo_admin_context())
    assert api.get(path).json()["changedInputs"] == ["raw.erp_orders"]
    changed = api.get(path + "/compare", params=source).json()
    assert changed["beforeVersion"] == now["beforeVersion"] != changed["afterVersion"]
    assert changed["changes"][0]["columns"] == ["amount"]
    assert changed["counts"]["modified"] == 1
    assert api.get(path + "/compare", params=query).json() == body

    multi = {**query, "key": "customer_id", "additionalKey": "order_id"}
    comparison = api.get(path + "/compare", params=multi, headers=REVIEWER)
    assert comparison.status_code == 200, comparison.text
    assert comparison.json()["counts"] == body["counts"]
    assert comparison.json()["changes"][0]["key"] == {"customer_id": "C-100", "order_id": "O-1001"}
    for invalid in ["customer_id", "marker", "missing_column"]:
        assert api.get(path + "/compare", params={**multi, "additionalKey": invalid}).status_code == 400
    assert api.get(path + "/compare", params={**query, "inputVersion": changed["afterVersion"]}).status_code == 400

    pinned = {**source, "key": "customer_id", "additionalKey": "order_id", "inputVersion": changed["afterVersion"]}
    fixed = api.get(path + "/compare", params=pinned, headers=REVIEWER)
    assert fixed.status_code == 200, fixed.text
    assert fixed.json()["changes"][0]["after"] == {"amount": 1500.0}
    updated.write_text(updated.read_text().replace("1500.0", "1600.0"))
    foundry.datasets.upload_csv("raw.erp_orders", updated, ctx=demo_admin_context())
    assert api.get(path + "/compare", params=source).json()["changes"][0]["after"] == {"amount": 1600.0}
    assert api.get(path + "/compare", params=pinned, headers=REVIEWER).json() == fixed.json()
    assert api.get(path + "/compare", params={**source, "inputVersion": now["beforeVersion"]}).json() == now
    assert api.get(path + "/compare", params=pinned, headers={"X-Roles": "data_engineer"}).status_code == 403
    assert api.get(path + "/compare", params=pinned, headers={"X-Tenant-ID": "elsewhere"}).status_code == 404
    foreign = api.get("/api/datasets/raw/crm_customers/versions").json()[0]["id"]
    assert api.get(path + "/compare", params={**source, "inputVersion": foreign}).status_code == 404
    assert api.get(path + "/compare", params={**source, "inputVersion": "latest"}).status_code == 400
    assert api.get(path + "/compare", params=query).json() == body
    assert api.get(MAIN).json() == original

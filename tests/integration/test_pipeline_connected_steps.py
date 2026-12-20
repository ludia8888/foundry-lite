"""Real local Pipeline Builder execution against two temporary CSVs."""

from __future__ import annotations

from pathlib import Path

import pytest
from foundry_lite.application.foundry import FoundryLite
from foundry_lite.domain.context import RequestContext, demo_admin_context


def _node(name: str, descriptor: str, **config: object) -> dict[str, object]:
    return {
        "id": name,
        "kind": descriptor.split(".")[0],
        "descriptorId": descriptor,
        "specVersion": 1,
        "config": config,
    }


def _edge(source: str, target: str, port: str = "input") -> dict[str, str]:
    return {
        "id": source + "-" + target,
        "sourceNodeId": source,
        "sourcePortId": "dataset",
        "targetNodeId": target,
        "targetPortId": port,
    }


def _join_graph(*, advanced: bool, null_safe: bool) -> dict[str, object]:
    options: dict[str, object] = {}
    if advanced:
        options = {
            "additionalKeys": [{"leftKey": "region", "rightKey": "region"}],
            "joinColumns": [
                {"side": "left", "source": "order_id", "name": "order_id"},
                {"side": "left", "source": "region", "name": "region"},
                {"side": "right", "source": "region", "name": "client_region"},
            ],
        }
    return {
        "schemaVersion": 2,
        "nodes": [
            _node("orders", "source.dataset", datasetRef="raw.orders"),
            _node("customers", "source.dataset", datasetRef="raw.customers"),
            _node(
                "match",
                "transform.join",
                leftKey="customer_id",
                rightKey="customer_id",
                joinType="left",
                nullSafe=null_safe,
                outputDatasetRef="work.joined",
                **options,
            ),
            _node(
                "project",
                "transform.select_cast",
                outputDatasetRef="work.projected",
                columns=[
                    {"source": "order_id", "name": "order_id", "type": "VARCHAR"},
                    {"source": "region", "name": "order_region", "type": "VARCHAR"},
                    {
                        "source": "client_region" if advanced else "region_1",
                        "name": "customer_region",
                        "type": "VARCHAR",
                    },
                ],
            ),
            _node("out", "output.dataset", outputDatasetRef="clean.match"),
        ],
        # Intentionally submit right before left to catch order-dependent compilers.
        "edges": [
            _edge("customers", "match", "right"),
            _edge("orders", "match", "left"),
            _edge("match", "project"),
            _edge("project", "out"),
        ],
        "layout": {},
        "outputContract": {"columns": []},
        "tests": [],
        "schedule": None,
    }


def _review_and_run(foundry: FoundryLite, ctx: RequestContext, branch_id: str, pipeline_id: str) -> None:
    proposal = foundry.pipelines.propose(branch_id, title="Test linked steps", idempotency_key="test-proposal", ctx=ctx)
    proposal_id = str(proposal["id"])
    foundry.pipelines.run_tests(branch_id, ctx=ctx)
    reviewer = RequestContext(tenant_id=ctx.tenant_id, actor_user_id="pipeline-reviewer", roles=ctx.roles)
    foundry.pipelines.assign(proposal_id, assignee_user_id=reviewer.actor_user_id, ctx=ctx)
    foundry.pipelines.approve(proposal_id, ctx=reviewer)
    version = foundry.pipelines.execute(proposal_id, ctx=ctx)
    foundry.pipelines.deploy(pipeline_id, str(version["id"]), idempotency_key="test-local-version", ctx=ctx)
    run = foundry.pipelines.run(pipeline_id, idempotency_key="test-run", ctx=ctx)
    assert run["status"] == "succeeded", run.get("error")


def _load_sources(foundry: FoundryLite, ctx: RequestContext, tmp_path: Path) -> None:
    for name, content in {
        "orders": "order_id,customer_id,region\nO-1,C-1,EU\nO-2,,NA\nO-3,C-3,AU\nO-4,C-2,MENA\n",
        "customers": "customer_id,region\nC-1,APAC\n,EMPTY\nC-2,MENA\n",
    }.items():
        path = tmp_path / (name + ".csv")
        path.write_text(content, encoding="utf-8")
        foundry.datasets.ensure("raw." + name, ctx=ctx)
        foundry.datasets.upload_csv("raw." + name, path, ctx=ctx)


@pytest.mark.parametrize(("advanced", "null_safe"), [(True, False), (False, False), (False, True)])
def test_two_sources_join_then_project_matches_preview_and_preserves_nulls(
    foundry: FoundryLite, tmp_path: Path, advanced: bool, null_safe: bool
) -> None:
    ctx = demo_admin_context()
    _load_sources(foundry, ctx, tmp_path)
    graph = _join_graph(advanced=advanced, null_safe=null_safe)
    branch = foundry.pipelines.create_branch(
        pipeline_id="match_test", name="edits", idempotency_key="test-branch", ctx=ctx
    )
    branch_id = str(branch["id"])
    queued = foundry.pipelines.create_preview_run(
        branch_id,
        graph=graph,
        target_node_id="project",
        limits={"tableRows": 10},
        idempotency_key="preview-project",
        ctx=ctx,
    )
    preview = foundry.pipelines.execute_preview_run(str(queued["id"]), ctx=ctx)
    assert preview["commitForbidden"] is True
    assert preview["servingVersionCreated"] is False
    assert preview["status"] == "SUCCEEDED", preview.get("error")
    expected = [
        {"order_id": "O-1", "order_region": "EU", "customer_region": None if advanced else "APAC"},
        {"order_id": "O-2", "order_region": "NA", "customer_region": "EMPTY" if null_safe else None},
        {"order_id": "O-3", "order_region": "AU", "customer_region": None},
        {"order_id": "O-4", "order_region": "MENA", "customer_region": "MENA"},
    ]
    assert sorted(preview["outputs"][0]["items"], key=lambda row: row["order_id"]) == expected
    foundry.pipelines.update_graph(
        branch_id,
        graph=graph,
        expected_fingerprint=str(branch["graphFingerprint"]),
        idempotency_key="save-projection",
        ctx=ctx,
    )
    _review_and_run(foundry, ctx, branch_id, "match_test")
    actual = foundry.datasets.preview("clean.match", ctx=ctx)
    assert sorted(actual, key=lambda row: row["order_id"]) == expected


def _conditional_graph() -> dict[str, object]:
    return {
        "schemaVersion": 2,
        "nodes": [
            _node("sales", "source.dataset", datasetRef="raw.sales"),
            _node(
                "active",
                "transform.filter",
                outputDatasetRef="work.active",
                match="any",
                conditions=[
                    {"column": "account", "operator": "contains", "valueType": "string", "value": "O'Hara"},
                    {"column": "state", "operator": "eq", "valueType": "string", "value": "OPEN"},
                ],
            ),
            _node(
                "split",
                "transform.split",
                outputDatasetRef="work.threshold",
                match="all",
                conditions=[
                    {"column": "amount", "operator": "ge", "valueType": "number", "value": 1000},
                    {"column": "account", "operator": "not_null"},
                ],
            ),
            _node("high", "output.dataset", outputDatasetRef="clean.large"),
            _node("rest", "output.dataset", outputDatasetRef="clean.other"),
        ],
        "edges": [
            _edge("sales", "active"),
            _edge("active", "split"),
            {**_edge("split", "rest"), "sourcePortId": "false"},
            {**_edge("split", "high"), "sourcePortId": "true"},
        ],
        "layout": {},
        "outputContract": {"columns": []},
        "tests": [],
        "schedule": None,
    }


def test_filter_and_split_preview_ports_agree_with_persisted_datasets(
    foundry: FoundryLite,
    tmp_path: Path,
) -> None:
    ctx = demo_admin_context()
    path = tmp_path / "sales.csv"
    path.write_text(
        "order_id,amount,account,state\n"
        "A,1000,O'Hara,CLOSED\n"
        "B,999,Kim,OPEN\n"
        "C,,Lee,OPEN\n"
        "D,1001,,OPEN\n"
        "E,1100,Song,CLOSED\n"
        "F,1200,Song,OPEN\n",
        encoding="utf-8",
    )
    foundry.datasets.ensure("raw.sales", ctx=ctx)
    foundry.datasets.upload_csv("raw.sales", path, ctx=ctx)
    graph = _conditional_graph()
    branch = foundry.pipelines.create_branch(
        pipeline_id="split_test", name="edits", idempotency_key="split-branch", ctx=ctx
    )
    branch_id = str(branch["id"])
    queued = foundry.pipelines.create_preview_run(
        branch_id,
        graph=graph,
        target_node_id="split",
        limits={"tableRows": 10},
        idempotency_key="preview-both-outputs",
        ctx=ctx,
    )
    preview = foundry.pipelines.execute_preview_run(str(queued["id"]), ctx=ctx)
    assert preview["status"] == "SUCCEEDED", preview.get("error")
    assert preview["commitForbidden"] and not preview["servingVersionCreated"]
    results = {output["sourcePortId"]: output["items"] for output in preview["outputs"]}
    assert {k: [item["order_id"] for item in v] for k, v in results.items()} == {
        "true": ["A", "F"],
        "false": ["B", "C", "D"],
    }
    assert len({a["artifactId"] for a in preview["artifacts"] if a["nodeId"] == "split"}) == 2
    for node_id, port in (("rest", "false"), ("high", "true")):
        queued = foundry.pipelines.create_preview_run(
            branch_id,
            graph=graph,
            target_node_id=node_id,
            limits={"tableRows": 10},
            idempotency_key="preview-" + port,
            ctx=ctx,
        )
        part = foundry.pipelines.execute_preview_run(str(queued["id"]), ctx=ctx)
        assert part["outputs"][0]["items"] == results[port]
    foundry.pipelines.update_graph(
        branch_id,
        graph=graph,
        expected_fingerprint=str(branch["graphFingerprint"]),
        idempotency_key="persist-split",
        ctx=ctx,
    )
    _review_and_run(foundry, ctx, branch_id, "split_test")
    for ref, port in (("clean.large", "true"), ("clean.other", "false")):
        actual = foundry.datasets.preview(ref, ctx=ctx)
        assert sorted(actual, key=lambda row: row["order_id"]) == results[port]
    assert len(foundry.datasets.preview("raw.sales", ctx=ctx)) == 6
    replay = foundry.pipelines.run("split_test", idempotency_key="test-run", ctx=ctx)
    evidence = {step["nodeId"]: step for step in replay["nodeRuns"]}
    assert len(evidence) == 6
    steps = {key: item for key, item in evidence.items() if key.startswith("split_")}
    assert len(steps) == 2
    assert {node["inputArtifacts"][0]["versionId"] for node in steps.values()} == {
        evidence["active"]["outputArtifacts"][0]["versionId"]
    }
    assert {node["outputArtifacts"][0]["versionId"] for node in steps.values()} == {
        evidence[name]["inputArtifacts"][0]["versionId"] for name in ["high", "rest"]
    }
    assert all(item["attemptCount"] == 1 for item in evidence.values())
    target = foundry.pipelines.run(
        "split_test",
        idempotency_key="only-large",
        target_node_ids=["high"],
        ctx=ctx,
    )
    assert target["status"] == "succeeded"
    assert target["outputDatasetRef"] == "clean.large"
    assert {step["nodeId"] for step in target["nodeRuns"]} == {
        "sales",
        "active",
        "high",
        next(key for key in steps if key.startswith("split_true_")),
    }
    assert foundry.datasets.preview("clean.other", ctx=ctx) == results["false"]


def _orders_union(other: str) -> dict[str, object]:
    stale = [{"name": "stale_draft_field", "type": "string"}]
    return {
        "schemaVersion": 2,
        "nodes": [
            _node("first", "source.dataset", datasetRef="raw.orders", schema=stale),
            _node("second", "source.dataset", datasetRef="raw." + other, schema=stale),
            _node("stack", "transform.union", outputDatasetRef="work.stacked"),
            _node("out", "output.dataset", outputDatasetRef="clean.stacked"),
        ],
        "edges": [_edge("first", "stack", "inputs"), _edge("second", "stack", "inputs"), _edge("stack", "out")],
        "layout": {},
        "outputContract": {"columns": []},
        "tests": [],
        "schedule": None,
    }


def test_union_uses_authorized_committed_fields_and_retains_repeated_rows_after_repair(
    foundry: FoundryLite, tmp_path: Path
) -> None:
    ctx = demo_admin_context()
    _load_sources(foundry, ctx, tmp_path)
    branch = foundry.pipelines.create_branch(
        pipeline_id="union_test", name="edits", idempotency_key="union-branch", ctx=ctx
    )
    branch_id = str(branch["id"])
    changed = foundry.pipelines.update_graph(
        branch_id,
        graph=_orders_union("customers"),
        expected_fingerprint=str(branch["graphFingerprint"]),
        idempotency_key="union-draft",
        ctx=ctx,
    )
    report = foundry.pipelines.validate(branch_id, ctx=ctx)
    assert report["valid"] is False
    errors = report["errors"]
    assert isinstance(errors, list)
    issue = next(item for item in errors if item["code"] == "union_schema_mismatch")
    assert issue["expectedSource"] == "first" and issue["actualSource"] == "second"
    assert issue["columnDifferences"][0]["name"] == "order_id"
    assert issue["columnDifferences"][0]["actualPosition"] is None
    assert "stale_draft_field" not in str(issue)
    assert "O-1" not in str(issue)
    assert foundry.datasets.find("clean.stacked", ctx=ctx) is None

    repaired = _orders_union("orders")
    foundry.pipelines.update_graph(
        branch_id,
        graph=repaired,
        expected_fingerprint=str(changed["graphFingerprint"]),
        idempotency_key="union-repair",
        ctx=ctx,
    )
    assert foundry.pipelines.validate(branch_id, ctx=ctx)["valid"] is True
    queued = foundry.pipelines.create_preview_run(
        branch_id,
        graph=repaired,
        target_node_id="stack",
        limits={"tableRows": 10},
        idempotency_key="preview-stack",
        ctx=ctx,
    )
    preview = foundry.pipelines.execute_preview_run(str(queued["id"]), ctx=ctx)
    assert preview["servingVersionCreated"] is False
    assert preview["status"] == "SUCCEEDED", preview.get("error")
    assert foundry.datasets.find("clean.stacked", ctx=ctx) is None
    expected = sorted(["O-1", "O-2", "O-3", "O-4"] * 2)
    outputs = preview["outputs"]
    assert isinstance(outputs, list)
    assert sorted(row["order_id"] for row in outputs[0]["items"]) == expected
    _review_and_run(foundry, ctx, branch_id, "union_test")
    assert sorted(str(row["order_id"]) for row in foundry.datasets.preview("clean.stacked", ctx=ctx)) == expected
    replay = foundry.pipelines.run("union_test", idempotency_key="test-run", ctx=ctx)
    runs = replay["nodeRuns"]
    assert isinstance(runs, list)
    evidence = {step["nodeId"]: step for step in runs}
    assert set(evidence) == {"first", "second", "stack", "out"}
    sources = evidence["stack"]["inputArtifacts"]
    assert {item["sourceNodeId"] for item in sources} == {"first", "second"}
    assert {item["targetPortId"] for item in sources} == {"inputs"}
    assert len({item["artifactId"] for item in sources}) == 2
    assert len({item["versionId"] for item in sources}) == 1
    assert all(item["attemptCount"] == 1 for item in runs)

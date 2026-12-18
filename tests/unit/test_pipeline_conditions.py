"""Typed conditions must partition rows without exposing a SQL escape hatch."""

from __future__ import annotations

from typing import cast

import duckdb
import pytest
from foundry_lite.application.services.pipeline_conditions import MAX_CONDITIONS, predicate_errors, row_predicate
from foundry_lite.application.services.pipeline_generated_sql import _generated_sql
from foundry_lite.application.services.pipeline_graph_contracts import PipelineV2Node
from foundry_lite.application.services.pipeline_graph_model import pipeline_graph_fingerprint, validate_pipeline_graph
from foundry_lite.application.services.pipeline_graph_normalizer import normalize_pipeline_graph
from foundry_lite.application.services.pipeline_plan_compiler import compile_pipeline_plan
from foundry_lite.application.services.pipeline_preview_transforms import split_rows
from foundry_lite.domain.errors import ValidationFailed
from hypothesis import given
from hypothesis import strategies as st

_THRESHOLD = {"column": "amount", "operator": "ge", "valueType": "number", "value": 1000}
_PRESENT = {"column": "account", "operator": "not_null"}
_CONTAINS = {"column": "account", "operator": "contains", "valueType": "string", "value": "O'Hara"}
_FLAG = {"column": "approved", "operator": "eq", "valueType": "boolean", "value": True}
_OTHER = {"column": "account", "operator": "ne", "valueType": "string", "value": "A"}


@pytest.mark.parametrize(
    "invalid",
    [
        {"conditions": []},
        {"conditions": "amount > 1000"},
        {"conditions": [None]},
        {"conditions": [_THRESHOLD] * (MAX_CONDITIONS + 1)},
        {"conditions": [_THRESHOLD], "match": "every"},
        {"conditions": [{**_THRESHOLD, "operator": "||"}]},
        {"conditions": [{**_THRESHOLD, "column": "1 AND TRUE"}]},
        {"conditions": [{**_THRESHOLD, "column": "securityEnvelope"}]},
        {"conditions": [{**_THRESHOLD, "value": "100"}]},
        {"conditions": [{**_THRESHOLD, "value": True}]},
        {"conditions": [{**_THRESHOLD, "value": float("inf")}]},
        {"conditions": [{**_THRESHOLD, "value": float("nan")}]},
        {"conditions": [{**_THRESHOLD, "nullSafe": False}]},
        {"conditions": [{**_THRESHOLD, "valueType": "string", "value": "3"}]},
        {"conditions": [{**_FLAG, "value": 1}]},
        {"conditions": [{**_FLAG, "nullSafe": 1}]},
        {"conditions": [{**_CONTAINS, "value": "{{ input('raw.secret') }}"}]},
        {"conditions": [{**_CONTAINS, "value": "\0"}]},
        {"conditions": [{**_CONTAINS, "value": "x" * 1025}]},
        {"conditions": [{**_CONTAINS, "sql": "untrusted"}]},
        {"conditions": [{**_PRESENT, "value": None}]},
    ],
)
def test_filter_contract_rejects_untyped_or_unsafe_comparisons(invalid: dict[str, object]) -> None:
    assert predicate_errors("choose", invalid)[0]["code"] == "invalid_row_predicate"
    with pytest.raises(ValidationFailed):
        _generated_sql("filter", invalid, {"input": "raw.orders"})


@pytest.mark.parametrize("operator", ["eq", "ne", "lt", "le", "gt", "ge"])
@pytest.mark.parametrize("match", ["all", "any"])
def test_preview_and_duckdb_match_for_typed_operands_and_missing_values(operator: str, match: str) -> None:
    rows = [
        ("999", "O'Hara", "True"),
        ("1000", "O'Hara", "true"),
        ("1220", "A", "FALSE"),
        (None, None, None),
        ("bad", "O'Hara", "yes"),
        ("1000", "O'Hara", "true"),
        ("1e3", "O'Hara", " true "),
        ("1.0e309", "O'Hara", "true"),
        ("NaN", "O'Hara", "true"),
        ("1_000", "O'Hara", "true"),
        (" 1000.0 ", "B", "false"),
    ]
    config = {"conditions": [{**_THRESHOLD, "operator": operator}, _CONTAINS, _FLAG], "match": match}
    predicate = row_predicate(config)
    with duckdb.connect(":memory:") as db:
        db.execute("CREATE TABLE t(idx integer, amount varchar, account varchar, approved varchar)")
        db.executemany("INSERT INTO t VALUES (?,?,?,?)", [(pos, *row) for pos, row in enumerate(rows)])
        for include_matches in (True, False):
            expected = [
                pos
                for pos, (amount, account, approved) in enumerate(rows)
                if predicate.matches({"amount": amount, "account": account, "approved": approved}) is include_matches
            ]
            query = "SELECT idx FROM t WHERE " + predicate.sql(include_matches=include_matches) + " ORDER BY idx"
            assert [r[0] for r in db.execute(query).fetchall()] == expected


def test_null_safety_and_missing_columns_are_different() -> None:
    assert row_predicate({"conditions": [_OTHER]}).matches({"account": None})
    plain = row_predicate({"conditions": [{**_OTHER, "nullSafe": False}]})
    assert not plain.matches({"account": None})
    assert row_predicate({"conditions": [{"column": "amount", "operator": "is_null"}]}).matches({"amount": None})
    with pytest.raises(ValidationFailed, match="column missing"):
        row_predicate({"match": "any", "conditions": [_PRESENT, _THRESHOLD]}).matches({"account": "A"})
    assert predicate_errors("choose", {"conditions": [_PRESENT, _THRESHOLD]}, {"account"}) == [
        {"code": "filter_column_missing", "column": "amount", "nodeId": "choose"}
    ]
    with pytest.raises(ValidationFailed, match="one input"):
        _generated_sql("filter", {"conditions": [_PRESENT]}, {})


@given(st.lists(st.one_of(st.none(), st.integers(-20, 2000)), max_size=45), st.integers(1, 35))
def test_split_partitions_the_bounded_source_exactly_once_and_preserves_policy(
    amounts: list[int | None], limit: int
) -> None:
    rows: list[dict[str, object]] = [
        {"amount": amount, "id": pos, "securityEnvelope": {"classification": "restricted"}}
        for pos, amount in enumerate(amounts)
    ]
    node = cast(PipelineV2Node, {"id": "split", "config": {"conditions": [_THRESHOLD]}})
    parts = split_rows(node, {"input": rows}, {"tableRows": limit})
    assert sorted(parts["true"] + parts["false"], key=lambda row: int(str(row["id"]))) == rows[:limit]
    assert parts["true"] == [rows[pos] for pos, n in enumerate(amounts[:limit]) if n is not None and n >= 1000]
    assert parts["false"] == [rows[pos] for pos, n in enumerate(amounts[:limit]) if n is None or n < 1000]


def test_legacy_filter_normalizes_and_enforces_single_input() -> None:
    result = validate_pipeline_graph(
        {
            "nodes": [
                {"id": "data", "type": "dataset", "data": {"datasetRef": "raw.orders"}},
                {"id": "f", "type": "filter", "data": {"conditions": [_THRESHOLD], "outputDatasetRef": "work.large"}},
                {"id": "out", "type": "output_dataset", "data": {"outputDatasetRef": "clean.large"}},
            ],
            "edges": [{"source": "data", "target": "f"}, {"source": "f", "target": "out"}],
        }
    )
    assert result["valid"] is True
    canonical = result["normalizedGraph"]
    assert validate_pipeline_graph(canonical)["valid"] is True
    invalid = validate_pipeline_graph(
        {
            "nodes": [{"id": "f", "type": "filter", "data": {"conditions": [_THRESHOLD]}}],
            "edges": [],
        }
    )
    assert "filter_input_count" in {error["code"] for error in invalid["errors"]}


def _split_graph() -> dict[str, object]:
    return {
        "schemaVersion": 2,
        "nodes": [
            {
                "id": "src",
                "kind": "source",
                "descriptorId": "source.dataset",
                "specVersion": 1,
                "config": {"datasetRef": "raw.orders", "schema": [{"name": "amount", "type": "double"}]},
            },
            {
                "id": "route",
                "kind": "transform",
                "descriptorId": "transform.split",
                "specVersion": 1,
                "config": {"outputDatasetRef": "stage.chosen", "conditions": [_THRESHOLD]},
            },
            {
                "id": "filter",
                "kind": "transform",
                "descriptorId": "transform.filter",
                "specVersion": 1,
                "config": {"outputDatasetRef": "stage.filtered", "conditions": [_THRESHOLD]},
            },
            {
                "id": "picked",
                "kind": "output",
                "descriptorId": "output.dataset",
                "specVersion": 1,
                "config": {"outputDatasetRef": "clean.chosen"},
            },
            {
                "id": "rest",
                "kind": "output",
                "descriptorId": "output.dataset",
                "specVersion": 1,
                "config": {"outputDatasetRef": "clean.rest"},
            },
        ],
        "edges": [
            {
                "id": source + "_" + target,
                "sourceNodeId": source,
                "targetNodeId": target,
                "sourcePortId": port,
                "targetPortId": "input",
            }
            for source, port, target in [
                ("src", "dataset", "route"),
                ("route", "true", "filter"),
                ("filter", "dataset", "picked"),
                ("route", "false", "rest"),
            ]
        ],
        "layout": {},
        "outputContract": {"columns": []},
        "tests": [],
        "schedule": None,
    }


def test_split_plan_preserves_the_authored_graph_and_prunes_unselected_outputs() -> None:
    graph = _split_graph()
    canonical = normalize_pipeline_graph(graph)
    complete = compile_pipeline_plan(graph)
    chosen = compile_pipeline_plan(graph, target_node_ids=["picked"])
    split_steps = {
        step.config["splitPort"]: step.node_id for step in complete.nodes if step.config.get("splitNodeId") == "route"
    }
    assert split_steps.keys() == {"true", "false"}
    assert graph == _split_graph()
    assert complete.graph_fingerprint == pipeline_graph_fingerprint(canonical)
    assert complete == compile_pipeline_plan(graph)
    assert [step.node_id for step in chosen.nodes] == ["src", split_steps["true"], "filter", "picked"]
    assert {a.resource_ref for a in complete.artifacts} >= {"stage.chosen_true", "stage.chosen_false"}
    assert all(edge.source_port_id == "dataset" for edge in complete.edges)
    only_split = compile_pipeline_plan(graph, target_node_ids=["route"])
    assert set(only_split.target_node_ids) == set(split_steps.values())
    assert len(only_split.result_artifact_ids) == 2


def test_consecutive_splits_route_independent_outputs_in_both_directions() -> None:
    graph = normalize_pipeline_graph(_split_graph())
    second = next(n for n in graph["nodes"] if n["id"] == "filter")
    second["descriptorId"] = "transform.split"
    next(e for e in graph["edges"] if e["sourceNodeId"] == "filter")["sourcePortId"] = "false"
    plan = compile_pipeline_plan(graph, target_node_ids=["picked"])
    steps = [(n.config.get("splitNodeId"), n.config.get("splitPort")) for n in plan.nodes if n.node_kind == "transform"]
    assert steps == [("route", "true"), ("filter", "false")]
    assert len(plan.edges) == 3
    assert [a.resource_ref for a in plan.artifacts] == [
        "raw.orders",
        "stage.chosen_true",
        "stage.filtered_false",
        "clean.chosen",
    ]


@pytest.mark.parametrize(
    ("field", "value", "expected"),
    [
        ("splitPort", "false", "reserved_split_metadata"),
        ("splitNodeId", "route", "reserved_split_metadata"),
        ("conditions", [_PRESENT], "filter_column_missing"),
        ("outputDatasetRef", "clean.chosen", "split_output_conflict"),
    ],
)
def test_invalid_or_spoofed_split_contract_fails_validation(field: str, value: object, expected: str) -> None:
    graph = normalize_pipeline_graph(_split_graph())
    node = next(n for n in graph["nodes"] if n["id"] == "route")
    node["config"][field] = value
    if field == "outputDatasetRef":
        next(n for n in graph["nodes"] if n["id"] == "picked")["config"][field] = "clean.CHOSEN_true"
    result = validate_pipeline_graph(graph)
    assert result["valid"] is False
    assert expected in {issue["code"] for issue in result["errors"]}

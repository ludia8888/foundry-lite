from __future__ import annotations

import pytest
from foundry_lite.application.services.pipeline_node_evidence_plan import PipelineEvidencePlan
from foundry_lite.domain.errors import InvariantViolation


def test_input_artifact_requires_the_target_nodes_named_incoming_edge() -> None:
    plan = PipelineEvidencePlan(_plan(include_target_edge=False))

    with pytest.raises(InvariantViolation, match="one named incoming edge"):
        plan.input_artifact_spec("target", "raw.orders")


def test_incoming_edge_rejects_missing_or_ambiguous_named_ports() -> None:
    missing = PipelineEvidencePlan(_plan(include_target_edge=False))
    with pytest.raises(InvariantViolation, match="missing or ambiguous"):
        missing.incoming_edge("target", "source", "dataset")

    ambiguous_plan = _plan(include_target_edge=True)
    edges = ambiguous_plan["edges"]
    assert isinstance(edges, list)
    edges.append(dict(edges[0], edgeId="duplicate"))
    ambiguous = PipelineEvidencePlan(ambiguous_plan)
    with pytest.raises(InvariantViolation, match="missing or ambiguous"):
        ambiguous.incoming_edge("target", "source", "dataset")


def _plan(*, include_target_edge: bool) -> dict[str, object]:
    edges: list[dict[str, object]] = []
    if include_target_edge:
        edges.append(
            {
                "edgeId": "source-target",
                "sourceNodeId": "source",
                "sourcePortId": "dataset",
                "targetNodeId": "target",
                "targetPortId": "input",
            }
        )
    return {
        "nodes": [
            {"nodeId": "source", "descriptorId": "source.dataset"},
            {"nodeId": "target", "descriptorId": "output.dataset"},
        ],
        "edges": edges,
        "artifacts": [
            {
                "artifactId": "source-dataset",
                "artifactKind": "dataset_version",
                "producerNodeId": "source",
                "producerPortId": "dataset",
                "resourceRef": "raw.orders",
            }
        ],
    }


def _repeated_plan(*, other_ref: str = "raw.orders", other_version: str = "v1") -> dict[str, object]:
    sources = ("source", "again")
    return {
        "nodes": [
            *({"nodeId": name, "descriptorId": "source.dataset"} for name in sources),
            {"nodeId": "target", "descriptorId": "transform.union"},
        ],
        "edges": [
            {
                "edgeId": name + "-union",
                "sourceNodeId": name,
                "sourcePortId": "dataset",
                "targetNodeId": "target",
                "targetPortId": "inputs",
            }
            for name in sources
        ],
        "artifacts": [
            {
                "producerNodeId": name,
                "producerPortId": "dataset",
                "resourceRef": "raw.orders",
                "artifactKind": "dataset_version",
                "artifactId": name + "-dataset",
            }
            for name in sources
        ],
        "sourceContracts": [
            {"nodeId": "source", "resourceRef": "raw.orders", "versionPins": [{"versionId": "v1"}]},
            {"nodeId": "again", "resourceRef": other_ref, "versionPins": [{"versionId": other_version}]},
        ],
    }


def test_repeated_union_requires_matching_immutable_sources_and_unique_ports() -> None:
    versions = {"raw.orders": "v1"}
    plan = PipelineEvidencePlan(_repeated_plan())
    inputs = plan.dataset_inputs("target", versions)
    assert [edge["sourceNodeId"] for edge, *_ in inputs] == ["source", "again"]
    with pytest.raises(InvariantViolation, match="same Dataset version"):
        PipelineEvidencePlan(_repeated_plan(other_version="v2")).dataset_inputs("target", versions)
    with pytest.raises(InvariantViolation, match="contract Dataset"):
        PipelineEvidencePlan(_repeated_plan(other_ref="raw.other")).dataset_inputs("target", versions)
    with pytest.raises(InvariantViolation, match="input set"):
        plan.dataset_inputs("target", {**versions, "raw.other": "v2"})
    with pytest.raises(InvariantViolation, match="resolve to a named Dataset"):
        plan.dataset_inputs("target", {})
    ambiguous = _repeated_plan()
    edges = ambiguous["edges"]
    assert isinstance(edges, list)
    edges.append(dict(edges[0], edgeId="repeat"))
    with pytest.raises(InvariantViolation, match="missing or ambiguous"):
        PipelineEvidencePlan(ambiguous).dataset_inputs("target", versions)


def test_union_does_not_authorize_ambiguous_sources_for_other_transforms() -> None:
    graph = _repeated_plan()
    nodes = graph["nodes"]
    assert isinstance(nodes, list)
    nodes[-1]["descriptorId"] = "transform.join"
    with pytest.raises(InvariantViolation, match="one named incoming edge"):
        PipelineEvidencePlan(graph).dataset_inputs("target", {"raw.orders": "v1"})

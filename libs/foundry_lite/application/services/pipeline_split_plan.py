"""Lower each connected Split port to a distinct tabular step for execution and audit."""

from __future__ import annotations

from collections.abc import Sequence

from foundry_lite.application.primitives import _json_hash
from foundry_lite.application.services.pipeline_graph_types import PipelineGraphV2, PipelineV2Edge, PipelineV2Node
from foundry_lite.domain.errors import ValidationFailed


def split_execution_graph(
    graph: PipelineGraphV2,
    targets: Sequence[str] = (),
) -> tuple[PipelineGraphV2, tuple[str, ...]]:
    """Keep the authored graph immutable. The tabular committer owns a single artifact per step."""
    splits = {n["id"]: n for n in graph["nodes"] if n["descriptorId"] == "transform.split"}
    if not splits:
        return graph, tuple(targets)
    ids = {n["id"] for n in graph["nodes"]}
    expanded: dict[str, dict[str, PipelineV2Node]] = {}
    nodes: list[PipelineV2Node] = []
    for node in graph["nodes"]:
        key = node["id"]
        if key not in splits:
            nodes.append(node)
            continue
        outputs = _connected_ports(key, graph["edges"])
        expanded[key] = {port: _filter_step(node, port, ids) for port in sorted(outputs)}
        nodes.extend(expanded[key].values())
    edges = _routed_edges(graph["edges"], expanded)
    physical_targets = _execution_targets(targets, expanded)
    return {**graph, "nodes": nodes, "edges": edges}, physical_targets


def _connected_ports(node_id: str, edges: list[PipelineV2Edge]) -> set[str]:
    connected = {edge["sourcePortId"] for edge in edges if edge["sourceNodeId"] == node_id}
    return connected or {"true", "false"}


def _execution_targets(targets: Sequence[str], expanded: dict[str, dict[str, PipelineV2Node]]) -> tuple[str, ...]:
    result: list[str] = []
    for target in targets:
        if target in expanded:
            result.extend(step["id"] for step in expanded[target].values())
        else:
            result.append(target)
    return tuple(sorted(result))


def _filter_step(node: PipelineV2Node, port: str, used: set[str]) -> PipelineV2Node:
    step_id = _execution_id(node["id"], port, used)
    config = node["config"]
    return {
        "id": step_id,
        "descriptorId": "transform.filter",
        "kind": "transform",
        "specVersion": 1,
        "config": {
            **config,
            "splitNodeId": node["id"],
            "splitPort": port,
            "outputDatasetRef": str(config["outputDatasetRef"]).strip() + "_" + port,
        },
    }


def _execution_id(key: str, port: str, used: set[str]) -> str:
    identifier = f"split_{port}_" + _json_hash({"id": key})[:24]
    if identifier in used:
        raise ValidationFailed("split execution identifier collision", details={"id": key})
    used.add(identifier)
    return identifier


def _routed_edges(
    edges: list[PipelineV2Edge],
    expanded: dict[str, dict[str, PipelineV2Node]],
) -> list[PipelineV2Edge]:
    used = {edge["id"] for edge in edges}
    routed: list[PipelineV2Edge] = []
    for edge in edges:
        source, target = edge["sourceNodeId"], edge["targetNodeId"]
        new_edge: PipelineV2Edge = edge.copy()
        if source in expanded:
            step = expanded[source][edge["sourcePortId"]]
            new_edge["sourceNodeId"] = step["id"]
            new_edge["sourcePortId"] = "dataset"
        if target not in expanded:
            routed.append(new_edge)
            continue
        for port, step in expanded[target].items():
            edge_id = _execution_id(edge["id"], port, used)
            routed.append({**new_edge, "id": edge_id, "targetNodeId": step["id"]})
    return routed

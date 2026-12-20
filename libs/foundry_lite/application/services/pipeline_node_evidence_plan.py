"""Read-only execution-plan index used by synchronous Pipeline evidence."""

from __future__ import annotations

from collections.abc import Mapping

from foundry_lite.domain.errors import InvariantViolation

JsonObject = dict[str, object]


class PipelineEvidencePlan:
    """Index named nodes, ports, edges, and pinned model/config coordinates."""

    def __init__(self, execution_plan: Mapping[str, object]) -> None:
        self._plan = dict(execution_plan)

    def node(self, node_id: str) -> JsonObject:
        for node in json_rows(self._plan.get("nodes")):
            if node.get("nodeId") == node_id:
                return node
        raise InvariantViolation("pipeline execution plan node is missing", details={"node_id": node_id})

    def input_artifact_spec(self, node_id: str, dataset_ref: str) -> JsonObject:
        incoming = [edge for edge in json_rows(self._plan.get("edges")) if edge.get("targetNodeId") == node_id]
        specs = [self.artifact_spec(str(edge["sourceNodeId"]), str(edge["sourcePortId"])) for edge in incoming]
        matches = [spec for spec in specs if spec.get("resourceRef") == dataset_ref]
        if len(matches) != 1:
            raise InvariantViolation(
                "pipeline input must resolve through one named incoming edge",
                details={"node_id": node_id, "dataset_ref": dataset_ref, "match_count": len(matches)},
            )
        return matches[0]

    def dataset_inputs(
        self, node_id: str, versions: Mapping[str, str]
    ) -> list[tuple[JsonObject, JsonObject, str, str]]:
        """Preserve per-edge provenance when a Union reads a pinned source more than once."""
        if self.node(node_id).get("descriptorId") != "transform.union":
            result = []
            for ref, version in sorted(versions.items()):
                spec = self.input_artifact_spec(node_id, ref)
                edge = self.incoming_edge(node_id, str(spec["producerNodeId"]), str(spec["producerPortId"]))
                result.append((edge, spec, ref, version))
            return result
        return self._union_inputs(node_id, versions)

    def _union_inputs(self, node_id: str, versions: Mapping[str, str]) -> list[tuple[JsonObject, JsonObject, str, str]]:
        result = []
        counts: dict[str, int] = {}
        for edge in self.incoming_edges(node_id):
            source, port = str(edge["sourceNodeId"]), str(edge["sourcePortId"])
            self.incoming_edge(node_id, source, port)
            spec = self.artifact_spec(source, port)
            ref = str(spec.get("resourceRef"))
            if (
                edge.get("targetPortId") != "inputs"
                or ref not in versions
                or spec.get("artifactKind") != "dataset_version"
            ):
                raise InvariantViolation("Union input must resolve to a named Dataset", details={"node_id": node_id})
            counts[ref] = counts.get(ref, 0) + 1
            result.append((edge, spec, ref, versions[ref]))
        if len(result) < 2 or counts.keys() != versions.keys():
            raise InvariantViolation("Union input set does not match the execution plan", details={"node_id": node_id})
        for edge, _, ref, version in result:
            if counts[ref] > 1:
                self._require_repeated_source(str(edge["sourceNodeId"]), ref, version)
        return result

    def _require_repeated_source(self, source: str, ref: str, version: str) -> None:
        if (
            self.node(source).get("descriptorId") != "source.dataset"
            or self.single_source_version_id(source, dataset_ref=ref) != version
        ):
            raise InvariantViolation("Union inputs must pin the same Dataset version", details={"node_id": source})

    def output_artifact_spec(self, node_id: str) -> JsonObject:
        candidates = [
            spec
            for spec in json_rows(self._plan.get("artifacts"))
            if spec.get("producerNodeId") == node_id and spec.get("artifactKind") == "dataset_version"
        ]
        if len(candidates) != 1:
            raise InvariantViolation(
                "pipeline Dataset node must have one output artifact",
                details={"node_id": node_id, "artifact_count": len(candidates)},
            )
        return candidates[0]

    def artifact_spec(self, node_id: str, port_id: str) -> JsonObject:
        for spec in json_rows(self._plan.get("artifacts")):
            if spec.get("producerNodeId") == node_id and spec.get("producerPortId") == port_id:
                return spec
        raise InvariantViolation(
            "pipeline named output port is missing from execution plan",
            details={"node_id": node_id, "port_id": port_id},
        )

    def incoming_edge(
        self,
        node_id: str,
        source_node_id: str,
        source_port_id: str,
    ) -> JsonObject:
        matches = [
            edge
            for edge in json_rows(self._plan.get("edges"))
            if (
                edge.get("targetNodeId") == node_id
                and edge.get("sourceNodeId") == source_node_id
                and edge.get("sourcePortId") == source_port_id
            )
        ]
        if len(matches) != 1:
            raise InvariantViolation(
                "pipeline named incoming edge is missing or ambiguous",
                details={
                    "node_id": node_id,
                    "source_node_id": source_node_id,
                    "source_port_id": source_port_id,
                    "match_count": len(matches),
                },
            )
        return matches[0]

    def incoming_edges(self, node_id: str) -> tuple[JsonObject, ...]:
        return tuple(edge for edge in json_rows(self._plan.get("edges")) if edge.get("targetNodeId") == node_id)

    def single_source_version_id(self, node_id: str, *, dataset_ref: str | None = None) -> str:
        contracts = [
            contract for contract in json_rows(self._plan.get("sourceContracts")) if contract.get("nodeId") == node_id
        ]
        if len(contracts) != 1:
            raise InvariantViolation(
                "pipeline source node must have one immutable source contract",
                details={"node_id": node_id, "contract_count": len(contracts)},
            )
        if dataset_ref is not None and contracts[0].get("resourceRef") != dataset_ref:
            raise InvariantViolation("pipeline source contract Dataset does not match", details={"node_id": node_id})
        pins = json_rows(contracts[0].get("versionPins"))
        if len(pins) != 1 or not isinstance(pins[0].get("versionId"), str):
            raise InvariantViolation(
                "pipeline Dataset source contract must pin one committed version",
                details={"node_id": node_id, "version_pin_count": len(pins)},
            )
        return str(pins[0]["versionId"])

    def executor_profile(self, node_id: str) -> str:
        capability = self.node(node_id).get("runtimeCapability")
        return str(capability) if isinstance(capability, str) else "tabular_v1_compiler"

    def node_pins(self, node_id: str) -> JsonObject:
        config = self.node(node_id).get("config")
        selected = _selected_config_pins(config if isinstance(config, Mapping) else {})
        return {"config": selected, "modelRefs": json_rows(self._plan.get("modelRefs"))}

    def node_order(self) -> tuple[str, ...]:
        return tuple(str(node["nodeId"]) for node in json_rows(self._plan.get("nodes")))

    def artifact_order(self) -> tuple[str, ...]:
        return tuple(str(artifact["artifactId"]) for artifact in json_rows(self._plan.get("artifacts")))


def json_rows(value: object) -> list[JsonObject]:
    if not isinstance(value, list):
        return []
    return [dict(item) for item in value if isinstance(item, Mapping)]


def _selected_config_pins(config: Mapping[str, object]) -> JsonObject:
    keys = ("modelId", "modelRef", "modelVersion", "promptId", "promptVersion", "processorId", "processorVersion")
    return {key: config[key] for key in keys if key in config}

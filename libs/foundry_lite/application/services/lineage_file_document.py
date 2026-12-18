"""Versioned presentation state for project Data Lineage files. No SQL, paths or sample values."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass

from foundry_lite.application.ports.runtime_repository_types import RuntimeRunQueryResult
from foundry_lite.application.services.dataset_lineage_payloads import LineageGraph
from foundry_lite.domain.errors import ValidationFailed

MAX_NODES = 1000
COLOR_MODES = {"resource", "build", "stale", "transaction", "branch", "size"}
MARKERS = {"#faad63", "#f5d159", "#83d4a9", "#9dbfeb", "#cdb0f2", "#efa5b5"}
TABS = {"preview", "history", "logic", "health", "timeline", "sql"}
type Fields = Mapping[str, object]


def _record(value: object, keys: set[str]) -> Fields:
    if not isinstance(value, Mapping) or set(value) != keys:
        raise ValidationFailed("invalid lineage document structure")
    return value


def _text(value: object, limit: int) -> str:
    if not isinstance(value, str) or not value.strip() or len(value) > limit or any(ord(c) < 32 for c in value):
        raise ValidationFailed("invalid lineage document text")
    return value


def _choice(value: object, values: set[str]) -> str:
    if not isinstance(value, str) or value not in values:
        raise ValidationFailed("unsupported lineage document option")
    return value


def _ids(value: object) -> tuple[str, ...]:
    if not isinstance(value, list) or len(value) > MAX_NODES:
        raise ValidationFailed("invalid lineage node list", details={"limit": MAX_NODES})
    keys = tuple(_text(n, 512) for n in value)
    if len(keys) != len(set(keys)):
        raise ValidationFailed("duplicate lineage node")
    return keys


def _entries(value: object, nodes: set[str]) -> Fields:
    if not isinstance(value, Mapping) or not nodes.issuperset(value):
        raise ValidationFailed("marker or position assigned to a missing node")
    return value


def _number(value: object) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not -1_000_000 <= value <= 1_000_000:
        raise ValidationFailed("invalid lineage coordinate")
    return float(value)


def _point(value: object) -> dict[str, float]:
    point = _record(value, {"x", "y"})
    return {"x": _number(point["x"]), "y": _number(point["y"])}


def _unpack(raw: object) -> tuple[Fields, Fields, tuple[str, ...], tuple[str, ...]]:
    data = _record(raw, {"schemaVersion", "branch", "pinnedVersionId", "tab", "state"})
    if type(data["schemaVersion"]) is not int or data["schemaVersion"] != 1:
        raise ValidationFailed("unsupported lineage document version")
    state = _record(data["state"], {"ids", "selected", "mode", "layout", "positions", "colors"})
    ids = _ids(state["ids"])
    nodes = set(ids)
    selected = _ids(state["selected"])
    if not ids or not nodes.issuperset(selected):
        raise ValidationFailed("save at least one visible node and select only displayed nodes")
    return data, state, ids, selected


@dataclass(frozen=True)
class LineageDocument:
    branch: str
    version_id: str | None
    tab: str | None
    ids: tuple[str, ...]
    selected: tuple[str, ...]
    layout: str
    mode: str
    positions: Mapping[str, Mapping[str, float]]
    colors: Mapping[str, str]

    @classmethod
    def parse(cls, raw: object) -> LineageDocument:
        data, state, ids, selected = _unpack(raw)
        nodes = set(ids)
        return cls(
            branch=_text(data["branch"], 128),
            version_id=None if data["pinnedVersionId"] is None else _text(data["pinnedVersionId"], 200),
            tab=None if data["tab"] is None else _choice(data["tab"], TABS),
            ids=ids,
            selected=selected,
            layout=_choice(state["layout"], {"flow", "group", "rows"}),
            mode=_choice(state["mode"], COLOR_MODES),
            positions={key: _point(pt) for key, pt in _entries(state["positions"], nodes).items()},
            colors={key: _choice(v, MARKERS) for key, v in _entries(state["colors"], nodes).items()},
        )

    def payload(self, visible: set[str] | None = None) -> dict[str, object]:
        allowed = set(self.ids) if visible is None else visible
        return {
            "schemaVersion": 1,
            "branch": self.branch,
            "pinnedVersionId": self.version_id,
            "tab": self.tab,
            "state": {
                "ids": [node for node in self.ids if node in allowed],
                "selected": [node for node in self.selected if node in allowed],
                "layout": self.layout,
                "mode": self.mode,
                "positions": {key: dict(pt) for key, pt in self.positions.items() if key in allowed},
                "colors": {key: val for key, val in self.colors.items() if key in allowed},
            },
        }


def visible_node_ids(graph: LineageGraph, runs: RuntimeRunQueryResult) -> set[str]:
    """Match the current graph model, including auxiliary nodes only at their actual consumed version."""
    nodes = {f"dataset:{row['namespace']}.{row['name']}" for row in graph["datasets"]}
    heads = {row["id"]: v["id"] for row in graph["datasets"] if (v := row["version"]) is not None}
    versions = set(heads.values())
    nodes.update(_source_ids(runs, heads))
    nodes.update(_object_ids(runs, versions))
    return nodes


def _source_ids(runs: RuntimeRunQueryResult, heads: Mapping[str, str]) -> set[str]:
    nodes: set[str] = set()
    for run in runs["syncRuns"]:
        source = run.get("sync_name") or run.get("id")
        target = run.get("output_dataset_id")
        if not isinstance(source, str) or not isinstance(target, str) or target not in heads:
            continue
        if run.get("committed_version_id") == heads[target]:
            nodes.add("source:" + source)
    return nodes


def _object_ids(runs: RuntimeRunQueryResult, versions: set[str]) -> set[str]:
    nodes: set[str] = set()
    for run in runs["indexRuns"]:
        api_name = run.get("object_type_api_name")
        ref = run.get("source_ref")
        if not isinstance(api_name, str) or not isinstance(ref, Mapping):
            continue
        version = ref.get("dataset_version_id")
        if isinstance(version, str) and version in versions:
            nodes.add("objectType:" + api_name)
    return nodes

"""Plan branch and baseline executions over immutable transform trees."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from graphlib import CycleError, TopologicalSorter
from pathlib import Path

from foundry_lite.application.ports.code_repository import BuildInput, CodeFileSnapshot
from foundry_lite.application.ports.dataset_storage import DatasetInspectionPayload
from foundry_lite.application.services.code_commands import Head
from foundry_lite.application.services.dataset.serving_projection import serving_fieldnames
from foundry_lite.domain.errors import ValidationFailed

type Tree = Mapping[str, CodeFileSnapshot]


@dataclass(frozen=True)
class BuildChoice:
    """Extra outputs extend a direct build with all required intermediate transforms."""

    head: Head
    targets: tuple[str, ...] = ()
    include_base: bool = True
    include_head: bool = True


@dataclass(frozen=True)
class ImpactPlan:
    """Direct edits, reachable outputs and the set included in this comparison."""

    direct: tuple[str, ...]
    derived: tuple[str, ...]
    selected: tuple[str, ...]


@dataclass(frozen=True)
class BoundInput:
    """An immutable input version pinned for both sides, with its projected columns."""

    metadata: BuildInput
    paths: tuple[Path, ...]
    primary_key: tuple[str, ...] = ()


@dataclass(frozen=True)
class BuildAccess:
    """Current freshness and key hints, computed from authorized version metadata only."""

    changed_inputs: list[str]
    input_keys: dict[str, tuple[str, ...]]


@dataclass(frozen=True)
class BuildStep:
    """A snapshot SQL transform whose source visibility has already been verified."""

    api_name: str
    side: str
    snapshot: CodeFileSnapshot
    sql: str


def bind_version(
    info: DatasetInspectionPayload, metadata: Mapping[str, object], masked: set[str], paths: tuple[Path, ...]
) -> BoundInput:
    """Exclude restricted columns before handing any file-backed view to SQL."""
    hidden = {name.casefold() for name in masked}
    names = serving_fieldnames(metadata.get("servingColumns"), info["schema"].get("columns"))
    visible = [n for n in names if n.casefold() not in hidden]
    key = info["schema"].get("primary_key")
    return BoundInput(
        BuildInput(versionId=info["version"]["id"], columns=visible, rowCount=info["version"]["row_count"]),
        paths,
        tuple(key) if isinstance(key, list) and all(isinstance(k, str) and k in visible for k in key) else (),
    )


def dependencies(tree: Tree) -> dict[str, set[str]]:
    """Resolve dataset dependencies by visible producer, without executing SQL."""
    producers: dict[str, set[str]] = {}
    for name, file in tree.items():
        producers.setdefault(file["row"]["output_dataset_ref"], set()).add(name)
    return {
        name: {source for ref in entry["row"]["inputs"].values() for source in producers.get(ref, ())}
        for name, entry in tree.items()
    }


def _extend(starts: set[str], links: dict[str, set[str]]) -> set[str]:
    """Visit every reachable transform once, even when the proposed graph is cyclic."""
    result = set(starts)
    pending = list(starts)
    while pending:
        node = pending.pop()
        for linked in links.get(node, ()):
            if linked not in result:
                result.add(linked)
                pending.append(linked)
    return result


def impact_plan(tree: Tree, changed: list[str], targets: tuple[str, ...]) -> ImpactPlan:
    """Include selected descendants and paths leading back to changed transforms."""
    direct = set(changed)
    parents = dependencies(tree)
    children: dict[str, set[str]] = {}
    for child, sources in parents.items():
        for source in sources:
            children.setdefault(source, set()).add(child)
    affected = _extend(direct, children)
    if not set(targets) <= affected:
        raise ValidationFailed("select datasets downstream of the proposed SQL changes")
    selected = direct | (_extend(set(targets) | direct, parents) & affected)
    return ImpactPlan(tuple(sorted(direct)), tuple(sorted(affected - direct)), tuple(sorted(selected)))


def execution_order(tree: Tree, selection: tuple[str, ...]) -> list[str]:
    """Compute branch dependencies in order and reject ambiguous producers or cycles."""
    names = set(selection) & tree.keys()
    if len(names) > 30:
        raise ValidationFailed("select at most 30 SQL files including dependencies")
    outputs = [tree[n]["row"]["output_dataset_ref"] for n in names]
    if len(set(outputs)) != len(outputs):
        raise ValidationFailed("multiple selected SQL files write the same dataset")
    parents = dependencies(tree)
    graph = {n: sorted(parents[n] & names) for n in sorted(names)}
    try:
        order = list(TopologicalSorter(graph).static_order())
    except CycleError as exc:
        raise ValidationFailed("branch dataset dependencies contain a cycle") from exc
    if any(tree[n]["row"]["mode"] != "snapshot" for n in names):
        raise ValidationFailed("isolated SQL builds currently require snapshot outputs")
    return order

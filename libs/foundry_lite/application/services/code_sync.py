"""Three-way reconciliation of immutable SQL trees, retaining the original branch."""

from __future__ import annotations

from dataclasses import dataclass

from foundry_lite.application.ports.code_repository import CodeCommitRow, CodeFileSnapshot
from foundry_lite.application.primitives import _json_hash
from foundry_lite.application.services.code_commands import SyncChoice, changed_names
from foundry_lite.domain.errors import ConflictDetected, PermissionDenied, ValidationFailed

type Tree = dict[str, CodeFileSnapshot]


@dataclass(frozen=True)
class SyncPlan:
    """A snapshot of visible main revisions and categories of file-level changes."""

    revision: str
    incoming: list[str]
    local: list[str]
    conflicts: list[str]


def sync_plan(base: CodeCommitRow, head: CodeCommitRow, main: Tree) -> SyncPlan:
    """Fail closed if an earlier base file is no longer accessible or was removed."""
    if not base["files"].keys() <= main.keys():
        raise PermissionDenied("not all original SQL files are available for synchronization")
    previous = {name: item["revision"] for name, item in base["files"].items()}
    current = {name: item["revision"] for name, item in main.items()}
    incoming = {name for name, revision in current.items() if previous.get(name) != revision}
    local = {name for name in changed_names(base, head) if head["files"][name]["revision"] != current.get(name)}
    return SyncPlan(
        revision=_json_hash(current),
        incoming=sorted(incoming - local),
        local=sorted(local - incoming),
        conflicts=sorted(local & incoming),
    )


def reconcile(plan: SyncPlan, head: CodeCommitRow, main: Tree, choice: SyncChoice) -> Tree:
    """Take only explicit choices for overlapping edits. Never publish to main."""
    if plan.revision != choice.expected_main:
        raise ConflictDetected("main changed, refresh the synchronization preview")
    if set(plan.conflicts) != set(choice.resolutions):
        raise ValidationFailed("choose a version for each conflicting file")
    if not set(choice.resolutions.values()) <= {"main", "branch"}:
        raise ValidationFailed("unknown conflict resolution")
    result = dict(main)
    selected = plan.local + [name for name, value in choice.resolutions.items() if value == "branch"]
    for name in selected:
        result[name] = head["files"][name]
    if len(result) > 500:
        raise ValidationFailed("repository exceeds 500 SQL files")
    return result

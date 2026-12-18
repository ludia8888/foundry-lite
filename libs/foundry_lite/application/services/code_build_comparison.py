"""Exact, bounded key comparisons over authorized snapshots of a single build."""

from __future__ import annotations

import json
from dataclasses import dataclass

from foundry_lite.application.ports.compute_adapter import DatasetExplorationResult, TabularRow
from foundry_lite.domain.errors import ValidationFailed

MAX_ROWS = 1000
type Payload = dict[str, object]


@dataclass(frozen=True)
class Comparison:
    """A transform output pair or the pinned and current versions of a fallback input."""

    source: str
    name: str
    key: str


def _index(page: DatasetExplorationResult, key: str) -> dict[str, TabularRow]:
    if page["rowCount"] > MAX_ROWS or len(page["rows"]) != page["rowCount"]:
        raise ValidationFailed("compare two complete versions of at most 1000 rows each")
    rows = {}
    for row in page["rows"]:
        value = row.get(key)
        if value is None or isinstance(value, (dict, list)):
            raise ValidationFailed("choose a non-null scalar key shared by both versions")
        identity = json.dumps(value, ensure_ascii=False, default=str)
        if identity in rows:
            raise ValidationFailed("choose a unique key in each version")
        rows[identity] = row
    return rows


def _difference(key: str, before: TabularRow | None, after: TabularRow | None) -> Payload:
    left, right = before or {}, after or {}
    columns = sorted(set(left) | set(right))
    changes = [name for name in columns if _changed(name, left, right)]
    kind = _kind(before, after, changes)
    return {
        "key": right.get(key, left.get(key)),
        "kind": kind,
        "columns": changes,
        "before": {name: left[name] for name in changes if name in left},
        "after": {name: right[name] for name in changes if name in right},
    }


def compare_rows(before: DatasetExplorationResult, after: DatasetExplorationResult, key: str) -> Payload:
    """Never infer equivalence from row position or silently compare only the first page."""
    left = _index(before, key)
    right = _index(after, key)
    counts: dict[str, int] = {"added": 0, "removed": 0, "modified": 0, "same": 0}
    changes = []
    for identity in sorted(set(left) | set(right)):
        delta = _difference(key, left.get(identity), right.get(identity))
        kind = str(delta["kind"])
        counts[kind] += 1
        if kind != "same":
            changes.append(delta)
    return {
        "beforeVersion": before["versionId"],
        "afterVersion": after["versionId"],
        "counts": counts,
        "changes": changes,
    }


def require_comparable(key: str, columns: list[str], size: int) -> None:
    """Validate metadata even for empty results."""
    if key not in columns:
        raise ValidationFailed("choose a visible key shared by both versions")
    if size > MAX_ROWS:
        raise ValidationFailed("compare at most 1000 rows per version")


def _changed(column: str, left: TabularRow, right: TabularRow) -> bool:
    if column not in left or column not in right:
        return True
    return type(left[column]) is not type(right[column]) or left[column] != right[column]


def _kind(before: TabularRow | None, after: TabularRow | None, changes: list[str]) -> str:
    if before is None:
        return "added"
    if after is None:
        return "removed"
    return "modified" if changes else "same"

"""Exact, bounded key comparisons over authorized snapshots of a single build."""

from __future__ import annotations

import json
from dataclasses import dataclass

from foundry_lite.application.ports.compute_adapter import DatasetExplorationResult, TabularRow
from foundry_lite.domain.errors import ValidationFailed

MAX_ROWS = 1000
MAX_KEY_COLUMNS = 4
type MatchKey = str | tuple[str, ...]
type Payload = dict[str, object]


@dataclass(frozen=True)
class Comparison:
    """A transform output pair or the pinned and selected versions of a fallback input."""

    source: str
    name: str
    key: str
    additional_keys: tuple[str, ...] = ()
    input_version: str | None = None

    def keys(self) -> tuple[str, ...]:
        if self.input_version is not None and (self.source != "input" or self.input_version in ("", "latest")):
            raise ValidationFailed("choose an exact version of the selected input")
        return _key_columns((self.key, *self.additional_keys))


def suggested_key(key: tuple[str, ...], columns: list[str]) -> tuple[str, ...]:
    """Never suggest a partial or masked primary key, even when the caller sees more than the builder."""
    if len(key) > MAX_KEY_COLUMNS or len(set(key)) != len(key) or not set(key).issubset(columns):
        return ()
    return key


def _key_columns(key: MatchKey) -> tuple[str, ...]:
    names = (key,) if isinstance(key, str) else key
    if not 1 <= len(names) <= MAX_KEY_COLUMNS or len(set(names)) != len(names):
        raise ValidationFailed("choose between one and four distinct key columns")
    if any(not name.strip() or len(name) > 256 for name in names):
        raise ValidationFailed(
            "choose a visible key shared by both versions", details={"comparisonIssue": "missing_column"}
        )
    return names


def _index(page: DatasetExplorationResult, keys: tuple[str, ...]) -> dict[str, TabularRow]:
    if page["rowCount"] > MAX_ROWS or len(page["rows"]) != page["rowCount"]:
        raise ValidationFailed(
            "compare two complete versions of at most 1000 rows each", details={"comparisonIssue": "incomplete"}
        )
    rows = {}
    for row in page["rows"]:
        values = tuple(row.get(key) for key in keys)
        if any(value is None or isinstance(value, (dict, list)) for value in values):
            raise ValidationFailed(
                "choose a non-null scalar key shared by both versions", details={"comparisonIssue": "empty_or_nested"}
            )
        identity = json.dumps(values, ensure_ascii=False, default=str)
        if identity in rows:
            raise ValidationFailed("choose a unique key in each version", details={"comparisonIssue": "duplicate"})
        rows[identity] = row
    return rows


def _identity_values(keys: tuple[str, ...], row: TabularRow) -> object:
    """Preserve the existing scalar result when the caller selects one key."""
    if len(keys) == 1:
        return row[keys[0]]
    return {name: row[name] for name in keys}


def _difference(keys: tuple[str, ...], before: TabularRow | None, after: TabularRow | None) -> Payload:
    left, right = before or {}, after or {}
    columns = sorted(set(left) | set(right))
    changes = [name for name in columns if _changed(name, left, right)]
    kind = _kind(before, after, changes)
    return {
        "key": _identity_values(keys, right or left),
        "kind": kind,
        "columns": changes,
        "before": {name: left[name] for name in changes if name in left},
        "after": {name: right[name] for name in changes if name in right},
    }


def compare_rows(before: DatasetExplorationResult, after: DatasetExplorationResult, key: MatchKey) -> Payload:
    """Never infer equivalence from row position or silently compare only the first page."""
    keys = _key_columns(key)
    left = _index(before, keys)
    right = _index(after, keys)
    counts: dict[str, int] = {"added": 0, "removed": 0, "modified": 0, "same": 0}
    changes = []
    for identity in sorted(set(left) | set(right)):
        delta = _difference(keys, left.get(identity), right.get(identity))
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


def require_comparable(key: MatchKey, columns: list[str], size: int) -> None:
    """Validate metadata even for empty results."""
    if not set(_key_columns(key)).issubset(columns):
        raise ValidationFailed(
            "choose a visible key shared by both versions", details={"comparisonIssue": "missing_column"}
        )
    if size > MAX_ROWS:
        raise ValidationFailed("compare at most 1000 rows per version", details={"comparisonIssue": "too_many_rows"})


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

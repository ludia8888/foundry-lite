"""Row-join helpers for bounded, non-committing Pipeline Builder previews.

Split out of ``pipeline_preview_transforms`` to keep that module under the
application module-size limit. The governance-sensitive part lives here: a
joined row must carry the *strongest* classification of its inputs, because a
plain dict merge lets the right input's ``securityEnvelope`` silently overwrite
the left's and understate the preview's governance passport.
"""

from __future__ import annotations

from collections.abc import Iterator, Mapping, Sequence
from itertools import islice

from foundry_lite.domain.classification import classification_rank

JsonObject = dict[str, object]


def join_rows(
    left: Sequence[JsonObject],
    right: Sequence[JsonObject],
    left_key: str,
    right_key: str,
    join_type: str,
    *,
    limit: int | None = None,
) -> list[JsonObject]:
    """Follow SQL equality and stop at the preview boundary even for many-to-many joins."""
    names = _right_column_names(left, right)
    rows = _joined_rows(left, right, left_key, right_key, join_type, names)
    return list(islice(rows, limit))


def _right_column_names(left: Sequence[JsonObject], right: Sequence[JsonObject]) -> dict[str, str]:
    # Use the same case-insensitive duplicate names as our DuckDB subquery.
    # Classifications are merged separately and must never become an ordinary field.
    used = {name.lower() for row in left for name in row}
    result: dict[str, str] = {}
    for name in dict.fromkeys(key for row in right for key in row):
        if name == "securityEnvelope":
            continue
        alias = name
        index = 0
        while alias.lower() in used:
            index += 1
            alias = f"{name}_{index}"
        used.add(alias.lower())
        result[name] = alias
    return result


def _joined_rows(
    left: Sequence[JsonObject],
    right: Sequence[JsonObject],
    left_key: str,
    right_key: str,
    join_type: str,
    names: Mapping[str, str],
) -> Iterator[JsonObject]:
    matched_right: set[int] = set()
    for left_row in left:
        value = left_row.get(left_key)
        matched = False
        for index, row in enumerate(right):
            if value is None or value != row.get(right_key):
                continue
            matched = True
            matched_right.add(index)
            yield _merged_join_row(left_row, _named_right_row(row, names))
        if not matched and join_type in {"left", "full outer"}:
            yield dict(left_row)
    if join_type in {"right", "full outer"}:
        for index, row in enumerate(right):
            if index not in matched_right:
                yield _named_right_row(row, names)


def _named_right_row(row: JsonObject, names: Mapping[str, str]) -> JsonObject:
    return {names.get(name, name): value for name, value in row.items()}


def _merged_join_row(left_row: JsonObject, right_row: JsonObject) -> JsonObject:
    merged = {**left_row, **right_row}
    # The dict-merge lets the right input's securityEnvelope overwrite the left's,
    # dropping the left classification from the joined row and understating the
    # preview's governance passport. The merged row must carry the strongest
    # classification of its inputs.
    envelope = _stronger_security_envelope(left_row.get("securityEnvelope"), right_row.get("securityEnvelope"))
    if envelope is not None:
        merged["securityEnvelope"] = envelope
    else:
        merged.pop("securityEnvelope", None)
    return merged


def _stronger_security_envelope(left: object, right: object) -> Mapping[str, object] | None:
    left_env = left if isinstance(left, Mapping) else None
    right_env = right if isinstance(right, Mapping) else None
    if left_env is None:
        return right_env
    if right_env is None:
        return left_env
    left_rank = classification_rank(left_env.get("classification"))
    right_rank = classification_rank(right_env.get("classification"))
    # Fail closed: an unrankable (unknown) classification is treated as at least
    # as strong as any known one, so it is never dropped in favor of a weaker label.
    if left_rank is None:
        return left_env
    if right_rank is None:
        return right_env
    return left_env if left_rank >= right_rank else right_env

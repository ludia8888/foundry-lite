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

from foundry_lite.application.services.pipeline_join_options import JoinOptions
from foundry_lite.domain.classification import classification_rank

JsonObject = dict[str, object]


def join_rows(
    left: Sequence[JsonObject],
    right: Sequence[JsonObject],
    options: JoinOptions,
    join_type: str,
    *,
    limit: int | None = None,
) -> list[JsonObject]:
    """Stop at the preview boundary even for many-to-many joins."""
    names = {} if options.columns else _right_column_names(left, right)
    matches = _pairs(left, right, options, join_type)
    return [_output_row(lhs, rhs, options, names) for lhs, rhs in islice(matches, limit)]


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


def _pairs(
    left: Sequence[JsonObject],
    right: Sequence[JsonObject],
    options: JoinOptions,
    join_type: str,
) -> Iterator[tuple[JsonObject, JsonObject]]:
    matched_right: set[int] = set()
    for left_row in left:
        matched = False
        for index, row in enumerate(right):
            if not _matches(left_row, row, options):
                continue
            matched = True
            matched_right.add(index)
            yield left_row, row
        if not matched and join_type in {"left", "full outer"}:
            yield left_row, {}
    if join_type in {"right", "full outer"}:
        for index, row in enumerate(right):
            if index not in matched_right:
                yield {}, row


def _matches(left: JsonObject, right: JsonObject, options: JoinOptions) -> bool:
    # The optional null-safe comparison is SQL IS NOT DISTINCT FROM.
    return all(
        (null_safe or left.get(lhs) is not None) and left.get(lhs) == right.get(rhs)
        for lhs, rhs, null_safe in options.keys
    )


def _output_row(left: JsonObject, right: JsonObject, options: JoinOptions, names: Mapping[str, str]) -> JsonObject:
    if options.columns:
        sides = {"left": left, "right": right}
        merged = {field.name: sides[field.side].get(field.source) for field in options.columns}
    else:
        merged = {**left, **{names.get(key, key): value for key, value in right.items()}}
    # Selecting a subset of fields never discards either row's security envelope.
    envelope = _stronger_security_envelope(left.get("securityEnvelope"), right.get("securityEnvelope"))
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

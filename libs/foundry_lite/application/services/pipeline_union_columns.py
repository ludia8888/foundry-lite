"""Describe differences without coercing or reordering strict Union inputs."""

from __future__ import annotations

from collections import Counter
from collections.abc import Sequence

from foundry_lite.application.services.pipeline_graph_contracts import JsonObject

type Signature = tuple[tuple[str, str], ...]
type Columns = dict[tuple[str, int], tuple[int, str]]
_MAX_DIFFERENCES = 50


def _index(schema: Signature) -> Columns:
    """Keep repeated names separate and report one-based column positions."""
    seen: Counter[str] = Counter()
    indexed: Columns = {}
    for position, (name, dtype) in enumerate(schema, start=1):
        seen[name] += 1
        indexed[(name, seen[name])] = position, dtype
    return indexed


def _differences(expected: Columns, actual: Columns) -> JsonObject:
    rows: list[JsonObject] = []
    count = 0
    for key in expected | actual:
        left = expected.get(key)
        right = actual.get(key)
        if left == right:
            continue
        count += 1
        if len(rows) < _MAX_DIFFERENCES:
            rows.append(
                {
                    "name": key[0],
                    "expectedPosition": left[0] if left else None,
                    "actualPosition": right[0] if right else None,
                    "expectedType": left[1] if left else None,
                    "actualType": right[1] if right else None,
                }
            )
    return {"differenceCount": count, "columnDifferences": rows}


def union_schema_errors(node_id: str, schemas: Sequence[tuple[str, Signature]]) -> list[JsonObject]:
    """Compare all known inputs with the first known schema in edge order."""
    if len(schemas) < 2:
        return []
    source, reference = schemas[0]
    expected = _index(reference)
    return [
        {
            "code": "union_schema_mismatch",
            "nodeId": node_id,
            "expectedSource": source,
            "actualSource": other,
            **_differences(expected, _index(signature)),
        }
        for other, signature in schemas[1:]
        if reference != signature
    ]

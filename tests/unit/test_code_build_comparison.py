"""Direct rules for masking and keyed comparison of isolated SQL results."""

from __future__ import annotations

import pytest
from foundry_lite.application.ports.code_repository import BuildOutput
from foundry_lite.application.ports.compute_adapter import DatasetExplorationResult, TabularRow
from foundry_lite.application.services.code_build_comparison import compare_rows, require_comparable, suggested_key
from foundry_lite.application.services.code_build_views import validate_column_names
from foundry_lite.domain.errors import ValidationFailed
from hypothesis import given
from hypothesis import strategies as st


def test_masking_covers_case_variants() -> None:
    output = BuildOutput(
        apiName="orders",
        datasetRef="demo.orders",
        side="head",
        revision="one",
        versionId="v",
        datasetId="orders",
        manifestUri="private",
        contentHash="hash",
        rowCount=2,
        byteSize=12,
        columns={"Margin": "Double"},
        inputs={},
        checks=[],
        durationMs=1,
    )
    assert not validate_column_names(output, {"margin"})
    assert validate_column_names(output, {"tax"})


def page(*rows: TabularRow) -> DatasetExplorationResult:
    return DatasetExplorationResult(
        datasetRef="a.b", versionId="v", rowCount=len(rows), filteredRowCount=len(rows), rows=list(rows), profile=None
    )


@given(st.lists(st.integers(), unique=True, max_size=50))
def test_order_never_changes_identity(keys: list[int]) -> None:
    rows: list[TabularRow] = [{"id": key, "amount": None} for key in keys]
    assert compare_rows(page(*rows), page(*reversed(rows)), "id")["changes"] == []


def test_missing_is_distinct_from_null_and_keys_must_be_unique() -> None:
    before = page({"id": 1}, {"id": 2})
    after = page({"id": 1, "value": None}, {"id": 3})
    result = compare_rows(before, after, "id")
    assert result["counts"] == {"added": 1, "removed": 1, "modified": 1, "same": 0}
    for invalid in [page({"id": None}), page({"id": 1}, {"id": 1}), page({"id": []})]:
        with pytest.raises(ValidationFailed):
            compare_rows(before, invalid, "id")
    with pytest.raises(ValidationFailed):
        require_comparable("id", ["id"], 1001)
    with pytest.raises(ValidationFailed):
        require_comparable("id", [], 0)
    before["rowCount"] = 3
    with pytest.raises(ValidationFailed):
        compare_rows(before, after, "id")


def test_composite_identity_keeps_tuple_boundaries_scalar_types_and_key_order() -> None:
    before = page(
        {"x": "a|b", "y": "c", "qty": 1},
        {"x": "a", "y": "b|c", "qty": 2},
        {"x": 1, "y": "c", "qty": 3},
        {"x": "1", "y": "c", "qty": 4},
    )
    after = page(*reversed(before["rows"][:-1]), {"x": "1", "y": "c", "qty": 6})
    result = compare_rows(before, after, ("y", "x"))
    assert result["counts"] == {"modified": 1, "removed": 0, "added": 0, "same": 3}
    assert result["changes"] == [
        {
            "key": {"y": "c", "x": "1"},
            "kind": "modified",
            "columns": ["qty"],
            "before": {"qty": 4},
            "after": {"qty": 6},
        }
    ]
    for bad in [page({"x": 1, "y": 2}, {"x": 1, "y": 2}), page({"x": 1}), page({"x": 1, "y": None})]:
        with pytest.raises(ValidationFailed):
            compare_rows(before, bad, ("x", "y"))
    for keys in [(), ("x", "x"), ("x", " "), ("a", "b", "c", "d", "e")]:
        with pytest.raises(ValidationFailed):
            compare_rows(page(), page(), keys)
    with pytest.raises(ValidationFailed):
        require_comparable(("x", "y"), ["x"], 0)


@given(st.lists(st.tuples(st.integers(-2, 2), st.text(max_size=8)), unique=True, max_size=20))
def test_order_never_changes_composite_identity(keys: list[tuple[int, str]]) -> None:
    rows: list[TabularRow] = [{"customer": customer, "order": order} for customer, order in keys]
    assert compare_rows(page(*rows), page(*reversed(rows)), ("customer", "order"))["changes"] == []


def test_registered_primary_key_must_be_entirely_visible_in_the_build() -> None:
    key = ("order_id", "line_id")
    assert suggested_key(key, ["line_id", "amount", "order_id"]) == key
    assert not suggested_key(key, ["order_id"])
    assert not suggested_key(("order_id", "order_id"), ["order_id"])
    assert not suggested_key(tuple("abcde"), list("abcde"))

"""Direct rules for masking and keyed comparison of isolated SQL results."""

from __future__ import annotations

import pytest
from foundry_lite.application.ports.code_repository import BuildOutput
from foundry_lite.application.ports.compute_adapter import DatasetExplorationResult, TabularRow
from foundry_lite.application.services.code_build_comparison import compare_rows, require_comparable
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

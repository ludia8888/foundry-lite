"""Document shape, revision and size boundaries are enforced at the application boundary."""

from __future__ import annotations

import pytest
from foundry_lite.application.services.exploration_documents import (
    ExplorationChange,
    ExplorationInput,
    ExplorationTarget,
)
from foundry_lite.application.services.exploration_members import require_size
from foundry_lite.domain.errors import ValidationFailed


def test_empty_or_duplicate_identifiers_never_become_all_matching_rows() -> None:
    for ids in ([], [""], ["A", "A"], ["a"] * 5001):
        with pytest.raises(ValidationFailed):
            ExplorationInput(mode="selected", object_ids=ids).validate_source("list")
    with pytest.raises(ValidationFailed):
        ExplorationInput().validate_source("list")
    ExplorationInput(mode="matching").validate_source("list")
    with pytest.raises(ValidationFailed):
        ExplorationInput(mode="matching").validate_source("exploration")


def test_previous_versions_and_file_location_are_explicit() -> None:
    doc = ExplorationInput(mode="selected", object_ids=["selected"])
    with pytest.raises(ValidationFailed):
        ExplorationChange("one", 1, doc, 1).request()
    with pytest.raises(ValidationFailed):
        ExplorationChange("one", 1, None).request()
    with pytest.raises(ValidationFailed):
        ExplorationChange("one", 0, doc).request()
    assert ExplorationChange("one", 2, None, 1).request()["restoreVersion"] == 1
    with pytest.raises(ValidationFailed):
        ExplorationTarget("  ", "list", "Customer").request()
    with pytest.raises(ValidationFailed):
        ExplorationTarget("names", "list", "Customer", folder_id="f").request()


def test_filter_limits_allow_a_large_primary_key_set_without_unbounded_expressions() -> None:
    term: dict[str, object] = {"property": "id", "op": "in", "value": list(range(5000))}
    ExplorationInput(mode="matching", filter_ast=term).request()
    deep = term
    for _ in range(31):
        deep = {"and": [deep]}
    ExplorationInput(mode="matching", filter_ast=deep).request()
    for invalid in ({"or": [deep]}, {"and": [term] * 512}, {**term, "value": ["\x00"]}, {**term, "value": [[]]}):
        with pytest.raises(ValidationFailed):
            ExplorationInput(mode="matching", filter_ast=invalid).request()


def test_document_size_counts_bytes_and_rejects_nonfinite_values() -> None:
    require_size({"한글": "가" * 300_000})
    with pytest.raises(ValidationFailed, match="1 MiB"):
        require_size({"한글": "가" * 350_000})
    with pytest.raises(ValidationFailed):
        require_size({"value": float("nan")})

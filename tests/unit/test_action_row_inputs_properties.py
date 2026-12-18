"""The batch preview must follow object identity, not the visible table order."""

from __future__ import annotations

import pytest
from foundry_lite.application.action_types import ActionBatchSelection
from foundry_lite.application.services.action_batch_helpers import batch_command
from foundry_lite.domain.errors import ValidationFailed
from hypothesis import given
from hypothesis import strategies as st

scalar = st.one_of(
    st.none(),
    st.booleans(),
    st.integers(),
    st.floats(allow_nan=False, allow_infinity=False),
    st.text(max_size=65),
)
parameters = st.dictionaries(st.text(min_size=1, max_size=25), scalar, min_size=1, max_size=8)


def _target(name: str, values: dict[str, object], version: int = 1) -> dict[str, object]:
    return {"object_id": name, "expected_object_version": version, "params": values}


def _selection(*targets: dict[str, object]) -> ActionBatchSelection:
    return ActionBatchSelection("RecordNote", "Order", targets, {})


@given(parameters, parameters, st.integers(min_value=1, max_value=10**9))
def test_review_freezes_values_and_versions_but_ignores_dictionary_key_order(
    first: dict[str, object],
    second: dict[str, object],
    version: int,
) -> None:
    left = _target("left", first, version)
    right = _target("right", second)
    before = batch_command(_selection(left, right), idempotency_key="")
    reordered = _target("left", dict(reversed(first.items())), version)
    preview = batch_command(_selection(reordered, right), idempotency_key="")
    assert preview.request_fingerprint == before.request_fingerprint
    assert batch_command(_selection(right, left), idempotency_key="").request_fingerprint != before.request_fingerprint
    advanced = _target("left", first, version + 1)
    assert (
        batch_command(_selection(advanced, right), idempotency_key="").request_fingerprint != before.request_fingerprint
    )
    saved = dict(first)
    first.clear()
    assert before.values_for(before.targets[0]) == saved
    assert batch_command(_selection(left, right), idempotency_key="").request_fingerprint != before.request_fingerprint


@given(parameters, st.one_of(st.lists(scalar, max_size=5), parameters))
def test_mixed_or_nested_row_values_do_not_silently_become_shared_inputs(
    first: dict[str, object], invalid: object
) -> None:
    left = _target("left", first)
    with pytest.raises(ValidationFailed):
        batch_command(_selection(left, {"object_id": "right", "expected_object_version": 1}), idempotency_key="")
    with pytest.raises(ValidationFailed):
        batch_command(_selection(left, _target("right", {"value": invalid})), idempotency_key="")

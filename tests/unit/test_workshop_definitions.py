"""Workshop accepts bounded JSON only and assigns version metadata on the server."""

from __future__ import annotations

from dataclasses import replace

import pytest
from foundry_lite.application.services.workshop_definitions import (
    SaveLayout,
    WorkshopChange,
    require_change,
    require_definition,
    require_ref,
)
from foundry_lite.domain.errors import ValidationFailed


@pytest.mark.parametrize("ref", ["", ".", "../outside", "x/y", "x\\y", "a?b", "a#b", "a b", "a" * 161])
def test_resource_path_segments_reject_ambiguous_routes(ref: str) -> None:
    with pytest.raises(ValidationFailed):
        require_ref(ref)


@pytest.mark.parametrize(
    "invalid",
    [
        {"name": ""},
        {"page": None},
        {"pages": []},
        {"theme": {"__proto__": {}}},
        {"header": "a" * 2_097_152},
        {"purpose": "bad\x00text"},
        {"purpose": float("inf")},
    ],
)
def test_bad_layout_cannot_replace_a_working_version(invalid: dict) -> None:
    page = {"id": "daily", "name": "배송 확인", "sections": []}
    original = {"name": "Orders", "page": page, "pages": [page]}
    require_definition(original)
    with pytest.raises(ValidationFailed):
        require_definition({**original, **invalid})


def test_bad_ids_depth_and_unknown_version_do_not_reach_storage() -> None:
    page = {"id": "daily", "name": "배송 확인", "sections": []}
    original = {"name": "Orders", "page": page, "pages": [page]}
    change = WorkshopChange("orders", 0, SaveLayout(original))
    require_change(change, "request")
    with pytest.raises(ValidationFailed):
        require_change(replace(change, expected_revision=-1), "request")
    with pytest.raises(ValidationFailed):
        require_definition({**original, "pages": [page, page]})
    nested: dict = {}
    for _ in range(34):
        nested = {"child": nested}
    with pytest.raises(ValidationFailed):
        require_definition({**original, "header": nested})

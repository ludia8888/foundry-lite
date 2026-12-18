"""Bound personal lists and never resurrect members or groups hidden in the current catalog."""

from __future__ import annotations

import pytest
from foundry_lite.application.ports.ontology_discovery_repository import DiscoveryRow
from foundry_lite.application.services.ontology_discovery import DiscoveryChange, TypeGroupChange, make_home
from foundry_lite.application.services.ontology_discovery_access import require_references
from foundry_lite.domain.errors import ConflictDetected, NotFound, ValidationFailed


def example() -> DiscoveryRow:
    return DiscoveryRow(
        tenant_id="t",
        actor_user_id="u",
        version=2,
        favorite_objects=["Order", "Hidden"],
        favorite_groups=["missing"],
        recent_objects=["Hidden", "Order"],
        sections=["group:missing", "favorites"],
        items_per_section=3,
        updated_at="now",
    )


def test_personal_pins_and_sections_are_filtered_in_the_current_context() -> None:
    home = make_home("v", example(), {"Order"}, [], [])
    assert home["sections"] == ["favorites"]
    assert home["recentObjects"] == home["favoriteObjects"] == ["Order"]
    assert home["favoriteGroups"] == []
    with pytest.raises(NotFound):
        require_references(DiscoveryChange("favoriteGroup", group_id="missing", is_favorite=True), {"Order"}, set())


def test_visits_are_distinct_and_bounded_and_configuration_is_versioned() -> None:
    row = example()
    for i in range(50):
        DiscoveryChange("view", object_type=str(i)).apply_to(row)
    DiscoveryChange("view", object_type="35").apply_to(row)
    assert row["recent_objects"][:2] == ["35", "49"]
    assert len(set(row["recent_objects"])) == 40
    with pytest.raises(ConflictDetected):
        DiscoveryChange("configure", expected_version=1, sections=("groups",), items_per_section=6).apply_to(row)
    with pytest.raises(ValidationFailed):
        DiscoveryChange("configure", expected_version=2, sections=("groups",), items_per_section=4).apply_to(row)
    change = DiscoveryChange("configure", expected_version=2, sections=("groups", "favorites"), items_per_section=9)
    change.require_shape()
    change.apply_to(row)
    assert row["items_per_section"] == 9 and row["sections"] == ["groups", "favorites"]


def test_type_group_mutations_validate_name_membership_and_create_vs_update() -> None:
    change = TypeGroupChange("p", "Sales", "", ("Order",), 0)
    change.require_valid({"Order"}, is_update=False)
    with pytest.raises(ValidationFailed):
        change.require_valid({"Order"}, is_update=True)
    with pytest.raises(NotFound):
        change.require_valid(set(), is_update=False)
    with pytest.raises(ValidationFailed):
        TypeGroupChange("p", "a\nb", "", (), 0).require_valid(set(), is_update=False)
    with pytest.raises(ValidationFailed):
        DiscoveryChange("favoriteGroup", object_type="Order", is_favorite=True).require_shape()

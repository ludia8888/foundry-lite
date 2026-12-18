"""Value types and validation for discovery. Keep group membership and personal settings independent."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal, TypedDict

from foundry_lite.application.ports.ontology_discovery_repository import DiscoveryRow, TypeGroupRow
from foundry_lite.domain.errors import ConflictDetected, NotFound, ValidationFailed

DEFAULT_SECTIONS = ("recent", "favorites", "groups")
DiscoveryAction = Literal["view", "favoriteObject", "favoriteGroup", "configure"]


class DiscoveryGroup(TypedDict):
    id: str
    projectId: str
    displayName: str
    description: str
    objectTypes: list[str]
    version: int
    canEdit: bool
    updatedAt: str


class DiscoveryProject(TypedDict):
    projectId: str
    displayName: str
    canEdit: bool


class DiscoveryHome(TypedDict):
    ontologyVersionId: str
    version: int
    favoriteObjects: list[str]
    favoriteGroups: list[str]
    recentObjects: list[str]
    sections: list[str]
    itemsPerSection: int
    projects: list[DiscoveryProject]
    groups: list[DiscoveryGroup]


class DiscoveryReceipt(TypedDict):
    id: str
    version: int
    updatedAt: str


@dataclass(frozen=True)
class TypeGroupChange:
    project_id: str
    display_name: str
    description: str
    object_types: tuple[str, ...]
    expected_version: int

    def _require_group_metadata(self) -> None:
        label = self.display_name.strip()
        if not label or len(label) > 120 or not label.isprintable() or not self.project_id.strip():
            raise ValidationFailed("a project and a display name up to 120 characters are required")
        if len(self.description) > 2000 or "\x00" in self.description:
            raise ValidationFailed("group description exceeds the allowed format")

    def require_valid(self, visible: set[str], *, is_update: bool) -> None:
        self._require_group_metadata()
        if len(self.object_types) > 200 or len(set(self.object_types)) != len(self.object_types):
            raise ValidationFailed("a group can have up to 200 distinct object types")
        if not set(self.object_types).issubset(visible):
            raise NotFound("object type not found in the active ontology")
        if (
            isinstance(self.expected_version, bool)
            or self.expected_version < 0
            or (self.expected_version > 0) != is_update
        ):
            raise ValidationFailed("a create requires version zero and an update requires the current version")


@dataclass(frozen=True)
class DiscoveryChange:
    operation: DiscoveryAction
    object_type: str | None = None
    group_id: str | None = None
    is_favorite: bool | None = None
    sections: tuple[str, ...] | None = None
    items_per_section: int | None = None
    expected_version: int | None = None

    def require_shape(self) -> None:
        fields = {
            "object": self.object_type,
            "group": self.group_id,
            "favorite": self.is_favorite,
            "sections": self.sections,
            "items": self.items_per_section,
            "version": self.expected_version,
        }
        expected = {
            "view": {"object"},
            "favoriteObject": {"object", "favorite"},
            "favoriteGroup": {"group", "favorite"},
            "configure": {"sections", "items", "version"},
        }
        if {k for k, v in fields.items() if v is not None} != expected.get(self.operation):
            raise ValidationFailed("unexpected discovery operation fields")
        if self.is_favorite is not None and not isinstance(self.is_favorite, bool):
            raise ValidationFailed("favorite must be a boolean")

    def apply_to(self, row: DiscoveryRow) -> None:
        if self.operation == "view" and self.object_type:
            row["recent_objects"] = _first(self.object_type, row["recent_objects"])[:40]
        elif self.operation == "favoriteObject" and self.object_type:
            row["favorite_objects"] = _favorite(
                self.object_type, row["favorite_objects"], is_favorite=bool(self.is_favorite)
            )
        elif self.operation == "favoriteGroup" and self.group_id:
            row["favorite_groups"] = _favorite(
                self.group_id, row["favorite_groups"], is_favorite=bool(self.is_favorite)
            )
        elif self.operation == "configure":
            self._configure(row)
        else:
            raise ValidationFailed("choose an object type or a group")

    def _configure(self, row: DiscoveryRow) -> None:
        if self.expected_version != row["version"] or isinstance(self.expected_version, bool):
            raise ConflictDetected("your Discover settings changed, refresh and try again")
        if self.items_per_section not in (3, 6, 9, 12):
            raise ValidationFailed("choose 3, 6, 9 or 12 items per section")
        if not self.sections or len(self.sections) > 12 or len(set(self.sections)) != len(self.sections):
            raise ValidationFailed("choose between one and twelve distinct sections")
        row["sections"] = list(self.sections)
        row["items_per_section"] = self.items_per_section


def _first(name: str, values: list[str]) -> list[str]:
    return [name] + [v for v in values if v != name]


def _favorite(name: str, values: list[str], *, is_favorite: bool) -> list[str]:
    if not is_favorite:
        return [v for v in values if v != name]
    result = _first(name, values)
    if len(result) > 200:
        raise ValidationFailed("at most 200 favorites of this kind can be saved")
    return result


def project_group(row: TypeGroupRow, visible: set[str], *, can_edit: bool) -> DiscoveryGroup:
    return DiscoveryGroup(
        id=row["id"],
        projectId=row["project_id"],
        displayName=row["display_name"],
        description=row["description"],
        objectTypes=[name for name in row["object_types"] if name in visible],
        version=row["version"],
        canEdit=can_edit,
        updatedAt=row["updated_at"],
    )


def _accessible_values(ordered: list[str], granted: set[str]) -> list[str]:
    return [value for value in ordered if value in granted]


def _accessible_sections(ordered: list[str], group_ids: set[str]) -> list[str]:
    available = set(DEFAULT_SECTIONS).union("group:" + gid for gid in group_ids)
    return _accessible_values(ordered, available) or list(DEFAULT_SECTIONS)


def make_home(
    version: str, row: DiscoveryRow, visible: set[str], groups: list[DiscoveryGroup], projects: list[DiscoveryProject]
) -> DiscoveryHome:
    group_ids = {g["id"] for g in groups}
    sections = _accessible_sections(row["sections"], group_ids)
    return DiscoveryHome(
        ontologyVersionId=version,
        version=row["version"],
        favoriteObjects=_accessible_values(row["favorite_objects"], visible),
        favoriteGroups=_accessible_values(row["favorite_groups"], group_ids),
        recentObjects=_accessible_values(row["recent_objects"], visible),
        sections=sections,
        itemsPerSection=row["items_per_section"],
        groups=groups,
        projects=projects,
    )

"""Personal shortcuts keep typed identifiers only. Never accept paths or display text."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal, TypedDict

from foundry_lite.application.ports.workspace_navigation_repository import Bookmark, NavigationRow
from foundry_lite.domain.errors import ConflictDetected, ValidationFailed

APP_IDS = frozenset(
    {
        "projects",
        "data-connection",
        "datasets",
        "pipelines",
        "document-intelligence",
        "lineage",
        "sql-studio",
        "code",
        "ontology",
        "objects",
        "actions",
        "workshop",
        "aip",
        "approvals",
        "developer",
        "marketplace",
        "analytics",
        "operations",
        "security",
    }
)
ShortcutOperation = Literal["apps", "favorite", "unfavorite"]


class WorkspaceShortcuts(TypedDict):
    version: int
    appIds: list[str] | None
    objects: list[Bookmark]


class ShortcutReceipt(TypedDict):
    version: int
    updatedAt: str


def _identity(value: str | None, maximum: int) -> str:
    if not isinstance(value, str) or not value or value != value.strip() or len(value) > maximum:
        raise ValidationFailed("invalid bookmark identifier")
    if not value.isprintable():
        raise ValidationFailed("invalid bookmark identifier")
    return value


@dataclass(frozen=True)
class ShortcutChange:
    operation: ShortcutOperation
    expected_version: int
    app_ids: tuple[str, ...] | None = None
    object_type: str | None = None
    object_id: str | None = None

    def validate(self) -> None:
        if type(self.expected_version) is not int or not 0 <= self.expected_version < 2_147_483_647:
            raise ValidationFailed("invalid shortcut version")
        if self.operation == "apps":
            self._validate_apps()
            return
        if self.operation not in ("favorite", "unfavorite") or self.app_ids is not None:
            raise ValidationFailed("invalid shortcut operation")
        self.bookmark()

    def _validate_apps(self) -> None:
        if self.object_type is not None or self.object_id is not None or self.app_ids is None:
            raise ValidationFailed("supply only the ordered application identifiers")
        if len(self.app_ids) != len(set(self.app_ids)) or not set(self.app_ids) <= APP_IDS:
            raise ValidationFailed("use each available application once")

    def bookmark(self) -> Bookmark:
        return Bookmark(objectType=_identity(self.object_type, 160), objectId=_identity(self.object_id, 512))

    def apply(self, row: NavigationRow) -> None:
        if self.expected_version != row["version"]:
            raise ConflictDetected("shortcuts changed in another session")
        if self.app_ids is not None:
            row["app_ids"] = list(self.app_ids)
        else:
            ref = self.bookmark()
            refs = [other for other in row["object_refs"] if other != ref]
            if self.operation == "favorite":
                if len(refs) >= 100:
                    raise ValidationFailed("keep up to 100 object shortcuts")
                refs.insert(0, ref)
            row["object_refs"] = refs
        row["version"] += 1

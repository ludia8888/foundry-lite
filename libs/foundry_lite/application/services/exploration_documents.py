"""Commands and responses for versioned Object Explorer views and static lists."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal, TypedDict

from foundry_lite.application.ports.exploration_repository import (
    ExplorationDocument,
    ExplorationKind,
    ExplorationLayout,
    ExplorationRevision,
    ExplorationRow,
)
from foundry_lite.application.ports.resource_catalog_repository import ResourceRow
from foundry_lite.domain.errors import ValidationFailed

EXPLORATION_TYPE = "object_exploration"
MAX_MEMBERS = 5000


class ExplorationSummary(TypedDict):
    id: str
    kind: ExplorationKind
    name: str
    objectType: str
    isCreatedByMe: bool
    isFavorite: bool
    projectId: str | None
    folderId: str | None
    rid: str | None
    head: int
    updatedAt: str
    canEdit: bool


class ExplorationList(TypedDict):
    items: list[ExplorationSummary]
    hasMore: bool
    canCreate: bool


class ExplorationHistoryEntry(TypedDict):
    version: int
    authorUserId: str
    restoredFrom: int | None
    createdAt: str


class OpenExploration(TypedDict):
    exploration: ExplorationSummary
    version: int
    document: ExplorationDocument
    history: list[ExplorationHistoryEntry]
    hasMoreHistory: bool


class ExplorationReceipt(TypedDict):
    explorationId: str
    version: int
    updatedAt: str


@dataclass(frozen=True)
class AccessibleExploration:
    row: ExplorationRow
    resource: ResourceRow | None
    editable: bool

    def summary(self, actor_user_id: str, favorites: set[str]) -> ExplorationSummary:
        row = self.row
        resource = self.resource
        return ExplorationSummary(
            id=row["id"],
            kind=row["kind"],
            name=resource["display_name"] if resource else row["display_name"],
            objectType=row["object_type"],
            isCreatedByMe=row["owner_user_id"] == actor_user_id,
            isFavorite=row["id"] in favorites,
            projectId=resource["project_id"] if resource else None,
            folderId=resource["folder_id"] if resource else None,
            rid=row["resource_rid"],
            head=row["head"],
            updatedAt=row["updated_at"],
            canEdit=self.editable,
        )


@dataclass(frozen=True)
class ExplorationTarget:
    name: str
    kind: ExplorationKind
    object_type: str
    project_id: str | None = None
    folder_id: str | None = None

    def request(self) -> dict[str, object]:
        name = self.name.strip()
        if not 1 <= len(name) <= 200 or any(ord(c) < 32 for c in name):
            raise ValidationFailed("choose a title of up to 200 characters")
        if self.kind not in {"exploration", "list"} or not self.object_type.strip():
            raise ValidationFailed("choose an exploration or a list and its object type")
        if self.project_id is None and self.folder_id is not None:
            raise ValidationFailed("a private exploration cannot specify a project folder")
        return {
            "name": name,
            "kind": self.kind,
            "objectType": self.object_type,
            "projectId": self.project_id,
            "folderId": self.folder_id,
        }


@dataclass(frozen=True)
class ExplorationInput:
    description: str = ""
    layout: ExplorationLayout | None = None
    mode: Literal["selected", "matching"] | None = None
    object_ids: list[str] | None = None
    filter_ast: dict[str, object] | None = None

    def request(self) -> dict[str, object]:
        if self.filter_ast is not None:
            _require_bounded_filter(self.filter_ast)
        if len(self.description) > 2000 or "\x00" in self.description:
            raise ValidationFailed("description must contain at most 2000 characters")
        return {
            "description": self.description,
            "layout": self.layout,
            "mode": self.mode,
            "objectIds": self.object_ids,
            "filter": self.filter_ast,
        }

    def validate_source(self, kind: ExplorationKind) -> None:
        if kind == "exploration":
            selection = (self.mode, self.object_ids, self.filter_ast)
            if self.layout is None or selection != (None, None, None):
                raise ValidationFailed("explorations require a layout and no fixed selection")
            return
        if self.layout is not None or self.mode not in {"selected", "matching"}:
            raise ValidationFailed("choose selected rows or all matching rows")
        if self.mode == "matching":
            if self.object_ids is not None:
                raise ValidationFailed("matching lists cannot also select identifiers")
            return
        if self.filter_ast is not None:
            raise ValidationFailed("selected rows cannot also specify a filter")
        _require_selection(self.object_ids)


def _require_bounded_filter(root: dict[str, object]) -> None:
    # Check complexity before canonical JSON, recursive validation, or query construction.
    pending = [(root, 1)]
    nodes = 1
    while pending:
        node, depth = pending.pop()
        if depth > 32:
            raise ValidationFailed("narrow the filter to 32 levels")
        children = node.get("and", node.get("or"))
        if isinstance(children, list):
            nodes += len(children)
            if nodes > 512:
                raise ValidationFailed("narrow the filter to 512 conditions and groups")
            pending.extend((child, depth + 1) for child in children if isinstance(child, dict))
        _require_filter_values(node.get("value"))


def _require_filter_values(value: object) -> None:
    values = value if isinstance(value, list) else [value]
    if any(isinstance(v, dict | list) or (isinstance(v, str) and "\x00" in v) for v in values):
        raise ValidationFailed("invalid object filter value")


def _require_selection(ids: list[str] | None) -> None:
    if not ids or len(ids) > MAX_MEMBERS or len(set(ids)) != len(ids):
        raise ValidationFailed("select between 1 and 5000 distinct objects")
    if any(not item.strip() or len(item) > 1024 or "\x00" in item for item in ids):
        raise ValidationFailed("invalid object selection")


@dataclass(frozen=True)
class ExplorationChange:
    exploration_id: str
    expected_version: int
    document: ExplorationInput | None
    restore: int | None = None

    def request(self) -> dict[str, object]:
        if (self.document is None) == (self.restore is None):
            raise ValidationFailed("choose either a document or one version to restore")
        if self.expected_version < 1 or isinstance(self.expected_version, bool):
            raise ValidationFailed("a positive current version is required")
        return {
            "explorationId": self.exploration_id,
            "expectedVersion": self.expected_version,
            "restoreVersion": self.restore,
            "document": self.document.request() if self.document else None,
        }


def history_entry(row: ExplorationRevision) -> ExplorationHistoryEntry:
    return ExplorationHistoryEntry(
        version=row["version"],
        authorUserId=row["author_user_id"],
        restoredFrom=row["restored_from"],
        createdAt=row["created_at"],
    )

"""Verify tree invariants and plan every affected row before the first status write."""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Mapping
from dataclasses import dataclass

from foundry_lite.application.ports import TransactionContext
from foundry_lite.application.ports.resource_catalog_repository import ProjectFolderRow, ResourceCatalogRepository
from foundry_lite.domain.errors import ConflictDetected, ValidationFailed

TRASH_ROOT = "trashedWithFolderId"


def public_metadata(values: Mapping[str, object]) -> dict[str, object]:
    if TRASH_ROOT in values:
        raise ValidationFailed("folder trash membership is managed by the catalog")
    return dict(values)


def require_active(status: str) -> None:
    if status != "active":
        raise ConflictDetected("restore the entry before modifying it")


def require_standalone(metadata: Mapping[str, object]) -> None:
    if metadata.get(TRASH_ROOT):
        raise ConflictDetected("restore the containing folder first", details={"folder_id": metadata[TRASH_ROOT]})


@dataclass(frozen=True)
class SubtreePlan:
    folders: Mapping[str, Mapping[str, object]]
    resources: Mapping[str, Mapping[str, object]]


@dataclass(frozen=True)
class ProjectTree:
    repository: ResourceCatalogRepository
    conn: TransactionContext
    tenant_id: str
    project_id: str

    def folders(self) -> list[ProjectFolderRow]:
        return self.repository.list_folders(
            transaction=self.conn, tenant_id=self.tenant_id, project_id=self.project_id, include_trashed=True
        )

    def require_destination(self, folder: ProjectFolderRow, parent_id: str | None) -> None:
        require_active(folder["status"])
        if parent_id is None:
            return
        folders = {row["id"]: row for row in self.folders()}
        seen = {folder["id"]}
        while parent_id is not None:
            if parent_id in seen:
                raise ValidationFailed("a folder cannot be its own ancestor")
            seen.add(parent_id)
            if parent_id not in folders or folders[parent_id]["status"] != "active":
                raise ValidationFailed("target folder is outside the active project tree")
            parent_id = folders[parent_id]["parent_folder_id"]

    def subtree_plan(self, root: ProjectFolderRow, status: str, now: str) -> SubtreePlan:
        require_standalone(root["metadata"])
        root_id = root["id"]
        children = self._children_for_change(root_id, status)
        folders: dict[str, Mapping[str, object]] = {}
        touched = {root_id}
        queue = [root_id]
        while queue:
            for child in children[queue.pop()]:
                folder_id = child["id"]
                if folder_id in touched:
                    raise ValidationFailed("cycle in the project folder tree")
                folders[folder_id] = _status_values(status, root_id, child["metadata"], now)
                touched.add(folder_id)
                queue.append(folder_id)
        return SubtreePlan(folders, self._item_changes(touched, root_id, status, now))

    def _children_for_change(self, root_id: str, status: str) -> defaultdict[str, list[ProjectFolderRow]]:
        children: defaultdict[str, list[ProjectFolderRow]] = defaultdict(list)
        for row in self.folders():
            parent = row["parent_folder_id"]
            if parent and _belongs(row["status"], row["metadata"], root_id, status):
                children[parent].append(row)
        return children

    def _item_changes(
        self, folder_ids: set[str], root_id: str, status: str, now: str
    ) -> Mapping[str, Mapping[str, object]]:
        rows = self.repository.list_resources(
            transaction=self.conn,
            tenant_id=self.tenant_id,
            project_ids=[self.project_id],
            folder_id=None,
            include_trashed=True,
        )
        return {
            row["id"]: _status_values(status, root_id, row["metadata"], now)
            for row in rows
            if row["folder_id"] in folder_ids and _belongs(row["status"], row["metadata"], root_id, status)
        }


def _belongs(current: str, metadata: Mapping[str, object], root_id: str, status: str) -> bool:
    if status == "trashed":
        return current == "active"
    return current == "trashed" and metadata.get(TRASH_ROOT) == root_id


def _status_values(status: str, root_id: str, metadata: Mapping[str, object], now: str) -> dict[str, object]:
    data = dict(metadata)
    if status == "trashed":
        data[TRASH_ROOT] = root_id
    else:
        data.pop(TRASH_ROOT, None)
    return {"status": status, "updated_at": now, "metadata": data}

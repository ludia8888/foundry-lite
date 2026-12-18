"""Build editor and viewer responses without exposing private version history to viewers."""

from __future__ import annotations

from dataclasses import dataclass

from foundry_lite.application.ports import TransactionContext
from foundry_lite.application.ports.resource_catalog_repository import ResourceRow
from foundry_lite.application.ports.workshop_repository import (
    WorkshopModule,
    WorkshopRepository,
    WorkshopSummary,
    WorkshopVersion,
)
from foundry_lite.application.services.workshop_definitions import SCHEMA, Payload, require_number
from foundry_lite.domain.errors import ConflictDetected, NotFound, PermissionDenied

PAGE_SIZE = 50


def _legacy_number(value: object) -> int:
    if not isinstance(value, int) or value < 1:
        return 1
    require_number(value)
    return value


def _legacy(row: ResourceRow) -> WorkshopVersion:
    metadata = row["metadata"]
    definition = metadata.get("definition")
    if not isinstance(definition, dict) or not isinstance(definition.get("name"), str):
        raise ConflictDetected("existing Workshop application has no readable definition")
    version = _legacy_number(definition.get("version"))
    saved_at = definition.get("savedAt")
    timestamp = saved_at if isinstance(saved_at, str) and saved_at else row["updated_at"]
    return WorkshopVersion(
        tenant_id=row["tenant_id"],
        resource_id=row["id"],
        version=version,
        schema_version=_legacy_number(metadata.get("schemaVersion")),
        definition={**definition, "version": version, "savedAt": timestamp},
        editor_user_id=None,
        restored_from=None,
        description="",
        created_at=timestamp,
    )


def summary(row: WorkshopSummary) -> Payload:
    return {
        "version": row["version"],
        "editor": row["editor_user_id"],
        "createdAt": row["created_at"],
        "description": row["description"],
        "restoredFrom": row["restored_from"],
    }


def empty_workspace(ref: str) -> Payload:
    return {
        "sourceRef": ref,
        "operatingApplicationId": None,
        "rid": None,
        "projectId": None,
        "canEdit": True,
        "revision": 0,
        "headVersion": 0,
        "publishedVersion": None,
        "selectedVersion": None,
        "definition": None,
        "versions": [],
        "nextBefore": None,
        "autoPublish": False,
        "promptDescription": False,
    }


@dataclass(frozen=True)
class Module:
    resource: ResourceRow
    state: WorkshopModule
    previous: int | None
    legacy: WorkshopVersion | None

    def version(self, repo: WorkshopRepository, conn: TransactionContext, number: int) -> WorkshopVersion:
        if self.legacy and self.legacy["version"] == number:
            return self.legacy
        stored = repo.get_version(
            transaction=conn, tenant_id=self.state["tenant_id"], resource_id=self.state["resource_id"], version=number
        )
        if stored is None or number > self.state["head_version"]:
            raise NotFound("Workshop version not found")
        return stored

    def history(
        self, repo: WorkshopRepository, conn: TransactionContext, before: int | None
    ) -> tuple[list[Payload], int | None]:
        if self.legacy:
            if before is None or self.legacy["version"] < before:
                return [summary(self.legacy)], None
            return [], None
        end = min(before or self.state["head_version"] + 1, self.state["head_version"] + 1)
        rows = repo.list_versions(
            transaction=conn,
            tenant_id=self.state["tenant_id"],
            resource_id=self.state["resource_id"],
            before=end,
            limit=PAGE_SIZE + 1,
        )
        cursor = rows[PAGE_SIZE - 1]["version"] if len(rows) > PAGE_SIZE else None
        return [summary(v) for v in rows[:PAGE_SIZE]], cursor


def read_module(
    repo: WorkshopRepository, conn: TransactionContext, row: ResourceRow, *, allow_new: bool = False
) -> Module:
    stored = repo.get_module(transaction=conn, tenant_id=row["tenant_id"], resource_id=row["id"])
    if stored:
        return Module(row, stored, stored["revision"], None)
    versioned = bool(row["metadata"].get("workshopVersioned"))
    if versioned and (not allow_new or "definition" in row["metadata"]):
        raise ConflictDetected("Workshop version history is unavailable")
    legacy = None if versioned else _legacy(row)
    published = legacy["version"] if legacy else None
    state = WorkshopModule(
        tenant_id=row["tenant_id"],
        resource_id=row["id"],
        revision=published or 0,
        head_version=published or 0,
        published_version=published,
        auto_publish_enabled=False,
        should_prompt_description=False,
        updated_at=row["updated_at"],
    )
    return Module(row, state, None, legacy)


@dataclass(frozen=True)
class View:
    version: int | None = None
    before: int | None = None
    use_published: bool = False

    def validate(self) -> None:
        if self.version is not None:
            require_number(self.version)
        if self.before is not None:
            require_number(self.before)

    def selection(self, state: WorkshopModule, can_edit: bool) -> int:
        if not can_edit and (self.version is not None or self.before is not None):
            raise PermissionDenied("Workshop history requires editor access")
        if self.use_published or not can_edit:
            published = state["published_version"]
            if published is None:
                raise NotFound("this Workshop application has not been published")
            return published
        return self.version or state["head_version"]


def workspace(
    repo: WorkshopRepository,
    conn: TransactionContext,
    module: Module,
    can_edit: bool,
    view: View,
) -> Payload:
    state, row = module.state, module.resource
    selected = view.selection(state, can_edit)
    item = module.version(repo, conn, selected)
    result: Payload = {
        **empty_workspace(row["source_ref"]),
        "rid": row["rid"],
        "projectId": row["project_id"],
        "canEdit": can_edit,
        "operatingApplicationId": row["source_ref"]
        if row["metadata"].get("businessSystemDefinitionFingerprint")
        else None,
        "selectedVersion": selected,
        "definition": item["definition"],
        "publishedVersion": state["published_version"],
        "headVersion": selected,
    }
    if can_edit:
        versions, cursor = module.history(repo, conn, view.before)
        result.update(
            {
                "revision": state["revision"],
                "headVersion": state["head_version"],
                "versions": versions,
                "autoPublish": state["auto_publish_enabled"],
                "promptDescription": state["should_prompt_description"],
                "nextBefore": cursor,
            }
        )
    return result


def append_version(
    state: WorkshopModule,
    actor: str,
    now: str,
    definition: Payload,
    note: str,
    source: WorkshopVersion | None,
) -> WorkshopVersion:
    version = state["head_version"] + 1
    require_number(version)
    return WorkshopVersion(
        tenant_id=state["tenant_id"],
        resource_id=state["resource_id"],
        version=version,
        schema_version=source["schema_version"] if source else SCHEMA,
        definition={**definition, "version": version, "savedAt": now},
        editor_user_id=actor,
        created_at=now,
        description=note.strip(),
        restored_from=source["version"] if source else None,
    )

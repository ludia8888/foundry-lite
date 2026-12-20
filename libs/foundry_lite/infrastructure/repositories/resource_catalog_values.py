"""Translate catalog records into database column values."""

from __future__ import annotations

from foundry_lite.application.ports.resource_catalog_repository import (
    ProjectFolderRecord,
    ProjectGrantRecord,
    ProjectRecord,
    ResourceRecord,
)


def project_values(record: ProjectRecord) -> dict[str, object]:
    return {
        "id": record.project_id,
        "tenant_id": record.tenant_id,
        "rid": record.rid,
        "display_name": record.display_name,
        "description": record.description,
        "status": record.status,
        "created_by_user_id": record.created_by_user_id,
        "metadata": dict(record.metadata),
        "created_at": record.created_at,
        "updated_at": record.updated_at,
    }


def grant_values(record: ProjectGrantRecord) -> dict[str, object]:
    return {
        "id": record.grant_id,
        "tenant_id": record.tenant_id,
        "project_id": record.project_id,
        "principal_type": record.principal_type,
        "principal_id": record.principal_id,
        "role": record.role,
        "created_at": record.created_at,
        "updated_at": record.updated_at,
    }


def folder_values(record: ProjectFolderRecord) -> dict[str, object]:
    return {
        "id": record.folder_id,
        "tenant_id": record.tenant_id,
        "rid": record.rid,
        "project_id": record.project_id,
        "parent_folder_id": record.parent_folder_id,
        "display_name": record.display_name,
        "status": record.status,
        "created_by_user_id": record.created_by_user_id,
        "metadata": dict(record.metadata),
        "created_at": record.created_at,
        "updated_at": record.updated_at,
    }


def resource_values(record: ResourceRecord) -> dict[str, object]:
    return {
        "id": record.resource_id,
        "tenant_id": record.tenant_id,
        "rid": record.rid,
        "resource_type": record.resource_type,
        "display_name": record.display_name,
        "project_id": record.project_id,
        "folder_id": record.folder_id,
        "source_surface": record.source_surface,
        "source_ref": record.source_ref,
        "operations_path": record.operations_path,
        "status": record.status,
        "metadata": dict(record.metadata),
        "created_at": record.created_at,
        "updated_at": record.updated_at,
    }

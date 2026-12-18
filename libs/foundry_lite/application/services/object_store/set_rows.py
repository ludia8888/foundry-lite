"""Small durable-row lookups for ObjectSet response projection."""

from __future__ import annotations

from foundry_lite.application.ports import (
    ObjectSetObjectTypeRow,
    ObjectSetRepository,
    ObjectSetRow,
    ObjectSetSummaries,
    ObjectSetSummary,
    TransactionContext,
)
from foundry_lite.application.services.object_store.set_semantics import object_set_access_scope, object_set_lifecycle
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import NotFound


def object_type_by_id(
    object_set_repository: ObjectSetRepository,
    conn: TransactionContext,
    ctx: RequestContext,
    object_type_id: str,
) -> ObjectSetObjectTypeRow:
    row = object_set_repository.object_type_by_id(
        transaction=conn,
        tenant_id=ctx.tenant_id,
        object_type_id=object_type_id,
    )
    if row is None:
        raise NotFound("object type not found", details={"object_type_id": object_type_id})
    return row


def object_set_summary(row: ObjectSetRow, name: str) -> ObjectSetSummary:
    return ObjectSetSummary(
        id=row["id"],
        name=row["name"],
        objectType=name,
        setType=row["set_type"],
        accessScope=object_set_access_scope(row["visibility"]),
        lifecycle=object_set_lifecycle(row),
        createdAt=row["created_at"],
    )


def object_set_summaries(
    repo: ObjectSetRepository, conn: TransactionContext, ctx: RequestContext, rows: list[ObjectSetRow]
) -> ObjectSetSummaries:
    """Summarize authorized rows without fetching members or executing stored filters."""
    names: dict[str, str] = {}
    items = []
    for row in rows:
        type_id = row["object_type_id"]
        if type_id not in names:
            names[type_id] = object_type_by_id(repo, conn, ctx, type_id)["api_name"]
        items.append(object_set_summary(row, names[type_id]))
    return ObjectSetSummaries(items=items)

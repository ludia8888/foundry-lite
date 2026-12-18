"""Application service helpers for records workflows."""

from __future__ import annotations

from collections.abc import Sequence

from foundry_lite.application.ports import ObjectRecordRow, TransactionContext
from foundry_lite.application.services.base import CoreService
from foundry_lite.domain.context import RequestContext


class ObjectRecordsService(CoreService):
    required_dependencies = ("object_read_repository",)
    required_collaborators = ()

    def _object_records(
        self,
        conn: TransactionContext,
        ctx: RequestContext,
        object_type_api_name: str,
        object_ids: Sequence[str],
    ) -> list[ObjectRecordRow]:
        """Fetch active rows in bounded groups, including tombstones like the single read."""
        rows: list[ObjectRecordRow] = []
        for start in range(0, len(object_ids), 500):
            rows.extend(
                self.object_read_repository.object_records(
                    transaction=conn,
                    tenant_id=ctx.tenant_id,
                    object_type_api_name=object_type_api_name,
                    object_ids=object_ids[start : start + 500],
                )
            )
        return rows

    def _object_record(
        self,
        conn: TransactionContext,
        ctx: RequestContext,
        object_type_api_name: str,
        object_id: str,
        object_type_id: str | None = None,
    ) -> ObjectRecordRow | None:
        return self.object_read_repository.object_record(
            transaction=conn,
            tenant_id=ctx.tenant_id,
            object_type_api_name=object_type_api_name,
            object_id=object_id,
            object_type_id=object_type_id,
        )

"""Tenant-bound media joins for the document picker and private thread activity."""

from __future__ import annotations

from typing import Any, cast

from sqlalchemy import func, select

from foundry_lite.application.ports.aip_studio_repository import ThreadPage, ThreadPdf, ThreadRow, ThreadSet
from foundry_lite.infrastructure import schema as db


class ThreadQueries:
    """Read current catalogue heads or explicitly pinned versions, never uncommitted uploads."""

    def thread_sets(self, *, transaction: Any, tenant_id: str, classifications: tuple[str, ...]) -> list[ThreadSet]:
        s = db.media_sets.c
        query = (
            select(s.id, s.namespace, s.name, s.classification)
            .where(
                s.tenant_id == tenant_id,
                s.schema_type == "document",
                s.primary_format == "pdf",
                s.classification.in_(classifications),
                s.is_virtual.is_(False),
            )
            .order_by(s.updated_at.desc(), s.id)
            .limit(200)
        )
        return [cast(ThreadSet, dict(row)) for row in transaction.execute(query).mappings()]

    def thread_pdfs(
        self,
        *,
        transaction: Any,
        tenant_id: str,
        classifications: tuple[str, ...],
        spec_hash: str,
        version_ids: tuple[str, ...],
    ) -> list[ThreadPdf]:
        """Only the complete, pinned native text processor is eligible for this projection."""
        s, m, v, d = db.media_sets.c, db.media_items.c, db.media_item_versions.c, db.media_derivatives.c
        sizes = _page_stats(tenant_id)
        query = (
            select(
                v.id.label("version_id"),
                v.version_number.label("version"),
                v.content_hash,
                s.id.label("set_id"),
                s.namespace,
                s.name.label("set_name"),
                m.logical_path.label("path"),
                v.committed_at,
                v.byte_size,
                s.classification,
                v.security_envelope.label("version_envelope"),
                d.security_envelope.label("derivative_envelope"),
                d.id.label("derivative_id"),
                sizes.c.pages,
                sizes.c.characters,
            )
            .select_from(db.media_item_versions)
            .join(db.media_items, m.id == v.media_item_id)
            .join(db.media_sets, s.id == m.media_set_id)
            .join(db.media_derivatives, d.source_media_item_version_id == v.id)
            .join(sizes, (sizes.c.derivative_id == d.id) & (sizes.c.source_media_item_version_id == v.id))
            .where(
                s.tenant_id == tenant_id,
                m.tenant_id == tenant_id,
                v.tenant_id == tenant_id,
                d.tenant_id == tenant_id,
                m.is_deleted.is_(False),
                v.status == "COMMITTED",
                v.sniffed_mime_type == "application/pdf",
                s.classification.in_(classifications),
                d.status == "COMMITTED",
                d.derivative_kind == "pdf_text",
                d.processor_spec_hash == spec_hash,
                d.params_hash == spec_hash,
                d.processor_name == "pdf_text_v1",
                v.id.in_(version_ids) if version_ids else v.id == m.head_version_id,
            )
            .order_by(v.committed_at.desc(), v.id)
            .limit(200)
        )
        return [cast(ThreadPdf, dict(row)) for row in transaction.execute(query).mappings()]

    def thread_pages(
        self, *, transaction: Any, tenant_id: str, derivative_ids: tuple[str, ...], limit: int
    ) -> list[ThreadPage]:
        u = db.content_units.c
        query = (
            select(
                u.id.label("unit_id"),
                u.source_media_item_version_id.label("version_id"),
                u.derivative_id,
                u.page_number.label("page"),
                u.text,
                u.text_hash,
                u.security_envelope,
            )
            .where(u.tenant_id == tenant_id, u.derivative_id.in_(derivative_ids), u.unit_kind == "page")
            .order_by(u.derivative_id, u.ordinal)
            .limit(limit)
        )
        return [cast(ThreadPage, dict(row)) for row in transaction.execute(query).mappings()]

    def list_threads(
        self, *, transaction: Any, tenant_id: str, actor_user_id: str, limit: int = 100
    ) -> list[ThreadRow]:
        t = db.aip_studio_sessions
        e = db.aip_studio_events.c
        messages = (
            select(func.count(e.sequence))
            .where(
                e.tenant_id == tenant_id, e.session_id == t.c.id, e.event_type.in_(("userMessage", "assistantMessage"))
            )
            .correlate(t)
            .scalar_subquery()
            .label("message_count")
        )
        query = (
            select(t, messages)
            .where(
                t.c.tenant_id == tenant_id,
                t.c.actor_user_id == actor_user_id,
                t.c.origin == "threads",
                t.c.status != "deleted",
            )
            .order_by(t.c.updated_at.desc(), t.c.id)
            .limit(limit)
        )
        return [cast(ThreadRow, dict(row)) for row in transaction.execute(query).mappings()]


def _page_stats(tenant_id: str) -> Any:
    u = db.content_units.c
    return (
        select(
            u.derivative_id,
            u.source_media_item_version_id,
            func.count(u.id).label("pages"),
            func.sum(func.length(u.text)).label("characters"),
        )
        .where(u.tenant_id == tenant_id, u.unit_kind == "page")
        .group_by(u.derivative_id, u.source_media_item_version_id)
        .subquery()
    )

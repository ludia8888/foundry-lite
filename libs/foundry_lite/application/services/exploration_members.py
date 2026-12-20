"""Resolve filtered identifiers inside the save transaction. Never persist object records."""

from __future__ import annotations

import json
from dataclasses import dataclass

from foundry_lite.application.ports import ObjectReadRepository, TransactionContext
from foundry_lite.application.ports.exploration_repository import ExplorationDocument, ExplorationKind
from foundry_lite.application.services.exploration_documents import MAX_MEMBERS, ExplorationInput
from foundry_lite.application.services.exploration_validation import LayoutReader, ViewType
from foundry_lite.application.services.object_store.row_policies import row_policy_scope, scoped_filter_ast
from foundry_lite.application.services.object_store.serving_contract import record_scope_object_type_id
from foundry_lite.application.services.object_store.set_protocols import SetOntologyLookup
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ValidationFailed
from foundry_lite.security.policy import PolicyService


@dataclass(frozen=True)
class ExplorationMembers:
    reader: LayoutReader
    objects: ObjectReadRepository

    @classmethod
    def for_actor(
        cls,
        ontology: SetOntologyLookup,
        policy: PolicyService,
        objects: ObjectReadRepository,
        conn: TransactionContext,
        ctx: RequestContext,
    ) -> ExplorationMembers:
        return cls(LayoutReader(ontology, policy, conn, ctx), objects)

    def build(self, kind: ExplorationKind, object_type: str, source: ExplorationInput) -> ExplorationDocument:
        source.validate_source(kind)
        view = self.reader.view(object_type)
        if source.layout is not None:
            self.reader.check_saved_layout(view, source.layout)
            return ExplorationDocument(description=source.description, layout=source.layout, objectIds=None)
        view.validate_filter(source.filter_ast)
        ids = self._visible_identifiers(view, source.object_ids, source.filter_ast)
        if source.object_ids is not None and len(ids) != len(source.object_ids):
            raise ValidationFailed("the selection contains unavailable objects")
        if not ids:
            raise ValidationFailed("the selection is empty")
        if len(ids) > MAX_MEMBERS:
            raise ValidationFailed("narrow the selection to at most 5000 objects")
        return ExplorationDocument(description=source.description, layout=None, objectIds=ids)

    def for_reader(self, object_type: str, document: ExplorationDocument) -> ExplorationDocument:
        view = self.reader.view(object_type)
        layout = document["layout"]
        if layout is not None:
            self.reader.check_saved_layout(view, layout)
            return document
        ids = self._visible_identifiers(view, document["objectIds"] or [], None)
        return ExplorationDocument(description=document["description"], layout=None, objectIds=ids)

    def update_visible(
        self, object_type: str, current: ExplorationDocument, replacement: ExplorationDocument
    ) -> ExplorationDocument:
        """Replace only the part the editor can see. Receipts contain no member data."""
        visible = set(self.for_reader(object_type, current)["objectIds"] or [])
        retained = [key for key in current["objectIds"] or [] if key not in visible]
        selected: list[str] = replacement["objectIds"] or []
        updated = list(dict.fromkeys(selected + retained))
        if len(updated) > MAX_MEMBERS:
            raise ValidationFailed("choose fewer objects or save to a new list")
        return ExplorationDocument(description=replacement["description"], layout=None, objectIds=updated)

    def _visible_identifiers(self, view: ViewType, ids: list[str] | None, ast: dict[str, object] | None) -> list[str]:
        ctx = self.reader.ctx
        scope = row_policy_scope(view.row, ctx.roles, view.properties)
        if scope.hides_all_rows or ids == []:
            return []
        result = self.objects.query_active_object_ids(
            transaction=self.reader.conn,
            tenant_id=ctx.tenant_id,
            object_type_api_name=view.row["api_name"],
            selected_ids=ids,
            filter_ast=scoped_filter_ast(scope, ast),
            limit=MAX_MEMBERS + 1,
            object_type_id=record_scope_object_type_id(view.row),
            property_object_type_id=view.row["id"],
        )
        if ids is None:
            return result
        visible = set(result)
        return [member for member in ids if member in visible]


def require_size(value: object) -> None:
    try:
        size = len(json.dumps(value, allow_nan=False, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
    except (UnicodeError, ValueError, RecursionError) as exc:
        raise ValidationFailed("use a valid exploration document") from exc
    if size > 1_048_576:
        raise ValidationFailed("save at most 1 MiB of layout or identifiers")

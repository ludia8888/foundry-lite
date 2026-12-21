"""Read pre-run chains through the same Object Query and Link services available to the user."""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass, field

from foundry_lite.application.ports.citation_source import (
    CitationSourceVerificationFailed,
    CitationSourceVerificationRequest,
    CitationSourceVerifier,
)
from foundry_lite.application.ports.context_provider import (
    ContextRetrievalError,
    ContextRetrievalRequest,
    RetrievedContextItem,
)
from foundry_lite.application.services.aip import studio_help, studio_selections, thread_documents, thread_retrieval
from foundry_lite.application.services.aip.retrieval_orchestrator import RetrievalContentSearch, RetrievalOrchestrator
from foundry_lite.application.services.aip.studio_agent_definition import property_list, variables
from foundry_lite.application.services.aip.studio_validation import (
    Payload,
    Values,
    bind,
    bounded,
    json_record,
    number,
    parameters,
    records,
    text,
)
from foundry_lite.application.services.object_store.links import ObjectLinksService
from foundry_lite.application.services.object_store.query import ObjectQueryService
from foundry_lite.application.services.resource_catalog_payloads import stable_request_hash
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ConflictDetected, NotFound, PermissionDenied, ValidationFailed
from foundry_lite.security.policy import PolicyService


def _stamp(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def object_item(row: Values, partition: str) -> RetrievedContextItem:
    """Bind the exact allowed projection and version to one stable evidence identifier."""
    ref = f"object://{row['objectType']}/{row['objectId']}"
    version = str(row["objectVersion"])
    content = json.dumps(row, separators=(",", ":"), ensure_ascii=True, sort_keys=True)
    digest = "sha256:" + _stamp(content)
    return RetrievedContextItem(
        context_id="ctx-" + _stamp(f"{ref}|{version}|{digest}")[:24],
        kind="object",
        text=content,
        source_ref=ref,
        source_version=version,
        content_hash=digest,
        relevance_score=1.0,
        retrieval_method="studio_authoritative_object",
        security_partition=partition,
        token_estimate=max(1, (len(content) + 2) // 3),
    )


@dataclass
class SessionContext:
    """Per-session values with deduplicated evidence and separate intermediate object sets."""

    inputs: Payload
    values: Payload = field(default_factory=dict)
    sets: dict[str, list[Payload]] = field(default_factory=dict)
    evidence: dict[str, RetrievedContextItem] = field(default_factory=dict)

    def add(self, key: str, rows: list[Payload], partition: str) -> None:
        """Keep raw rows local to the calculation and pass only their context IDs as variables."""
        self.sets[key] = rows
        ids = []
        for row in rows:
            item = object_item(row, partition)
            self.evidence[item.context_id] = item
            ids.append(item.context_id)
        if len(self.evidence) > 20:
            raise ValidationFailed("Select at most 20 distinct context objects")
        self.values[key] = ids

    def state(self) -> Payload:
        return {"inputs": self.inputs, "variables": self.values}

    def payload(self) -> Payload:
        return {**self.state(), "sources": [display_source(item) for item in self.evidence.values()]}


@dataclass(frozen=True)
class ContextReader:
    """Reuse the current caller's object, link and document access controls."""

    query: ObjectQueryService
    links: ObjectLinksService
    policy: PolicyService
    content: RetrievalContentSearch
    verifier: CitationSourceVerifier
    pdfs: thread_documents.ThreadDocuments

    def build(
        self, ctx: RequestContext, definition: Values, inputs: Values, selections: Payload | None = None
    ) -> SessionContext:
        """Bind declared inputs and execute the ordered pre-run calculations once."""
        state = SessionContext(bind(parameters(definition), inputs))
        groups = studio_selections.bind_selections(definition, selections)
        for variable in variables(definition):
            if variable["kind"] == "selection":
                key = str(variable["name"])
                fields = property_list(variable)
                rows = [
                    self.read_context_object(ctx, str(variable["objectType"]), identifier, fields)
                    for identifier in groups[key]
                ]
                state.add(key, rows, f"{ctx.tenant_id}:internal")
            else:
                self._compute(ctx, state, variable)
        bounded(state.payload(), 48000)
        return state

    def _compute(self, ctx: RequestContext, state: SessionContext, spec: Values) -> None:
        key = str(spec["name"])
        kind = spec["kind"]
        limit = number(spec.get("limit", 5), "limit", 1, 20)
        previous = state.sets.get(str(spec.get("source")), [])
        argument = {**state.inputs, **state.values}.get(str(spec.get("input")))
        if kind == "count":
            state.values[key] = len(previous)
            return
        if kind == "sum":
            state.values[key] = _sum(previous, str(spec["property"]))
            return
        if kind == "links":
            rows = self._linked(ctx, spec, previous, limit)
        elif kind == "object":
            if argument is None:
                rows = []
            else:
                rows = [self.read_context_object(ctx, str(spec["objectType"]), str(argument), property_list(spec))]
        else:
            rows = self._set(ctx, spec, argument, limit)
        state.add(key, rows, f"{ctx.tenant_id}:internal")

    def _set(self, ctx: RequestContext, spec: Values, argument: object, limit: int) -> list[Payload]:
        object_type = str(spec["objectType"])
        predicate = None
        if spec.get("property"):
            field_name = str(spec["property"])
            if field_name in self._excluded(ctx, object_type):
                raise PermissionDenied("This property cannot be used for model context")
            if argument is None:
                return []
            if not isinstance(argument, (str, int, float, bool)):
                raise ValidationFailed("A filter requires a scalar input")
            predicate = {"op": "eq", "property": field_name, "value": argument}
        found = self.query.query_objects(object_type, ctx=ctx, filter_ast=predicate, limit=limit)
        return [
            self.read_context_object(ctx, object_type, row["objectId"], property_list(spec)) for row in found["items"]
        ]

    def _linked(self, ctx: RequestContext, spec: Values, previous: list[Payload], limit: int) -> list[Payload]:
        """Follow authorized links and count each distinct target once."""
        rows: dict[tuple[str, str], Payload] = {}
        for row in previous:
            related = self.links.get_links(str(row["objectType"]), str(row["objectId"]), str(spec["linkType"]), ctx=ctx)
            for edge in related:
                target = edge["to"]
                if target.get("targetMissing"):
                    continue
                key = target["objectType"], target["objectId"]
                if key not in rows:
                    rows[key] = self.read_context_object(ctx, *key, property_list(spec))
                if len(rows) == limit:
                    return list(rows.values())
        return list(rows.values())

    def read_context_object(
        self, ctx: RequestContext, object_type: str, object_id: str, selected: tuple[str, ...]
    ) -> Payload:
        """Read the current version and project only properties safe for model input."""
        text(object_id, "objectId", maximum=500)
        row = self.query.get_object(object_type, object_id, ctx=ctx)
        properties = row["properties"]
        excluded = self._excluded(ctx, object_type)
        if set(selected) & excluded:
            raise PermissionDenied("Selected properties are masked for model use")
        if set(selected) - properties.keys():
            raise ValidationFailed("This property is not in the current object type")
        included = {
            key: value for key, value in properties.items() if (not selected or key in selected) and key not in excluded
        }
        return {
            "objectType": row["objectType"],
            "objectId": row["objectId"],
            "objectVersion": row["objectVersion"],
            "properties": included,
        }

    def _excluded(self, ctx: RequestContext, object_type: str) -> set[str]:
        """Exclude classified fields even for users allowed to see them in the data browser."""
        return self.policy.masked_property_names(ctx, object_type) | self.policy.sensitive_property_names(
            ctx, object_type
        )

    def help_topics(self, ctx: RequestContext, ref: str, screen: str, message: str) -> tuple[RetrievedContextItem, ...]:
        """Help queries use local authored guides only. No search is made against private documents."""
        return studio_help.guides(f"{ctx.tenant_id}:internal", ref, screen, message)

    def documents(self, ctx: RequestContext, query: str, version: str) -> tuple[RetrievedContextItem, ...]:
        """Retrieve bounded document text using the authenticated tenant's internal partition."""
        request = ContextRetrievalRequest(
            tenant_id=ctx.tenant_id,
            actor_user_id=ctx.actor_user_id,
            query=query,
            agent_version_id=version,
            ontology_version_id="active-ontology",
            max_context_items=4,
            max_context_tokens=1600,
            security_partition=f"{ctx.tenant_id}:internal",
            allowed_classifications=("public", "internal"),
        )
        try:
            return RetrievalOrchestrator(self.query, self.content).retrieve_context(ctx=ctx, request=request)
        except ContextRetrievalError as exc:
            raise ValidationFailed("Document context unavailable") from exc

    def verify_session_sources(self, ctx: RequestContext, content: Values) -> None:
        """Block replay of any derived answer after source deletion, masking or version drift."""
        for pin in records(content, "sources", limit=32):
            if pin.get("kind") == "document":
                self._verify_document(ctx, pin)
                continue
            row = json_record(pin.get("object"), "source")
            props = json_record(row.get("properties"), "properties")
            try:
                refreshed = self.read_context_object(ctx, str(row["objectType"]), str(row["objectId"]), tuple(props))
            except (NotFound, ValidationFailed) as exc:
                raise ConflictDetected("Session source is no longer available") from exc
            if stable_request_hash(refreshed) != stable_request_hash(row):
                raise ConflictDetected("The context changed. Start a new session to refresh the evidence.")

    def _verify_document(self, ctx: RequestContext, pin: Values) -> None:
        """Recheck a previously used content unit against the authoritative version and hash."""
        if str(pin.get("method", "")).startswith("thread_pdf_"):
            # The journal checks the full PDF manifest before any history is returned.
            return
        if pin.get("method") == "workspace_guide":
            studio_help.verify(pin)
            return
        request = CitationSourceVerificationRequest(
            "content_unit", str(pin["ref"]), str(pin["version"]), str(pin["hash"])
        )
        try:
            result = self.verifier.verify_source(ctx, request)
        except CitationSourceVerificationFailed as exc:
            raise PermissionDenied("The source document is no longer accessible") from exc
        if result.content_hash != request.content_hash or result.source_version != request.source_version:
            raise ConflictDetected("Document version changed")


def display_source(item: RetrievedContextItem) -> Payload:
    """Separate model context from the limited evidence shown to the user."""
    data: Payload = {
        "kind": item.kind,
        "ref": item.source_ref,
        "version": item.source_version,
        "hash": item.content_hash,
        "contextId": item.context_id,
        "method": item.retrieval_method,
        "score": item.relevance_score,
    }
    if item.kind == "object":
        data["object"] = json.loads(item.text)
    elif item.kind == "document":
        data["excerpt"] = item.text[:1200]
        if item.retrieval_method.startswith("thread_pdf_"):
            data.update(thread_retrieval.projection(item))
        if item.retrieval_method == "workspace_guide":
            data["guide"] = studio_help.details(item.source_ref)
    return data


def _sum(rows: list[Payload], key: str) -> float | int:
    result: float | int = 0
    for row in rows:
        properties = json_record(row["properties"], "properties")
        if key not in properties:
            raise ValidationFailed("Include the numeric property in the previous step")
        value = properties[key]
        if value is None:
            continue
        if not isinstance(value, (float, int)) or isinstance(value, bool):
            raise ValidationFailed("Sum requires a numeric property")
        result += value
    return result

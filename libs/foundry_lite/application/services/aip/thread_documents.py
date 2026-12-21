"""Native PDF picker and reauthorization of the exact pages bound to one private conversation."""

from __future__ import annotations

import hashlib
from dataclasses import dataclass
from pathlib import PurePosixPath

from foundry_lite.application.ports import TransactionContext, TransactionManager
from foundry_lite.application.ports.aip_studio_repository import AipStudioRepository, ThreadPage, ThreadPdf
from foundry_lite.application.ports.context_provider import RetrievedContextItem
from foundry_lite.application.ports.embedding_model import EmbeddingModelAdapter
from foundry_lite.application.services.aip import thread_retrieval as retrieval
from foundry_lite.application.services.aip.studio_validation import Payload, Values, records
from foundry_lite.application.services.aip.thread_settings import PdfSelection, selection
from foundry_lite.application.services.media.clearance import allowed_media_classifications
from foundry_lite.application.services.media.processing_records import pdf_text_spec_hash
from foundry_lite.application.services.resource_catalog_payloads import stable_request_hash
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ConflictDetected, PermissionDenied, ValidationFailed
from foundry_lite.security.policy import PolicyService

MAX_PAGES = 600
MAX_CHARS = 1000000


def _classes(ctx: RequestContext) -> tuple[str, ...]:
    cleared = allowed_media_classifications(ctx)
    return tuple(c for c in ("public", "internal") if cleared is None or c in cleared)


def _visible(pdf: ThreadPdf, classes: tuple[str, ...]) -> bool:
    version = pdf["version_envelope"]
    return (
        pdf["classification"] in classes
        and version.get("classification") == pdf["classification"]
        and pdf["derivative_envelope"] == version
    )


def _can_process(pdf: ThreadPdf) -> bool:
    return 0 < pdf["pages"] <= MAX_PAGES and 0 < pdf["characters"] <= MAX_CHARS


def _pdf_picker_entry(pdf: ThreadPdf) -> Payload:
    return {
        "versionId": pdf["version_id"],
        "title": PurePosixPath(pdf["path"]).name,
        "path": pdf["path"],
        "version": pdf["version"],
        "setId": pdf["set_id"],
        "setName": pdf["namespace"] + "." + pdf["set_name"],
        "pages": pdf["pages"],
        "characters": pdf["characters"],
        "byteSize": pdf["byte_size"],
        "createdAt": pdf["committed_at"],
        "classification": pdf["classification"],
        "isSupported": _can_process(pdf),
    }


def _files(
    repo: AipStudioRepository, tx: TransactionContext, ctx: RequestContext, ids: tuple[str, ...]
) -> list[ThreadPdf]:
    classes = _classes(ctx)
    rows = repo.thread_pdfs(
        transaction=tx,
        tenant_id=ctx.tenant_id,
        classifications=classes,
        spec_hash=pdf_text_spec_hash(),
        version_ids=ids,
    )
    found = {p["version_id"]: p for p in rows if _visible(p, classes)}
    if not ids:
        return list(found.values())
    if set(ids) != found.keys():
        raise PermissionDenied("One or more selected documents are no longer accessible")
    return [found[v] for v in ids]


def _checked_pages(pdf: ThreadPdf, pages: list[ThreadPage]) -> str:
    """Pin even the pages not selected by retrieval so a later turn cannot silently change context."""
    if len(pages) != pdf["pages"] or not any(row["text"].strip() for row in pages):
        raise ValidationFailed("The document does not have readable native text")
    for page, row in enumerate(pages, 1):
        if row["version_id"] != pdf["version_id"] or row["security_envelope"] != pdf["version_envelope"]:
            raise PermissionDenied("PDF page clearance changed")
        if row["page"] != page or hashlib.sha256(row["text"].encode()).hexdigest() != row["text_hash"]:
            raise ConflictDetected("PDF text or page order changed")
    return stable_request_hash({"pdf": pdf, "pages": [[p["unit_id"], p["text_hash"]] for p in pages]})


@dataclass(frozen=True)
class Material:
    """Short-lived authorized source material. Only the manifest enters the encrypted initial state."""

    manifest: list[Payload]
    portions: list[retrieval.Passage]


def _material(
    repo: AipStudioRepository, tx: TransactionContext, ctx: RequestContext, selected: PdfSelection
) -> Material:
    pdfs = _files(repo, tx, ctx, selected.ids)
    if sum(p["pages"] for p in pdfs) > MAX_PAGES or sum(p["characters"] for p in pdfs) > MAX_CHARS:
        raise ValidationFailed("Select smaller PDFs (600 pages and one million characters in total)")
    grouped: dict[str, list[ThreadPage]] = {p["derivative_id"]: [] for p in pdfs}
    for row in repo.thread_pages(
        transaction=tx, tenant_id=ctx.tenant_id, derivative_ids=tuple(grouped), limit=MAX_PAGES + 1
    ):
        grouped[row["derivative_id"]].append(row)
    titles = {}
    pages = []
    manifest = []
    for pdf in pdfs:
        group = grouped[pdf["derivative_id"]]
        digest = _checked_pages(pdf, group)
        details = _pdf_picker_entry(pdf)
        manifest.append({**details, "fingerprint": digest})
        titles[pdf["version_id"]] = str(details["title"])
        pages.extend(group)
    return Material(manifest, retrieval.passages(pages, titles, selected.mode))


def require_documents(
    repo: AipStudioRepository, tx: TransactionContext, ctx: RequestContext, policy: PolicyService, config: Values
) -> None:
    """Resolve configured files on save and again at publication without widening their access."""
    selected = selection(config)
    if selected.ids:
        policy.require(ctx, "media:read")
        _material(repo, tx, ctx, selected)


@dataclass(frozen=True)
class ThreadDocuments:
    """Use a tenant-bounded read model for selection, replay and retrieval."""

    engine: TransactionManager
    repo: AipStudioRepository
    policy: PolicyService
    embeddings: EmbeddingModelAdapter

    def catalog(self, ctx: RequestContext) -> Payload:
        self.policy.require(ctx, "media:read")
        with self.engine.begin() as tx:
            sets = self.repo.thread_sets(transaction=tx, tenant_id=ctx.tenant_id, classifications=_classes(ctx))
            files = _files(self.repo, tx, ctx, ())
        return {
            "documents": [_pdf_picker_entry(p) for p in files],
            "sets": [dict(item) for item in sets],
            "embeddingModel": self.embeddings.model_version if self.embeddings.is_available else None,
        }

    def initialize(self, ctx: RequestContext, config: Values, count: int, budget: int) -> Payload:
        selected = selection(config)
        if not selected.ids:
            return {}
        self.policy.require(ctx, "media:read")
        with self.engine.begin() as tx:
            material = _material(self.repo, tx, ctx, selected)
        if selected.mode == "full":
            retrieval.retrieve(
                material.portions, "full", "", self.embeddings, ctx.tenant_id + ":internal", budget, 24 - count
            )
        return {"pdfDocuments": material.manifest, "pdfMode": selected.mode}

    def authorize(self, tx: TransactionContext, ctx: RequestContext, state: Values) -> Material:
        """Re-check authorization and the entire immutable content chain before playback and completion."""
        manifest = list(records(state, "pdfDocuments", limit=8))
        if not manifest:
            return Material([], [])
        self.policy.require(ctx, "media:read")
        ids = tuple(str(file["versionId"]) for file in manifest)
        try:
            loaded = _material(self.repo, tx, ctx, PdfSelection(ids, str(state["pdfMode"])))
        except ValidationFailed as exc:
            raise ConflictDetected("A selected document changed") from exc
        if manifest != loaded.manifest:
            raise ConflictDetected("A selected document changed")
        return loaded

    def retrieve(
        self, ctx: RequestContext, state: Values, query: str, count: int, budget: int
    ) -> tuple[RetrievedContextItem, ...]:
        with self.engine.begin() as tx:
            current = self.authorize(tx, ctx, state)
        return retrieval.retrieve(
            current.portions,
            str(state["pdfMode"]),
            query,
            self.embeddings,
            ctx.tenant_id + ":internal",
            budget,
            24 - count,
        )

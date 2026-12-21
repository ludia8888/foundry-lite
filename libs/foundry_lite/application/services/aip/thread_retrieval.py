"""Bounded page-aware PDF context, with semantic ranking when a local engine is configured."""

from __future__ import annotations

import hashlib
import json
import math
import re
from dataclasses import dataclass

from foundry_lite.application.ports.aip_studio_repository import ThreadPage
from foundry_lite.application.ports.context_provider import RetrievedContextItem
from foundry_lite.application.ports.embedding_model import EmbeddingModelAdapter, EmbeddingModelError, EmbeddingVector
from foundry_lite.application.services.aip.studio_validation import Payload
from foundry_lite.domain.errors import ValidationFailed

CHUNK_SIZE = 4096
OVERLAP = 512


@dataclass(frozen=True)
class Passage:
    """A window never crosses a page boundary, so every reference opens one exact page."""

    page: ThreadPage
    title: str
    offset: int
    body: str

    def item(self, partition: str, method: str, score: float) -> RetrievedContextItem:
        page = self.page
        version = page["version_id"]
        ref = f"thread-pdf://{version}/{page['unit_id']}/{self.offset}"
        body = json.dumps(
            {"title": self.title, "page": page["page"], "text": self.body}, ensure_ascii=False, separators=(",", ":")
        )
        digest = "sha256:" + hashlib.sha256(body.encode()).hexdigest()
        return RetrievedContextItem(
            context_id="pdf-" + hashlib.sha256(f"{ref}|{digest}".encode()).hexdigest()[:14],
            kind="document",
            text=body,
            source_ref=ref,
            source_version=version,
            content_hash=digest,
            relevance_score=score,
            retrieval_method="thread_pdf_" + method,
            security_partition=partition,
            token_estimate=100 + (len(body.encode()) + 2) // 3,
        )


def projection(item: RetrievedContextItem) -> Payload:
    """Project verified page coordinates directly from application-generated evidence."""
    details = json.loads(item.text)
    return {
        "excerpt": details["text"][:1200],
        "pdf": {"title": details["title"], "page": details["page"], "versionId": item.source_version},
    }


def passages(pages: list[ThreadPage], titles: dict[str, str], mode: str) -> list[Passage]:
    """Preserve original text and include every nonempty page in full mode."""
    result = []
    for page in pages:
        if not page["text"].strip():
            continue
        title = titles[page["version_id"]]
        if mode == "full":
            result.append(Passage(page, title, 0, page["text"]))
            continue
        for pos in range(0, len(page["text"]), CHUNK_SIZE - OVERLAP):
            body = page["text"][pos : pos + CHUNK_SIZE]
            if body.strip():
                result.append(Passage(page, title, pos, body))
            if pos + CHUNK_SIZE >= len(page["text"]):
                break
    return result


def _words(value: str) -> set[str]:
    """Combine whole words with Hangul pairs to handle particles in Korean questions."""
    words = set(re.findall(r"\w+", value.casefold()))
    for part in re.findall(r"[가-힣]{2,}", value):
        words.update(part[i : i + 2] for i in range(len(part) - 1))
    return words


def _similarity(left: EmbeddingVector, right: EmbeddingVector) -> float:
    if not left or len(left) != len(right):
        raise EmbeddingModelError("invalid_dimension")
    numerator = sum(x * y for x, y in zip(left, right, strict=True))
    denominator = math.sqrt(sum(x * x for x in left) * sum(y * y for y in right))
    if not (denominator and math.isfinite(denominator) and math.isfinite(numerator)):
        raise EmbeddingModelError("invalid_vector")
    return max(0.0, min(1.0, numerator / denominator))


def _scores(engine: EmbeddingModelAdapter, query: str, sources: list[Passage]) -> tuple[str, list[float]]:
    """Embed only the already authorized windows, without a shared cross-tenant index."""
    terms = _words(query)
    lexical = [len(terms & _words(f"{item.title} {item.body}")) / max(1, len(terms)) for item in sources]
    if not engine.is_available:
        return "lexical", lexical
    try:
        vectors = engine.embed([query, *[p.body for p in sources]])
        if len(vectors) != len(sources) + 1:
            raise EmbeddingModelError("invalid_batch")
        return "hybrid", [
            0.75 * _similarity(vectors[0], v) + 0.25 * score for v, score in zip(vectors[1:], lexical, strict=True)
        ]
    except EmbeddingModelError as error:
        raise ValidationFailed("PDF semantic retrieval is unavailable") from error


def retrieve(
    sources: list[Passage],
    mode: str,
    query: str,
    engine: EmbeddingModelAdapter,
    partition: str,
    budget: int,
    limit: int,
) -> tuple[RetrievedContextItem, ...]:
    """Fail on oversized full documents. Never silently shorten a full-document request."""
    if mode == "full":
        items = tuple(p.item(partition, "full", 1.0) for p in sources)
        if len(items) > limit or sum(item.token_estimate for item in items) > budget:
            raise ValidationFailed("Select Relevant document chunks or fewer documents")
        return items
    method, scores = _scores(engine, query, sources)
    ranked = sorted(zip(sources, scores, strict=True), key=lambda row: row[1], reverse=True)
    chosen = []
    for snippet, score in ranked:
        item = snippet.item(partition, method, score)
        if item.token_estimate <= budget:
            chosen.append(item)
            budget -= item.token_estimate
        if len(chosen) >= min(4, limit):
            break
    if not chosen:
        raise ValidationFailed("The model context cannot fit a selected page")
    return tuple(chosen)

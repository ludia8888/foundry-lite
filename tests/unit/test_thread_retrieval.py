"""Page provenance and chunk boundaries are independent of the model provider."""

import hashlib
import json

import pytest
from foundry_lite.application.ports.aip_studio_repository import ThreadPage
from foundry_lite.application.services.aip.thread_retrieval import passages, projection, retrieve
from foundry_lite.domain.errors import ValidationFailed
from foundry_lite.infrastructure.adapters.local_embedding import LocalEmbeddingAdapter


def _page(body: str, page: int = 1) -> ThreadPage:
    return ThreadPage(
        unit_id=f"unit-{page}",
        version_id="version",
        derivative_id="derived",
        page=page,
        text=body,
        text_hash=hashlib.sha256(body.encode()).hexdigest(),
        security_envelope={"classification": "internal"},
    )


def test_overlapping_windows_preserve_page_coordinates_and_hashes() -> None:
    body = "a" * 3584 + "b" * 512 + "c" * 1200
    windows = passages([_page(body), _page("두번째 쪽 주문금액", 2)], {"version": "보고서.pdf"}, "relevant")
    assert [item.offset for item in windows] == [0, 3584, 0]
    assert windows[0].body[-512:] == windows[1].body[:512] == "b" * 512
    assert windows[0].body + windows[1].body[512:] == body
    result = retrieve(windows, "relevant", "주문금액을 찾아줘", LocalEmbeddingAdapter(), "demo:internal", 5500, 20)
    best = result[0]
    assert best.retrieval_method == "thread_pdf_lexical"
    assert best.relevance_score > result[1].relevance_score
    assert projection(best)["pdf"] == {"title": "보고서.pdf", "page": 2, "versionId": "version"}
    assert json.loads(best.text)["text"] == "두번째 쪽 주문금액"
    assert best.content_hash == "sha256:" + hashlib.sha256(best.text.encode()).hexdigest()
    assert len({r.context_id for r in result}) == 3


def test_hybrid_search_can_rank_a_semantically_similar_page_with_no_shared_words() -> None:
    sources = passages([_page("automobile", 1), _page("other", 2)], {"version": "brochure.pdf"}, "relevant")
    engine = LocalEmbeddingAdapter(
        embedding_engine=lambda batch: [(1.0, 0.0) if text in {"car", "automobile"} else (0.0, 1.0) for text in batch]
    )
    selected = retrieve(sources, "relevant", "car", engine, "owner:internal", 200, 10)
    assert len(selected) == 1
    assert selected[0].security_partition == "owner:internal"
    assert selected[0].retrieval_method == "thread_pdf_hybrid"
    assert projection(selected[0])["excerpt"] == "automobile"
    with pytest.raises(ValidationFailed):
        retrieve(sources, "full", "car", engine, "owner:internal", 200, 10)


def test_missing_or_invalid_embedding_results_fail_closed() -> None:
    sources = passages([_page("data")], {"version": "doc.pdf"}, "relevant")
    for result in [[], [(0.0,), (0.0,)], [(float("nan"),), (0.2,)], [(1.0,), (0.2, 0.1)]]:
        with pytest.raises(ValidationFailed):
            retrieve(
                sources,
                "relevant",
                "ask",
                LocalEmbeddingAdapter(embedding_engine=lambda _, v=result: v),
                "owner:internal",
                200,
                1,
            )

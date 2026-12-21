"""Private AIP Threads over the actual upload, processor, session, audit and publication APIs."""

import io
import json
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from threading import Event
from typing import Any

import pytest
from fastapi.testclient import TestClient
from foundry_lite.application import model_catalog_bootstrap as catalog
from foundry_lite.application.foundry import FoundryLite
from foundry_lite.infrastructure import schema as db
from foundry_lite.infrastructure.adapters.fake_language_model import FakeLanguageModel
from foundry_lite.infrastructure.adapters.local_embedding import LocalEmbeddingAdapter
from foundry_lite.infrastructure.repositories.runtime_repository import SqlAlchemyRuntimeRepository
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject
from sqlalchemy import event, select, update
from sqlalchemy.engine import Engine

from tests.integration.studio_http import (
    AUTHOR,
    CHAT,
    FILES,
    INSTRUCTION,
    OTHER,
    PUBLIC,
    PUBLISH,
    QUESTION,
    SAVE,
    draft,
    open_path,
    project,
    publication,
    send,
    write,
)
from tests.integration.studio_http import studio_client as studio_client

LIST = "/api/aip/threads"
DOCUMENTS = LIST + "/documents"
START = FILES + "/_threads/sessions"
OPTIONS = {"origin": "threads", "version": 1, "modelAlias": "default-completion"}
SECOND_TENANT = {"X-Tenant-ID": "second-tenant"}


def make_pdf(pages: list[str]) -> bytes:
    """Encode synthetic ASCII pages with a built-in font and selectable native text."""
    writer = PdfWriter()
    font = DictionaryObject(
        {
            NameObject("/Type"): NameObject("/Font"),
            NameObject("/Subtype"): NameObject("/Type1"),
            NameObject("/BaseFont"): NameObject("/Helvetica"),
        }
    )
    for line in pages:
        page = writer.add_blank_page(width=612, height=792)
        page[NameObject("/Resources")] = DictionaryObject(
            {NameObject("/Font"): DictionaryObject({NameObject("/F1"): font})}
        )
        content = DecodedStreamObject()
        content.set_data(f"BT /F1 14 Tf 72 720 Td ({line}) Tj ET".encode())
        page.replace_contents(content)
    stream = io.BytesIO()
    writer.write(stream)
    return stream.getvalue()


def upload(
    api: TestClient, pages: list[str], *, level: str = "internal", label: str = "manual", is_partial: bool = False
) -> str:
    config = {
        "namespace": "notes",
        "name": label,
        "schemaType": "document",
        "primaryFormat": "pdf",
        "classification": level,
        "allowedInputFormats": ["pdf"],
    }
    group = write(api, "/api/media/sets", "set-" + label, config)["media_set_id"]
    path = f"/api/media/sets/{group}/transactions"
    tx = write(api, path, "tx-" + label, {"mode": "APPEND"})["mediaTransactionId"]
    staged = api.post(
        path + "/" + tx + "/uploads",
        data={
            "logicalPath": "/" + label + ".pdf",
            "schemaType": "document",
            "format": "pdf",
            "securityEnvelope": json.dumps({"classification": level}),
        },
        files={"file": (label + ".pdf", make_pdf(pages), "application/pdf")},
    )
    assert staged.status_code == 200, staged.text
    vid = staged.json()["media_item_version_id"]
    write(api, f"/api/media/transactions/{tx}/commit", "commit-" + label)
    spec = {"processor": "pdf_text_v1", "processorVersion": "1.0", "parameters": {"maxPages": 50} if is_partial else {}}
    result = write(api, f"/api/media/versions/{vid}/process", "process-" + label, spec)
    assert result["status"] == "committed", result
    return vid


def settings(vid: str, mode: str = "full") -> dict:
    return {
        **OPTIONS,
        "thread": {"instructions": INSTRUCTION, "temperature": 0.25, "pdfContext": {"mode": mode, "versionIds": [vid]}},
    }


def test_pdf_session_binds_exact_pages_without_putting_private_text_in_receipts(
    api: TestClient, foundry: FoundryLite, monkeypatch: pytest.MonkeyPatch
) -> None:
    vid = upload(api, ["Product catalog", "Returns are accepted for 14 days"])
    catalog = api.get(DOCUMENTS).json()
    assert catalog["sets"][0]["name"] == "manual"
    assert catalog["documents"][0]["pages"] == 2
    assert catalog["documents"][0]["versionId"] == vid
    assert "14 days" not in str(catalog)
    assert not api.get(DOCUMENTS, headers=OTHER).json()["documents"]
    assert not api.get(DOCUMENTS, headers=SECOND_TENANT).json()["documents"]
    prompts = []

    def inspect(self: FakeLanguageModel, req: Any) -> str:
        prompts.append(str(req.messages))
        return "checked"

    monkeypatch.setattr(FakeLanguageModel, "_echo", inspect)
    start = write(api, START, "start", settings(vid))
    assert start == write(api, START, "start", settings(vid))
    path = open_path(start)
    head = start["events"][0]["data"]
    assert head["thread"]["instructions"] == INSTRUCTION
    assert head["pdfDocuments"][0]["versionId"] == vid
    answer = write(api, path + "/events", "msg", send(1))
    assert answer == write(api, path + "/events", "msg", send(1))
    assert len(prompts) == 1 and INSTRUCTION in prompts[0] and "14 days" in prompts[0]
    cited = answer["events"][-1]["data"]["sources"]
    assert [p["pdf"]["page"] for p in cited] == [1, 2]
    assert cited[1]["pdf"] == {"title": "manual.pdf", "versionId": vid, "page": 2}
    assert "14 days" in cited[1]["excerpt"]
    assert api.get(path).json() == answer
    assert api.get(path, headers=OTHER).status_code == 404
    assert api.get(path, headers=SECOND_TENANT).status_code == 404
    assert not api.get(LIST, headers=OTHER).json()["threads"]
    assert api.get(LIST).json()["threads"][0]["title"] == QUESTION
    assert not api.get(START).json()["sessions"]
    with foundry.engine.begin() as conn:
        for table in [
            db.aip_studio_versions,
            db.aip_studio_events,
            db.audit_events,
            db.outbox_events,
            db.resource_idempotency_records,
        ]:
            stored = str(conn.execute(select(table)).mappings().all())
            assert all(value not in stored for value in [INSTRUCTION, QUESTION, "14 days"])


def test_pdf_picker_issues_only_reads_after_upload(api: TestClient) -> None:
    vid = upload(api, ["Native text"])
    observed: list[str] = []

    def record(conn: Any, cursor: Any, statement: str, parameters: Any, context: Any, executemany: bool) -> None:
        observed.append(statement.lstrip().split(maxsplit=1)[0].upper())

    event.listen(Engine, "before_cursor_execute", record)
    try:
        first = api.get(DOCUMENTS).json()
        assert first["documents"][0]["versionId"] == vid
        assert api.get(DOCUMENTS).json() == first
    finally:
        event.remove(Engine, "before_cursor_execute", record)
    assert "SELECT" in observed
    assert set(observed) <= {"SELECT", "BEGIN", "PRAGMA"}


def test_retrieval_reorders_relevant_pages_and_rechecks_document_on_history_and_replay(
    api: TestClient, foundry: FoundryLite, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Exercise the composed hybrid path without downloading weights in an HTTP test.
    monkeypatch.setattr(LocalEmbeddingAdapter, "embed", lambda self, batch: tuple((1.0, 0.0) for _ in batch))
    vid = upload(api, ["First page", "Return policy points to Alpha", "Last page"])
    path = open_path(write(api, START, "start", settings(vid, "relevant")))
    turn = send(1, "Alpha")
    result = write(api, path + "/events", "ask", turn)
    top = result["events"][-1]["data"]["sources"][0]
    assert top["method"] == "thread_pdf_hybrid"
    assert top["pdf"]["page"] == 2 and "Alpha" in top["excerpt"]
    with foundry.engine.begin() as conn:
        conn.execute(
            update(db.content_units)
            .where(db.content_units.c.source_media_item_version_id == vid)
            .values(text="modified")
        )
    assert not api.get(LIST).json()["threads"]
    assert api.get(path + "?through=1").status_code == 409
    write(api, path + "/events", "ask", turn, status=409)
    write(api, path + "/events", "new", send(3), status=409)


def _other_tenant_model(foundry: FoundryLite) -> None:
    """Enable independent inference so a missing model cannot mask an authorization failure."""
    tenant = SECOND_TENANT["X-Tenant-ID"]
    seed = replace(catalog.default_model_catalog_seed(), provider_id="other-provider", model_id="other-model")
    now = "2026-01-01T00:00:00Z"
    repo = foundry.model_registry_repository
    with foundry.engine.begin() as tx:
        repo.create_provider(transaction=tx, record=replace(catalog.provider_record(seed, now), tenant_scope=tenant))
        repo.create_model(transaction=tx, record=replace(catalog.model_record(seed, now), tenant_scope=tenant))
        alias = catalog.alias_record(seed, "default-completion", now)
        repo.create_alias(transaction=tx, record=replace(alias, tenant_scope=tenant))


def test_pdf_access_is_bounded_by_tenant_clearance_and_complete_native_spec(
    api: TestClient, foundry: FoundryLite
) -> None:
    _other_tenant_model(foundry)
    write(api, START, "other-model", OPTIONS, headers=SECOND_TENANT)
    vid = upload(api, ["Operations policy"])
    protected = upload(api, ["Do not include"], label="restricted", level="confidential")
    variant = upload(api, ["Different processing"], label="variant", is_partial=True)
    assert [item["versionId"] for item in api.get(DOCUMENTS).json()["documents"]] == [vid]
    for item, actor in [(vid, OTHER), (vid, SECOND_TENANT), (protected, AUTHOR), (variant, AUTHOR)]:
        write(
            api, START, "deny-" + item + str(actor.get("X-User-ID", "other")), settings(item), headers=actor, status=403
        )
    write(api, START, "unknown", settings("forged"), status=403)
    write(api, START, "empty", settings(upload(api, [" "], label="blank")), status=400)
    too_long = upload(api, [f"page {n}" for n in range(25)], label="long")
    write(api, START, "full", settings(too_long), status=400)
    write(api, START, "chunks", settings(too_long, "relevant"))


@pytest.mark.parametrize(
    "options",
    [
        {"instructions": False},
        {"retention": "always"},
        {"temperature": True},
        {"temperature": 1.2},
        {"pdfContext": {"versionIds": ["same", "same"]}},
        {"pdfContext": {"versionIds": "a"}},
        {"pdfContext": {"mode": "other"}},
        {"pdfContext": {"contents": "invented"}},
        {"tools": []},
    ],
)
def test_user_cannot_inject_thread_configuration(api: TestClient, options: dict) -> None:
    write(api, START, "invalid", {**OPTIONS, "thread": options}, status=400)


def test_builtin_scope_and_published_chatbot_inputs(api: TestClient) -> None:
    write(api, START, "wrong", {**OPTIONS, "origin": "assist"}, status=403)
    write(api, FILES + "/_assist/sessions", "wrong-2", OPTIONS, status=403)
    write(api, START, "app", {**OPTIONS, "screenId": "home"}, status=403)
    write(api, FILES + "/_assist/sessions", "override", {"version": 1, "origin": "assist", "thread": {}}, status=403)
    shared = {"origin": "threads", "version": 1}
    pid, grant = project(api)
    config = draft(inputs=[{"name": "report", "type": "string"}])
    write(api, SAVE, "save", {**config, "kind": "chatbot", "projectId": pid})
    write(api, PUBLISH, "publish", {**publication(), "projectId": pid})
    write(api, grant, "read", {"role": "viewer"}, method="PUT")
    path = PUBLIC + "/sessions"
    write(api, path, "override-published", {**shared, "thread": {"instructions": "no"}}, headers=OTHER, status=400)
    write(api, path, "missing", shared, headers=OTHER, status=400)
    thread = write(api, path, "chat", {**shared, "inputs": {"report": "Notice"}}, headers=OTHER)
    assert api.get(LIST, headers=OTHER).json()["threads"][0]["ref"] == "published-orders"
    assert api.get(open_path(thread), headers=OTHER).status_code == 200
    write(api, grant, "revoke", method="DELETE")
    assert not api.get(LIST, headers=OTHER).json()["threads"]
    assert api.get(open_path(thread), headers=OTHER).status_code == 403


def test_thread_expiry_and_revision_guarded_deletion(
    api: TestClient, foundry: FoundryLite, monkeypatch: pytest.MonkeyPatch
) -> None:
    expire = write(api, START, "expire", OPTIONS)
    keep = write(api, START, "keep", {**OPTIONS, "thread": {"retention": "indefinite"}})
    with foundry.engine.begin() as conn:
        t = db.aip_studio_sessions
        conn.execute(update(t).where(t.c.tenant_id == "tenant-demo").values(updated_at="2001-01-01T12:00:00+00:00"))
    assert api.get(open_path(expire)).status_code == 404
    write(api, START, "expire", OPTIONS, status=404)
    write(api, open_path(expire) + "/events", "late", send(1), status=404)
    assert [t["id"] for t in api.get(LIST).json()["threads"]] == [keep["session"]["id"]]
    delete = LIST + "/" + keep["session"]["id"] + "/delete"
    revision = {"expectedRevision": 1}
    assert api.post(delete, json=revision).status_code == 422
    write(api, delete, "other", revision, headers=OTHER, status=404)
    write(api, delete, "stale", {"expectedRevision": 2}, status=409)
    with monkeypatch.context() as patch:
        patch.setattr(SqlAlchemyRuntimeRepository, "insert_outbox_event", lambda *args, **kw: False)
        write(api, delete, "remove", revision, status=409)
    assert api.get(open_path(keep)).status_code == 200
    result = write(api, delete, "remove", revision)
    assert result["isDeleted"] and result == write(api, delete, "remove", revision)
    write(api, delete, "remove", {"expectedRevision": 2}, status=409)
    assert not api.get(LIST).json()["threads"]
    assert api.get(open_path(keep) + "?through=1").status_code == 404
    write(api, START, "keep", {**OPTIONS, "thread": {"retention": "indefinite"}}, status=404)
    with foundry.engine.begin() as conn:
        for table in [db.audit_events, db.outbox_events]:
            assert len(conn.execute(select(table).where(table.c.event_type == "aip.session.threadDeleted")).all()) == 1


def test_upgraded_chatbot_still_requires_the_attached_documents(api: TestClient, foundry: FoundryLite) -> None:
    vid = upload(api, ["SLA", "Maintenance"])
    pid, grant = project(api)
    body = {**draft(pdfContext=settings(vid)["thread"]["pdfContext"]), "kind": "chatbot", "projectId": pid}
    write(api, SAVE, "save", body)
    write(api, PUBLISH, "publish", {**publication(), "projectId": pid})
    write(api, grant, "share", {"role": "viewer"}, method="PUT")
    write(api, PUBLIC + "/sessions", "denied", CHAT, headers=OTHER, status=403)
    for header in [None, {"X-User-ID": "bert", "X-Roles": "ops_manager"}]:
        key = "chat-other" if header else "chat"
        chat = write(api, PUBLIC + "/sessions", key, CHAT, headers=header)
        assert chat["events"][0]["data"]["pdfDocuments"][0]["versionId"] == vid
        if header:
            assert "pdfContext" not in api.get(PUBLIC, headers=header).json()["definition"]
    with foundry.engine.begin() as conn:
        conn.execute(update(db.media_items).where(db.media_items.c.head_version_id == vid).values(is_deleted=True))
    write(api, PUBLISH, "republish", {**publication(version=1), "projectId": pid}, status=403)
    write(api, SAVE, "resave", {**body, "expectedRevision": 1}, status=403)
    write(api, PUBLIC + "/sessions", "chat", CHAT, status=403)


def test_withdrawal_during_inference_never_commits_a_late_response(
    api: TestClient, foundry: FoundryLite, monkeypatch: pytest.MonkeyPatch
) -> None:
    vid = upload(api, ["Sales terms"])
    created = write(api, START, "open", settings(vid))
    path = open_path(created)
    started, finish = Event(), Event()

    def pause(self: FakeLanguageModel, request: Any) -> str:
        started.set()
        assert finish.wait(25)
        return "discarded response"

    monkeypatch.setattr(FakeLanguageModel, "_echo", pause)
    with ThreadPoolExecutor(max_workers=1) as pool:
        pending = pool.submit(write, api, path + "/events", "wait", send(1), status=403)
        try:
            assert started.wait(25)
            delete = LIST + "/" + created["session"]["id"] + "/delete"
            write(api, delete, "busy", {"expectedRevision": 2}, status=409)
            with foundry.engine.begin() as conn:
                conn.execute(
                    update(db.media_derivatives)
                    .where(db.media_derivatives.c.source_media_item_version_id == vid)
                    .values(status="FAILED")
                )
        finally:
            finish.set()
        pending.result(timeout=25)
    assert not api.get(LIST).json()["threads"]
    with foundry.engine.begin() as conn:
        events = conn.execute(
            select(db.aip_studio_events.c.event_type).order_by(db.aip_studio_events.c.sequence)
        ).scalars()
        assert list(events) == ["sessionCreated", "userMessage", "sessionCancelled"]

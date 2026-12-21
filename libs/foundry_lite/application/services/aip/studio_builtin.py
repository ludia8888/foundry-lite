"""Server-authored Assist modes. The reserved names are never usable as Compass file references."""

from __future__ import annotations

from uuid import uuid4

from foundry_lite.application.ports import TransactionContext
from foundry_lite.application.ports.aip_studio_repository import (
    AipStudioRepository,
    StudioRelease,
    StudioSession,
    StudioVersion,
)
from foundry_lite.application.services.aip import studio_access as access
from foundry_lite.application.services.aip.model_catalog import ModelChoice, select_model
from foundry_lite.application.services.aip.studio_events import StartSession
from foundry_lite.application.services.aip.studio_help import SCREENS
from foundry_lite.application.services.aip.studio_validation import Payload
from foundry_lite.application.services.aip.thread_settings import DEFAULT_PROMPT, THREADS
from foundry_lite.application.services.resource_catalog_payloads import stable_request_hash
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ConflictDetected, NotFound, PermissionDenied, ValidationFailed

MODES = {
    THREADS: ("AIP Threads", "선택한 문서와 모델을 사용해 질문합니다."),
    "_assist": ("AIP Assist", "현재 앱에 맞는 사용법과 개발 방법을 안내합니다."),
    "_platform": ("Platform Documentation Assist", "제품 사용법과 업무 절차를 안내합니다."),
    "_developer": ("Developer Assist", "API, 도구, SDK와 개발 흐름을 안내합니다."),
}
EDITION = "2026-12-21T00:00:00+00:00"


def resource(ctx: RequestContext, ref: str) -> access.ResourceRow:
    """Build a stable non-catalog coordinate. Session reads still require the same tenant and actor."""
    if ref not in MODES:
        raise NotFound("No such assistance mode")
    return access.ResourceRow(
        id="guide:" + ref,
        tenant_id=ctx.tenant_id,
        resource_type=access.PUBLISHED,
        rid="ri.foundry-lite.assist." + ref,
        display_name=MODES[ref][0],
        project_id="builtin",
        folder_id=None,
        source_surface="builtin",
        source_ref=ref,
        operations_path=None,
        status="active",
        created_at=EDITION,
        updated_at=EDITION,
        metadata={"studioKind": "chatbot", "publishedVersion": 1, "assistEnabled": ref != THREADS, "isBuiltin": True},
    )


def _definition(ref: str, model: ModelChoice, screen: str) -> Payload:
    if ref == THREADS:
        return {
            "modelAlias": model.alias,
            "systemPrompt": DEFAULT_PROMPT,
            "citations": True,
            "maxOutputTokens": min(768, model.output_limit),
            "placeholder": "Ask a question…",
        }
    return {
        "modelAlias": model.alias,
        "systemPrompt": (
            "You are " + MODES[ref][0] + ", a Foundry-lite workspace guide. Current app: " + screen + ". "
            "Answer in the user's language with brief steps from the supplied workspace guides. "
            "State when a guide is insufficient. You have no access to user files or on-screen data. "
            "Avoid implying that the workspace implements every feature of the reference platform."
        ),
        "maxOutputTokens": min(384, model.output_limit),
        "welcomeMessage": "어떤 작업을 도와드릴까요? 현재 앱의 종류만 확인하며 화면 속 데이터는 읽지 않습니다.",
        "placeholder": "Ask a question…",
        "citations": True,
    }


def _bind(row: access.ResourceRow, version: StudioVersion) -> access.Binding:
    release = StudioRelease(
        tenant_id=row["tenant_id"],
        resource_id=row["id"],
        version=1,
        source_resource_id=version["resource_id"],
        source_ref=row["source_ref"],
        source_revision=version["revision"],
        author_id="builtin",
        created_at=version["created_at"],
        note="",
    )
    return access.Binding(row, version, release)


def describe(
    ctx: RequestContext, ref: str, models: tuple[ModelChoice, ...], *, screen: str = "home", alias: str = ""
) -> access.Binding:
    row = resource(ctx, ref)
    if screen not in SCREENS:
        raise ValidationFailed("Select an available application")
    default = next((m.alias for m in models if "internal" in m.classifications), "")
    model = select_model(models, alias or default)
    definition = _definition(ref, model, screen)
    version = StudioVersion(
        tenant_id=ctx.tenant_id,
        resource_id="builtin:" + uuid4().hex,
        revision=1,
        kind="chatbot",
        name=row["display_name"],
        description=MODES[ref][1],
        author_id="builtin",
        created_at=EDITION,
        note=screen,
        definition=definition,
        model_pin=dict(model.pin()),
        content_hash=stable_request_hash({"definition": definition, "model": model.pin(), "ref": ref}),
    )
    return _bind(row, version)


def start(
    repo: AipStudioRepository,
    conn: TransactionContext,
    ctx: RequestContext,
    cmd: StartSession,
    models: tuple[ModelChoice, ...],
) -> access.Binding:
    """Record an immutable application and model pin. No prompt overrides, arbitrary app names or file access."""
    if cmd.ref == THREADS and cmd.screen_id:
        raise PermissionDenied("Choose documents instead of an application")
    expected = "threads" if cmd.ref == THREADS else "assist"
    if cmd.origin != expected or cmd.version != 1 or cmd.inputs or cmd.preview_definition is not None:
        raise PermissionDenied("Invalid assistance context")
    pin = describe(ctx, cmd.ref, models, screen=cmd.screen_id or "home", alias=cmd.model_alias)
    repo.insert_version(transaction=conn, record=pin.snapshot)
    return pin


def restore(
    repo: AipStudioRepository, conn: TransactionContext, ctx: RequestContext, session: StudioSession
) -> access.Binding:
    """Recover the original version only after the caller's private session and access scope were checked."""
    row = resource(ctx, session["resource_ref"])
    snapshot = repo.get_version(
        transaction=conn,
        tenant_id=ctx.tenant_id,
        resource_id=session["source_resource_id"],
        revision=session["source_revision"],
    )
    if not snapshot or snapshot["author_id"] != "builtin" or snapshot["name"] != row["display_name"]:
        raise ConflictDetected("Assistance mode is unavailable")
    return _bind(row, snapshot)

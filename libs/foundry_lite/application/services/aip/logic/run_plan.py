"""Pin one Logic version and hydrate only caller-authorized object references."""

from __future__ import annotations

from dataclasses import dataclass, replace
from typing import cast

from foundry_lite.application.ports import TransactionContext
from foundry_lite.application.ports.aip_studio_repository import StudioVersion
from foundry_lite.application.services.aip import studio_access as access
from foundry_lite.application.services.aip.logic import compiler, values
from foundry_lite.application.services.aip.logic.program import Program
from foundry_lite.application.services.aip.model_catalog import ModelChoice, select_model
from foundry_lite.application.services.aip.studio_context import ContextReader, SessionContext
from foundry_lite.application.services.aip.studio_journal import Journal
from foundry_lite.application.services.aip.studio_validation import Payload, Values, bounded, json_record, number, text
from foundry_lite.application.services.resource_catalog_payloads import stable_request_hash
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ConflictDetected, PermissionDenied, ValidationFailed


@dataclass(frozen=True)
class Execute:
    """A saved revision, optionally replaced with a private unsaved draft for a preview."""

    ref: str
    version: int
    inputs: Payload
    preview: Payload | None = None
    test_index: int | None = None
    attempt_id: str | None = None

    def validate(self) -> None:
        access.require_ref(self.ref)
        number(self.version, "version")
        bounded(self.inputs, 32768)
        bounded(self.preview)
        if self.attempt_id is not None:
            text(self.attempt_id, "attemptId", maximum=64)
        if self.test_index is not None:
            number(self.test_index, "testIndex", 0, 29)
            if self.inputs:
                raise ValidationFailed("A saved test supplies its own inputs")


@dataclass(frozen=True)
class Selected:
    """The exact model and definition used by an invocation."""

    pin: access.Binding
    model: ModelChoice
    program: Program
    is_preview: bool = False

    def receipt(self) -> Payload:
        return {
            "ref": self.pin.row["source_ref"],
            "version": self.pin.version,
            "rid": self.pin.row["rid"],
            "revision": self.pin.snapshot["revision"],
            "projectId": self.pin.project_id,
        }


def selected(pin: access.Binding, models: tuple[ModelChoice, ...], preview: Payload | None = None) -> Selected:
    """Never honor client-supplied definitions or model overrides on a published resource."""
    if pin.kind != "logic":
        raise ValidationFailed("Select an AIP Logic function")
    if preview is not None and pin.release:
        raise PermissionDenied("Published Logic cannot be overridden")
    config = preview if preview is not None else pin.snapshot["definition"]
    expected = pin.snapshot["model_pin"] if preview is None else None
    model = select_model(models, text(config.get("modelAlias"), "modelAlias"), expected=expected)
    if preview is not None:
        updated: StudioVersion = {
            **pin.snapshot,
            "definition": config,
            "content_hash": stable_request_hash(config),
            "model_pin": dict(model.pin()),
        }
        pin = replace(pin, snapshot=updated)
    return Selected(pin, model, compiler.compile_program(config, model), preview is not None)


@dataclass(frozen=True)
class Prepared:
    """Resolved inputs, private header and immutable program available outside the write transaction."""

    selected: Selected
    inputs: Payload
    first: Payload
    expectation: Payload | None


def _read(field: values.Input, raw: object, ctx: RequestContext, reader: ContextReader) -> list[Payload]:
    if raw is None:
        return []
    ids = cast(list[str], raw) if field.shape.collection else [str(raw)]
    return [reader.read_context_object(ctx, field.shape.object_type, key, field.properties) for key in ids]


def hydrate(reader: ContextReader, ctx: RequestContext, program: Program, inputs: Payload) -> tuple[Payload, Payload]:
    """Hydrate once, record immutable provenance and preserve order, including repeated IDs in lists."""
    state = SessionContext(inputs)
    result = dict(inputs)
    count = 0
    for arg in program.fields:
        if arg.shape.kind != "object":
            continue
        value = inputs[arg.key]
        count += len(value) if isinstance(value, list) else int(value is not None)
        if count > values.MAX_OBJECTS:
            raise ValidationFailed("Select up to twenty input objects")
        rows = _read(arg, value, ctx, reader)
        state.add(arg.key, rows, f"{ctx.tenant_id}:internal")
        if value is not None:
            result[arg.key] = rows if arg.shape.collection else rows[0]
    header = state.payload()
    bounded(header, 64000)
    return result, header


def _test(program: Program, cmd: Execute) -> tuple[Payload, Payload | None]:
    if cmd.test_index is None:
        return cmd.inputs, None
    if cmd.test_index >= len(program.tests):
        raise ValidationFailed("Choose an existing unit test")
    test = program.tests[cmd.test_index]
    check = test.get("expect", {"kind": "succeeds"})
    return json_record(test["inputs"], "test inputs"), json_record(check, "expectation")


def prepare(
    journal: Journal, conn: TransactionContext, ctx: RequestContext, cmd: Execute, models: tuple[ModelChoice, ...]
) -> Prepared:
    """Pin a draft or publication, including its model and test data, in the command transaction."""
    resource = access.read_file(journal.catalog, conn, ctx, cmd.ref)
    pin = access.read_binding(journal.repository, conn, resource, cmd.version)
    if cmd.test_index is not None and not access.source_visible(journal.catalog, conn, ctx, pin):
        raise PermissionDenied("Test inputs are private to the function source")
    choice = selected(pin, models, cmd.preview)
    supplied, expectation = _test(choice.program, cmd)
    args = values.bind(choice.program.fields, supplied)
    inputs, first = hydrate(journal.reader, ctx, choice.program, args)
    first.update(
        function=choice.receipt(),
        model=choice.model.pin(),
        isPreview=choice.is_preview,
        testIndex=cmd.test_index,
        attemptId=cmd.attempt_id,
    )
    if cmd.preview is not None:
        first["preview"] = cmd.preview
    return Prepared(choice, inputs, first, expectation)


def check_receipt(pin: access.Binding, info: Values) -> None:
    """Protect history from a moved, rebound or replaced function."""
    if (
        pin.row["rid"] != info.get("rid")
        or pin.project_id != info.get("projectId")
        or pin.kind != "logic"
        or pin.snapshot["revision"] != info.get("revision")
        or pin.version != info.get("version")
    ):
        raise ConflictDetected("Logic function changed")

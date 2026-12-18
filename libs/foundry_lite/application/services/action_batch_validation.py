"""Read-only checks shared by preview, initial execution and receipt replay."""

from __future__ import annotations

from collections.abc import Iterator
from dataclasses import dataclass

from foundry_lite.application.action_types import (
    ActionBatchApplyCommand,
    ActionBatchCheck,
    ActionBatchPreview,
    ActionBatchTarget,
)
from foundry_lite.application.ports import ActionTypeRow, ObjectRecordRow, ObjectTypeRow, TransactionContext
from foundry_lite.application.services.action_batch_helpers import (
    TargetFailure,
    batch_plan_hash,
    require_batch_supported_action,
    target_failure,
    target_request_error,
)
from foundry_lite.application.services.action_contract_access import authorized_action_contract
from foundry_lite.application.services.action_helpers import (
    action_patch,
    action_target_record_error,
    require_action_target_api_name,
)
from foundry_lite.application.services.action_protocols import ActionBatchRecordLookup, ActionOntologyLookup
from foundry_lite.application.services.object_store.row_policies import row_policy_scope, row_visible
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import InvariantViolation, PermissionDenied, ValidationFailed

_SHARED_PARAMETERS = frozenset(
    {"string", "integer", "long", "float", "double", "decimal", "boolean", "date", "timestamp"}
)


def _require_reviewable_definition(action_type: ActionTypeRow) -> None:
    """Reviewed inputs must fully describe each edit without hidden defaults or deferred effects."""
    definition = action_type["definition"]
    unsupported = ("rules", "rulesV2", "function", "sideEffects", "effects", "actionLog", "revert")
    if any(definition.get(key) for key in unsupported):
        raise ValidationFailed("reviewed batch requires a simple property action without additional effects")
    for param in definition.get("parameters", ()):
        if param.get("default") is not None or param.get("overrides") or param["type"] not in _SHARED_PARAMETERS:
            raise ValidationFailed("reviewed batch requires explicit scalar parameters")


def require_batch_access(ctx: RequestContext, action_type: ActionTypeRow, command: ActionBatchApplyCommand) -> None:
    authorized_action_contract(action_type["definition"], ctx, "apply")
    require_action_target_api_name(action_type, command.object_type)
    require_batch_supported_action(action_type)
    # Preview has no repeat-request key. Only legacy unreviewed submissions
    # may continue to use the pre-existing batch media binding path.
    if not command.idempotency_key or command.expected_plan_hash is not None:
        _require_reviewable_definition(action_type)
    definition = action_type["definition"]
    mutations = definition.get("mutations")
    if not mutations or any(item.get("type") != "setProperty" for item in mutations):
        raise ValidationFailed("batch apply requires one or more setProperty mutations")


@dataclass(frozen=True)
class BatchValidator:
    ontology: ActionOntologyLookup
    objects: ActionBatchRecordLookup
    conn: TransactionContext
    ctx: RequestContext
    action_type: ActionTypeRow
    command: ActionBatchApplyCommand

    def _records(self) -> Iterator[tuple[ActionBatchTarget, ObjectRecordRow | None]]:
        name = self.command.object_type
        target_type = self.ontology._active_object_type(self.conn, self.ctx, name)
        fields = self.ontology._properties_for_object_type(self.conn, target_type["id"])
        scope = row_policy_scope(target_type, self.ctx.roles, fields)
        ids = [target.object_id for target in self.command.targets]
        records = self.objects._object_records(self.conn, self.ctx, name, ids)
        by_id = {row["object_id"]: row for row in records}
        if len(by_id) != len(records):
            raise InvariantViolation("ambiguous active batch target")
        owners: dict[str, ObjectTypeRow | None] = {target_type["id"]: target_type}
        for target in self.command.targets:
            record = by_id.get(target.object_id)
            if record is None or record["deleted"] or not row_visible(scope, record["properties"]):
                yield target, None
                continue
            owner_id = record["object_type_id"]
            if owner_id not in owners:
                owners[owner_id] = self.ontology._object_type_by_id_or_none(self.conn, self.ctx, owner_id)
            if (invariant := action_target_record_error(self.action_type, record, owners[owner_id])) is not None:
                raise invariant
            yield target, record

    def check_replay_access(self) -> None:
        # A receipt can outlive a row-policy or role change. Do not re-check
        # versions or preconditions that the original write itself changed.
        if any(record is None for _, record in self._records()):
            raise PermissionDenied("batch receipt is no longer available")

    def validate(self) -> tuple[list[ObjectRecordRow], list[TargetFailure]]:
        records: list[ObjectRecordRow] = []
        failures: list[TargetFailure] = []
        for target, record in self._records():
            error = target_request_error(
                self.action_type, record, target.expected_object_version, self.command.values_for(target), self.ctx
            )
            if error is not None:
                failures.append(target_failure(target.object_id, error))
            elif record is not None:
                records.append(record)
        return records, failures

    def preview(self) -> ActionBatchPreview:
        _, failures = self.validate()
        codes = {str(e["objectId"]): str(e["code"]) for e in failures}
        targets = [
            ActionBatchCheck(
                objectId=t.object_id, expectedObjectVersion=t.expected_object_version, code=codes.get(t.object_id)
            )
            for t in self.command.targets
        ]
        # No values, previous properties, policy details, or current version
        # numbers are exposed through the result of a failed preview.
        # This restricted action shape has a fixed set of properties for every row.
        patch = {} if failures else action_patch(self.action_type, self.command.values_for(self.command.targets[0]))
        return ActionBatchPreview(
            objectType=self.command.object_type,
            ontologyVersionId=self.action_type["ontology_version_id"],
            result="INVALID" if failures else "VALID",
            planHash=None if failures else batch_plan_hash(self.ctx, self.action_type, self.command),
            changedProperties=list(patch),
            targets=targets,
        )

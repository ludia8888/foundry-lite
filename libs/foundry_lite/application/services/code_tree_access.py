"""Batch just the current dataset evidence needed to traverse one SQL commit."""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass

from foundry_lite.application.ports.dataset_repository import DatasetAccessRow, DatasetRepository
from foundry_lite.application.ports.transaction_context import TransactionContext
from foundry_lite.application.ports.transform_repository import TransformRow
from foundry_lite.application.primitives import _dataset_ref_parts
from foundry_lite.application.services.dataset.serving_security import (
    DatasetClassificationPolicy,
    require_dataset_serving_access,
)
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import InvariantViolation, NotFound, ValidationFailed

# Two parameters per reference. Leave room for tenant and status on SQLite.
_BATCH_SIZE = 400


@dataclass(frozen=True)
class TreeAccess:
    """A read-local snapshot. Missing, unpublished and inaccessible inputs differ."""

    actor: RequestContext
    policy: DatasetClassificationPolicy
    requested: frozenset[str]
    evidence: Mapping[str, DatasetAccessRow]
    masked: frozenset[str]

    def require_published(self, ctx: RequestContext, row: TransformRow) -> None:
        """Unlike an unpublished branch, the current definition must resolve all of its datasets."""
        refs = set(row["inputs"].values())
        if len(refs) > 100:
            raise ValidationFailed("the transform input snapshot is incomplete")
        for ref in [*sorted(refs), row["output_dataset_ref"]]:
            if not self.active(ctx, ref):
                raise NotFound("dataset not found", details={"dataset_ref": ref})

    def active(self, ctx: RequestContext, ref: str) -> bool:
        if self.actor is not ctx or ref not in self.requested:
            raise InvariantViolation("SQL visibility evidence is outside the current request")
        row = self.evidence.get(ref)
        if row is None:
            return False
        self.policy.require_dataset_classification(ctx, row["classification"])
        version = row["version_id"]
        if version is None:
            return True
        if not row["transaction_id"]:
            raise InvariantViolation("dataset serving transaction security evidence is unavailable")
        require_dataset_serving_access(
            ctx=ctx,
            policy=self.policy,
            classification=row["classification"],
            transaction_metadata={"securityContract": row["security_contract"]},
            version_id=version,
        )
        return True


def tree_access(
    repository: DatasetRepository,
    transaction: TransactionContext,
    ctx: RequestContext,
    policy: DatasetClassificationPolicy,
    rows: Iterable[TransformRow],
    masked: frozenset[str],
) -> TreeAccess:
    """Keep authorization in the application. Re-read current evidence for each tree."""
    refs: set[str] = set()
    for row in rows:
        if row["tenant_id"] == ctx.tenant_id and row["language"] == "sql":
            refs.update(row["inputs"].values())
            refs.add(row["output_dataset_ref"])
    parts = [_dataset_ref_parts(ref) for ref in sorted(refs)]
    evidence: dict[str, DatasetAccessRow] = {}
    for start in range(0, len(parts), _BATCH_SIZE):
        for record in repository.list_access_rows(
            transaction=transaction, tenant_id=ctx.tenant_id, refs=parts[start : start + _BATCH_SIZE]
        ):
            key = f"{record['namespace']}.{record['name']}"
            if key not in refs or key in evidence:
                raise InvariantViolation("ambiguous dataset serving evidence")
            evidence[key] = record
    return TreeAccess(ctx, policy, frozenset(refs), evidence, masked)

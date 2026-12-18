"""Materialize immutable source references and validate them again for every reader."""

from __future__ import annotations

import re
from collections.abc import Iterable, Mapping

from foundry_lite.application.ports.code_repository import CodeCommitRow, CodeFileSnapshot
from foundry_lite.application.ports.transform_repository import TransformRow
from foundry_lite.application.ports.transform_source_store import TransformSourceWrite
from foundry_lite.application.primitives import INPUT_PATTERN, _dataset_ref_parts, _json_hash, _new_id
from foundry_lite.application.services.base import CoreService
from foundry_lite.application.services.code_commands import CodeSession, FileChange, changed_names
from foundry_lite.application.services.code_tree_access import TreeAccess, tree_access
from foundry_lite.application.services.dataset.registry import DatasetRegistryService
from foundry_lite.application.services.transform_revisions import read_sql, sql_revision
from foundry_lite.application.services.transform_sql_guards import (
    require_visible_sql,
    validate_sql_transform_uses_declared_inputs,
)
from foundry_lite.application.services.transform_workspace_service import SqlFile, TransformWorkspaceService
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import (
    ConflictDetected,
    InvariantViolation,
    NotFound,
    PermissionDenied,
    ValidationFailed,
)
from foundry_lite.domain.transform import normalize_transform_output_mode

type SourceTree = Mapping[str, CodeFileSnapshot]


class CodeSourceService(CoreService):
    """Freeze SQL definitions by content and recheck read access for every checkout."""

    required_dependencies = ("transform_repository", "transform_source_store", "policy", "dataset_repository")
    required_collaborators = ("transform_workspace_service", "dataset_registry_service")
    transform_workspace_service: TransformWorkspaceService
    dataset_registry_service: DatasetRegistryService

    def _evidence_scope(self, ctx: RequestContext) -> str:
        """Bind row counts and schema samples to the checking actor and their current data controls."""
        return _json_hash(
            {
                "tenant": ctx.tenant_id,
                "actor": ctx.actor_user_id,
                "roles": sorted(ctx.roles),
                "attrs": dict(ctx.user_attributes),
                "masked": sorted(self.policy.masked_column_names(ctx)),
                "application": ctx.application_id,
                "scopes": sorted(ctx.token_scopes),
            }
        )

    def _freeze(self, row: TransformRow, sql: str) -> CodeFileSnapshot:
        artifact = self.transform_source_store.write_source(
            TransformSourceWrite(
                tenant_id=row["tenant_id"], api_name=row["api_name"], language="sql", source_code=sql, is_immutable=True
            )
        )
        return CodeFileSnapshot(row={**row, "entrypoint": artifact.entrypoint}, revision=sql_revision(row, sql))

    def _copy_main(self, session: CodeSession) -> dict[str, CodeFileSnapshot]:
        return self._main_tree(session, should_freeze=True)

    def _main_tree(self, session: CodeSession, *, should_freeze: bool = False) -> dict[str, CodeFileSnapshot]:
        rows = self.transform_repository.list_transforms(transaction=session.conn, tenant_id=session.ctx.tenant_id)
        files: dict[str, CodeFileSnapshot] = {}
        access = self._read_access(session, rows)
        for row in rows:
            if row["language"] != "sql":
                continue
            try:
                access.require_published(session.ctx, row)
                sql = read_sql(row, self.transform_source_store)
                require_visible_sql(sql, access.masked)
            except (PermissionDenied, NotFound):
                continue
            if len(files) >= 500:
                raise ValidationFailed("repository exceeds 500 visible SQL files")
            files[row["api_name"]] = (
                self._freeze(row, sql) if should_freeze else CodeFileSnapshot(row=row, revision=sql_revision(row, sql))
            )
        return files

    def _tree_access(self, session: CodeSession, *trees: SourceTree) -> TreeAccess:
        rows = (snapshot["row"] for tree in trees for snapshot in tree.values())
        return self._read_access(session, rows)

    def _read_access(self, session: CodeSession, rows: Iterable[TransformRow]) -> TreeAccess:
        self.policy.require(session.ctx, "dataset:read")
        return tree_access(
            self.dataset_repository,
            session.conn,
            session.ctx,
            self.policy,
            rows,
            frozenset(self.policy.masked_column_names(session.ctx)),
        )

    def _visible_tree(
        self, session: CodeSession, head: CodeCommitRow, access: TreeAccess | None = None
    ) -> dict[str, CodeFileSnapshot]:
        """Share dataset lookups within this tree only. Verify each file's own contents."""
        files = head["files"]
        access = access or self._tree_access(session, files)
        visible: dict[str, CodeFileSnapshot] = {}
        for name, snapshot in files.items():
            try:
                self._accessible_source(session.ctx, snapshot, files, access=access)
            except (PermissionDenied, NotFound):
                continue
            visible[name] = snapshot
        return visible

    def _accessible_source(
        self,
        ctx: RequestContext,
        snapshot: CodeFileSnapshot,
        tree: SourceTree | None = None,
        trail: tuple[str, ...] = (),
        seen: set[str] | None = None,
        access: TreeAccess | None = None,
    ) -> str:
        """Validate current data access and source integrity, even for historical commits."""
        row = snapshot["row"]
        if row["tenant_id"] != ctx.tenant_id or row["language"] != "sql":
            raise NotFound("SQL file not found")
        self._require_inputs(ctx, row["inputs"], tree, trail, seen, access)
        self._active_dataset(ctx, row["output_dataset_ref"], access)
        sql = read_sql(row, self.transform_source_store)
        if sql_revision(row, sql) != snapshot["revision"]:
            raise InvariantViolation("SQL artifact integrity check failed")
        if access:
            require_visible_sql(sql, access.masked)
        else:
            self.transform_workspace_service._check_source(ctx, sql)
        return sql

    def _active_dataset(self, ctx: RequestContext, ref: str, access: TreeAccess | None) -> bool:
        if access is not None:
            return access.active(ctx, ref)
        if self.dataset_registry_service.find_dataset(ref, ctx=ctx) is None:
            return False
        self.dataset_registry_service.get_serving_version(ref, ctx=ctx)
        return True

    def _require_inputs(
        self,
        ctx: RequestContext,
        inputs: Mapping[str, str],
        tree: SourceTree | None = None,
        trail: tuple[str, ...] = (),
        seen: set[str] | None = None,
        access: TreeAccess | None = None,
    ) -> None:
        if len(inputs) > 100:
            raise ValidationFailed("too many SQL input dependencies")
        checked = seen if seen is not None else set()
        for ref in set(inputs.values()):
            if ref in checked:
                continue
            if not tree:
                self.dataset_registry_service.get_serving_version(ref, ctx=ctx)
                continue
            if self._active_dataset(ctx, ref, access):
                continue
            self._accessible_source(ctx, _producer(tree, ref, trail), tree, (*trail, ref), checked, access)
            checked.add(ref)

    def _prepare_file(self, session: CodeSession, head: CodeCommitRow, change: FileChange) -> CodeFileSnapshot:
        """Prepare an immutable source snapshot without publishing a transform or dataset."""
        name = change.api_name
        previous = head["files"].get(name)
        if previous:
            self._accessible_source(session.ctx, previous, head["files"])
        elif self._main_row(session, name):
            raise ConflictDetected("this file already exists on main")
        _validate_definition(change)
        self._require_inputs(session.ctx, change.inputs, head["files"])
        target = self.dataset_registry_service.find_dataset(change.output_dataset_ref, ctx=session.ctx)
        if target:
            self.dataset_registry_service.get_serving_version(change.output_dataset_ref, ctx=session.ctx)
        self.transform_workspace_service._check_source(session.ctx, change.sql)
        row = TransformRow(
            id=previous["row"]["id"] if previous else _new_id("tf"),
            tenant_id=session.ctx.tenant_id,
            api_name=name,
            language="sql",
            entrypoint="",
            mode=normalize_transform_output_mode(change.mode),
            inputs=change.inputs,
            output_dataset_ref=change.output_dataset_ref,
            checks=change.checks,
        )
        return self._freeze(row, change.sql)

    def _main_row(self, session: CodeSession, name: str) -> TransformRow | None:
        return self.transform_repository.transform_by_api_name(
            transaction=session.conn, tenant_id=session.ctx.tenant_id, api_name=name
        )

    def _main_matches(self, session: CodeSession, name: str, snapshot: CodeFileSnapshot | None) -> bool:
        """Detect a version conflict, including concurrent creation of an initially absent file."""
        current = self._main_row(session, name)
        if current is None or snapshot is None:
            return current is None and snapshot is None
        if current["language"] != "sql":
            return False
        self.transform_workspace_service._require_visible(session.ctx, current)
        return sql_revision(current, read_sql(current, self.transform_source_store)) == snapshot["revision"]

    def _stale_sources(self, session: CodeSession, base: CodeCommitRow, names: list[str]) -> list[str]:
        """Read current definitions together. Publication still locks and checks each current file."""
        rows = self.transform_repository.list_transforms(
            transaction=session.conn, tenant_id=session.ctx.tenant_id, api_names=names
        )
        by_name = {r["api_name"]: r for r in rows}
        access = self._read_access(session, rows)
        stale = []
        for name in names:
            snapshot = base["files"].get(name)
            row = by_name.get(name)
            if row is None and snapshot is None:
                continue
            if row is None or snapshot is None or row["language"] != "sql":
                stale.append(name)
                continue
            access.require_published(session.ctx, row)
            if sql_revision(row, read_sql(row, self.transform_source_store)) != snapshot["revision"]:
                stale.append(name)
        return stale

    def _validated_changes(
        self,
        session: CodeSession,
        base: CodeCommitRow,
        head: CodeCommitRow,
        *,
        allow_empty: bool = False,
        access: TreeAccess | None = None,
    ) -> list[str]:
        """Authorize both sides of the bounded diff before showing or applying it."""
        names = changed_names(base, head)
        if (not names and not allow_empty) or len(names) > 20:
            raise ValidationFailed("choose between 1 and 20 changed SQL files")
        for name in names:
            if name in base["files"]:
                self._accessible_source(session.ctx, base["files"][name], base["files"], access=access)
            self._accessible_source(session.ctx, head["files"][name], head["files"], access=access)
        return names

    def _file(self, ctx: RequestContext, snapshot: CodeFileSnapshot, tree: SourceTree) -> SqlFile:
        row = snapshot["row"]
        sql = self._accessible_source(ctx, snapshot, tree)
        return SqlFile(
            transformId=row["id"],
            apiName=row["api_name"],
            sql=sql,
            inputs=row["inputs"],
            outputDatasetRef=row["output_dataset_ref"],
            mode=row["mode"],
            checks=row["checks"],
            revision=snapshot["revision"],
            currentRevision=snapshot["revision"],
            runId=None,
            history=[],
        )


def _validate_definition(change: FileChange) -> None:
    if not re.fullmatch(r"[\w][\w.-]{0,127}", change.api_name):
        raise ValidationFailed("invalid SQL file name")
    if not change.sql.strip() or len(change.sql) > 50000 or len(change.inputs) > 12 or len(change.checks) > 50:
        raise ValidationFailed("invalid SQL file size, inputs or checks")
    if not set(INPUT_PATTERN.findall(change.sql)).issubset(change.inputs.values()):
        raise ValidationFailed("SQL contains undeclared inputs")
    if change.output_dataset_ref in change.inputs.values():
        raise ValidationFailed("output cannot also be an input")
    _dataset_ref_parts(change.output_dataset_ref)
    validate_sql_transform_uses_declared_inputs(change.sql)


def _producer(tree: SourceTree, ref: str, trail: tuple[str, ...]) -> CodeFileSnapshot:
    local = [f for f in tree.values() if f["row"]["output_dataset_ref"] == ref]
    if len(local) != 1:
        raise NotFound("input has no unique branch producer")
    if ref in trail or len(trail) >= 30:
        raise ValidationFailed("branch dependencies are cyclic or too deep")
    return local[0]

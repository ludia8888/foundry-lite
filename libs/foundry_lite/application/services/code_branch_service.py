"""Branch creation, atomic file commits, tags and pull-request heads for SQL repositories."""

from __future__ import annotations

from foundry_lite.application.ports.code_repository import (
    CodeBranchRow,
    CodeCommitRow,
    CodeFileSnapshot,
    CodePullRow,
    CodeTagRow,
)
from foundry_lite.application.primitives import _new_id
from foundry_lite.application.services.base import CoreService
from foundry_lite.application.services.code_commands import (
    BranchStart,
    CodeSession,
    CommandReceipt,
    FileChange,
    Head,
    Proposal,
    Tag,
    changed_names,
    message,
    require_name,
    result,
)
from foundry_lite.application.services.code_source_service import CodeSourceService
from foundry_lite.application.services.code_sync import reconcile, sync_plan
from foundry_lite.domain.errors import ConflictDetected, PermissionDenied, ValidationFailed


class CodeBranchService(CoreService):
    """Manage SQL branches and invalidate previous approvals on every new commit."""

    required_dependencies = ()
    required_collaborators = ("code_source_service",)
    code_source_service: CodeSourceService

    def _create(self, s: CodeSession, start: BranchStart, now: str) -> CommandReceipt:
        name = require_name(start.name)
        if s.repo.branch_by_name(transaction=s.conn, tenant_id=s.ctx.tenant_id, name=name):
            raise ConflictDetected("a branch already has that name")
        branch_id = _new_id("branch")
        base_files, edits = self._initial_files(s, start)
        base = _save_commit(s, branch_id, None, base_files, "main", now)
        head = base
        if edits is not None:
            title = ("Sync " if start.sync else "Fork ") + s.branch(str(start.from_branch_id))["name"]
            head = _save_commit(s, branch_id, base["id"], edits, title, now)
        row = CodeBranchRow(
            id=branch_id,
            tenant_id=s.ctx.tenant_id,
            name=name,
            base_commit_id=base["id"],
            head_commit_id=head["id"],
            owner_user_id=s.ctx.actor_user_id,
            status="open",
            created_at=now,
            updated_at=now,
        )
        s.repo.insert_branch(transaction=s.conn, record=row)
        return result(row, "synchronized" if start.sync else "created", branch_id, row["status"], now)

    def _initial_files(
        self, s: CodeSession, start: BranchStart
    ) -> tuple[dict[str, CodeFileSnapshot], dict[str, CodeFileSnapshot] | None]:
        if not start.from_branch_id:
            if start.from_commit_id or start.sync:
                raise ValidationFailed("a source branch must be specified")
            return self.code_source_service._copy_main(s), None
        source = s.branch(start.from_branch_id)
        if source["head_commit_id"] != start.from_commit_id:
            raise ConflictDetected("the source branch moved before it could be copied")
        parent = s.read_commit(source["id"], source["head_commit_id"])
        ancestor = s.read_commit(source["id"], source["base_commit_id"])
        for tree in (parent["files"], ancestor["files"]):
            for file in tree.values():
                self.code_source_service._accessible_source(s.ctx, file, tree)
        if not start.sync:
            return ancestor["files"], parent["files"]
        s.require_head(Head(source["id"], parent["id"]))
        main = self.code_source_service._copy_main(s)
        plan = sync_plan(ancestor, parent, main)
        files = reconcile(plan, parent, main, start.sync)
        for file in files.values():
            self.code_source_service._accessible_source(s.ctx, file, files)
        return main, files

    def _commit(self, s: CodeSession, head: Head, change: FileChange, now: str) -> CommandReceipt:
        before = s.require_head(head)
        current = s.read_commit(head.branch_id, head.expected_commit)
        file = self.code_source_service._prepare_file(s, current, change)
        if current["files"].get(change.api_name) == file:
            raise ConflictDetected("there are no changes in this file")
        files = {**current["files"], change.api_name: file}
        self.code_source_service._accessible_source(s.ctx, file, files)
        if len(files) > 500:
            raise ValidationFailed("repository exceeds 500 SQL files")
        saved = _save_commit(s, head.branch_id, head.expected_commit, files, message(change.message, 500), now)
        base = s.read_commit(head.branch_id, before["base_commit_id"])
        if len(changed_names(base, saved)) > 20:
            raise ValidationFailed("a branch can change at most 20 SQL files")
        after: CodeBranchRow = {**before, "head_commit_id": saved["id"], "updated_at": now}
        s.replace_branch(before, after)
        pull = s.active_pull(head.branch_id)
        if pull:
            s.replace_pull(
                pull,
                {**pull, "head_commit_id": saved["id"], "status": "open", "reviewer_user_id": None, "updated_at": now},
            )
        return result(after, "committed", saved["id"], "open", now)

    def _tag(self, s: CodeSession, head: Head, tag: Tag, now: str) -> CommandReceipt:
        branch = s.branch(head.branch_id)
        if branch["owner_user_id"] != s.ctx.actor_user_id and not s.ctx.has_role("admin"):
            raise PermissionDenied("only the branch owner can tag this code")
        if branch["head_commit_id"] != head.expected_commit:
            raise ConflictDetected("branch changed before tagging")
        target = s.read_commit(head.branch_id, tag.commit_id or head.expected_commit)
        for snapshot in target["files"].values():
            self.code_source_service._accessible_source(s.ctx, snapshot, target["files"])
        name = require_name(tag.name)
        if s.repo.tag_by_name(transaction=s.conn, tenant_id=s.ctx.tenant_id, name=name):
            raise ConflictDetected("tags are immutable, choose a different name")
        row = CodeTagRow(
            id=_new_id("tag"),
            tenant_id=s.ctx.tenant_id,
            branch_id=head.branch_id,
            commit_id=target["id"],
            author_user_id=s.ctx.actor_user_id,
            name=name,
            message=message(tag.message, allow_empty=True),
            created_at=now,
        )
        s.repo.insert_tag(transaction=s.conn, record=row)
        return {**result(branch, "tagged", row["id"], "tagged", now), "commitId": target["id"]}

    def _propose(self, s: CodeSession, head: Head, proposal: Proposal, now: str) -> CommandReceipt:
        branch = s.require_head(head)
        if s.active_pull(head.branch_id):
            raise ConflictDetected("this branch already has a pull request")
        base = s.read_commit(head.branch_id, branch["base_commit_id"])
        current = s.read_commit(head.branch_id, head.expected_commit)
        self.code_source_service._validated_changes(s, base, current)
        row = CodePullRow(
            id=_new_id("pull"),
            tenant_id=s.ctx.tenant_id,
            branch_id=head.branch_id,
            head_commit_id=head.expected_commit,
            title=message(proposal.title, 200),
            description=message(proposal.description, allow_empty=True),
            author_user_id=s.ctx.actor_user_id,
            reviewer_user_id=None,
            status="open",
            created_at=now,
            updated_at=now,
        )
        s.repo.insert_pull(transaction=s.conn, record=row)
        return result(branch, "proposed", row["id"], "open", now)

    def _close(self, s: CodeSession, head: Head, now: str) -> CommandReceipt:
        before = s.require_head(head)
        if s.active_pull(head.branch_id):
            raise ConflictDetected("close the pull request before archiving a branch")
        after: CodeBranchRow = {**before, "status": "archived", "updated_at": now}
        s.replace_branch(before, after)
        return result(after, "archived", after["id"], "archived", now)


def _save_commit(
    s: CodeSession, branch_id: str, parent: str | None, files: dict[str, CodeFileSnapshot], title: str, now: str
) -> CodeCommitRow:
    """Persist a complete tree of source references in the ongoing transaction."""
    row = CodeCommitRow(
        id=_new_id("commit"),
        tenant_id=s.ctx.tenant_id,
        branch_id=branch_id,
        parent_id=parent,
        author_user_id=s.ctx.actor_user_id,
        message=title,
        files=files,
        created_at=now,
    )
    s.repo.insert_commit(transaction=s.conn, record=row)
    return row

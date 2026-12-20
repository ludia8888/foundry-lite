"""Browse code workspaces without exposing source paths, inaccessible files or raw rows."""

from __future__ import annotations

from foundry_lite.application.ports.code_repository import (
    CodeBranchRow,
    CodeCheckRow,
    CodeCommitRow,
    CodeEventRow,
    CodePullRow,
)
from foundry_lite.application.services.base import CoreService
from foundry_lite.application.services.code_commands import OPEN_PULL_STATES, CodeSession, Head, changed_names
from foundry_lite.application.services.code_source_service import CodeSourceService
from foundry_lite.application.services.code_sync import sync_plan
from foundry_lite.application.services.transform_workspace_service import SqlFile, TransformWorkspaceService
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import NotFound, PermissionDenied

type Payload = dict[str, object]


def event_payload(row: CodeEventRow) -> Payload:
    """Expose review text with commit and file coordinates, never internal storage details."""
    return {
        "id": row["id"],
        "kind": row["kind"],
        "actor": row["actor_user_id"],
        "commitId": row["commit_id"],
        "message": row["message"],
        "apiName": row["api_name"],
        "line": row["line_number"],
        "createdAt": row["created_at"],
    }


def branch_payload(row: CodeBranchRow) -> Payload:
    return {
        "id": row["id"],
        "name": row["name"],
        "owner": row["owner_user_id"],
        "baseCommitId": row["base_commit_id"],
        "commitId": row["head_commit_id"],
        "status": row["status"],
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
    }


def commit_payload(row: CodeCommitRow) -> Payload:
    return {
        "id": row["id"],
        "message": row["message"],
        "author": row["author_user_id"],
        "createdAt": row["created_at"],
        "parentId": row["parent_id"],
    }


def pull_payload(row: CodePullRow) -> Payload:
    return {
        "id": row["id"],
        "branchId": row["branch_id"],
        "commitId": row["head_commit_id"],
        "author": row["author_user_id"],
        "reviewer": row["reviewer_user_id"],
        "title": row["title"],
        "description": row["description"],
        "status": row["status"],
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
    }


def check_payload(row: CodeCheckRow) -> Payload:
    return {
        "id": row["id"],
        "commitId": row["commit_id"],
        "status": row["status"],
        "actor": row["actor_user_id"],
        "createdAt": row["created_at"],
    }


class CodeReader(CoreService):
    """Read side for the SQL workspace. All results are scoped to the authenticated actor."""

    required_dependencies = ("engine", "policy", "code_repository")
    required_collaborators = ("code_source_service", "transform_workspace_service")
    code_source_service: CodeSourceService
    transform_workspace_service: TransformWorkspaceService

    def list_code_repository(self, *, ctx: RequestContext) -> Payload:
        """List at most 200 recent entries per collection with an explicit truncation flag."""
        self.transform_workspace_service._access(ctx)
        with self.engine.begin() as conn:
            repo = self.code_repository
            branches = repo.list_branches(transaction=conn, tenant_id=ctx.tenant_id, limit=201)
            pulls = repo.list_pull_requests(transaction=conn, tenant_id=ctx.tenant_id, limit=201)
            tags = repo.list_tags(transaction=conn, tenant_id=ctx.tenant_id, limit=201)
            checks = {
                row["branch_id"]: row
                for row in repo.latest_checks(
                    transaction=conn, tenant_id=ctx.tenant_id, branch_ids=[b["id"] for b in branches[:200]]
                )
            }
            return {
                "actor": ctx.actor_user_id,
                "canBuild": self.policy.decide(ctx, "dataset:write").allowed,
                "canReview": self.policy.decide(ctx, "pipeline:review").allowed,
                "canMerge": self.policy.decide(ctx, "pipeline:deploy").allowed,
                "canEdit": self.policy.decide(ctx, "pipeline:write").allowed,
                "branches": [self._summary(branch, checks.get(branch["id"])) for branch in branches[:200]],
                "pullRequests": [pull_payload(p) for p in pulls[:200]],
                "tags": [
                    {
                        "id": t["id"],
                        "name": t["name"],
                        "branchId": t["branch_id"],
                        "commitId": t["commit_id"],
                        "message": t["message"],
                        "author": t["author_user_id"],
                        "createdAt": t["created_at"],
                    }
                    for t in tags[:200]
                ],
                "isLimited": max(len(branches), len(pulls), len(tags)) > 200,
            }

    def _summary(self, branch: CodeBranchRow, latest: CodeCheckRow | None) -> Payload:
        """Ignore obsolete checks when reporting readiness of a branch."""
        if latest and latest["commit_id"] != branch["head_commit_id"]:
            latest = None
        return {**branch_payload(branch), "check": check_payload(latest) if latest else None}

    def get_code_branch(
        self, branch_id: str, *, ctx: RequestContext, commit_id: str | None = None, include_sync: bool = False
    ) -> Payload:
        """Read the chosen tree with its bounded commit history and authorized checks."""
        self.transform_workspace_service._access(ctx)
        with self.engine.begin() as conn:
            session = CodeSession(self.code_repository, conn, ctx)
            branch = session.branch(branch_id)
            selected = session.read_commit(branch_id, commit_id or branch["head_commit_id"])
            base = session.read_commit(branch_id, branch["base_commit_id"])
            history = session.repo.list_commits(
                transaction=conn, tenant_id=ctx.tenant_id, branch_id=branch_id, limit=50
            )
            checks = session.repo.list_branch_checks(
                transaction=conn, tenant_id=ctx.tenant_id, branch_id=branch_id, limit=30
            )
            files = self._files(session, selected)
            visible = {str(f["apiName"]) for f in files}
            return {
                "sync": self._sync_preview(session, base, selected) if include_sync else None,
                "branch": branch_payload(branch),
                "commit": commit_payload(selected),
                "files": files,
                "changed": [n for n in changed_names(base, selected) if n in visible],
                "checks": [self._check(session, c, selected["id"], visible) for c in checks],
                "commits": [commit_payload(c) for c in history],
                "canEdit": not commit_id and self._can_edit_branch(ctx, branch),
            }

    def _can_edit_branch(self, ctx: RequestContext, branch: CodeBranchRow) -> bool:
        return (
            branch["owner_user_id"] == ctx.actor_user_id
            and branch["status"] == "open"
            and self.policy.decide(ctx, "pipeline:write").allowed
        )

    def _sync_preview(self, session: CodeSession, base: CodeCommitRow, head: CodeCommitRow) -> Payload:
        """Compare a visible head to main without freezing sources or changing a branch."""
        self.policy.require(session.ctx, "pipeline:write")
        session.require_head(Head(head["branch_id"], head["id"]))
        sources = self.code_source_service
        sources._validated_changes(session, base, head, allow_empty=True)
        main = sources._main_tree(session)
        plan = sync_plan(base, head, main)
        return {
            "expectedMain": plan.revision,
            "incoming": plan.incoming,
            "local": plan.local,
            "conflicts": [
                {
                    "apiName": name,
                    "main": sources._file(session.ctx, main[name], main),
                    "branch": sources._file(session.ctx, head["files"][name], head["files"]),
                    "base": sources._file(session.ctx, base["files"][name], base["files"])
                    if name in base["files"]
                    else None,
                }
                for name in plan.conflicts
            ],
        }

    def _files(self, session: CodeSession, commit: CodeCommitRow) -> list[Payload]:
        """Hide inaccessible SQL files without exposing their names or counts."""
        tree = self.code_source_service._visible_tree(session, commit)
        return [
            {
                "apiName": name,
                "revision": snapshot["revision"],
                "outputDatasetRef": snapshot["row"]["output_dataset_ref"],
            }
            for name, snapshot in sorted(tree.items())
        ]

    def _check(self, session: CodeSession, row: CodeCheckRow, selected_id: str, visible: set[str]) -> Payload:
        """Never infer visibility of a historical version from a different commit."""
        commit = None if row["commit_id"] == selected_id else session.read_commit(row["branch_id"], row["commit_id"])
        scope = self.code_source_service._evidence_scope(session.ctx)
        evidence = []
        for item in row["evidence"]:
            name = str(item["apiName"])
            if commit is None:
                if name not in visible:
                    continue
            else:
                try:
                    self.code_source_service._accessible_source(session.ctx, commit["files"][name], commit["files"])
                except (NotFound, PermissionDenied):
                    continue
            if item.get("visibility") == scope:
                evidence.append({k: v for k, v in item.items() if k != "visibility"})
            else:
                evidence.append({k: item[k] for k in ("apiName", "outputDatasetRef", "revision", "status")})
        return {**check_payload(row), "evidence": evidence}

    def get_code_file(
        self, branch_id: str, api_name: str, *, ctx: RequestContext, commit_id: str | None = None
    ) -> SqlFile:
        """Open a file from the selected branch and verify its bytes against the stored revision."""
        self.transform_workspace_service._access(ctx)
        with self.engine.begin() as conn:
            session = CodeSession(self.code_repository, conn, ctx)
            branch = session.branch(branch_id)
            selected = session.read_commit(branch_id, commit_id or branch["head_commit_id"])
            file = selected["files"].get(api_name)
            if not file:
                raise NotFound("file not found on this branch")
        return self.code_source_service._file(ctx, file, selected["files"])

    def get_code_review(self, pull_id: str, *, ctx: RequestContext) -> Payload:
        """Read the reviewed commit and annotate active changes that conflict with main."""
        self.transform_workspace_service._access(ctx)
        with self.engine.begin() as conn:
            session = CodeSession(self.code_repository, conn, ctx)
            pull = session.pull(pull_id)
            branch = session.branch(pull["branch_id"])
            checks = session.repo.list_branch_checks(
                transaction=conn, tenant_id=ctx.tenant_id, branch_id=branch["id"], limit=1
            )
            base = session.read_commit(branch["id"], branch["base_commit_id"])
            head = session.read_commit(branch["id"], pull["head_commit_id"])
            names = self.code_source_service._validated_changes(session, base, head, allow_empty=True)
            events = session.repo.list_review_events(
                transaction=conn, tenant_id=ctx.tenant_id, pull_id=pull_id, limit=200
            )
            files = [
                self._diff(
                    session,
                    name,
                    base,
                    head,
                    is_active=pull["status"] in OPEN_PULL_STATES,
                )
                for name in names
            ]
            return {
                "pullRequest": pull_payload(pull),
                "branch": self._summary(branch, checks[0] if checks else None),
                "files": files,
                "events": [event_payload(e) for e in events],
            }

    def _diff(
        self,
        session: CodeSession,
        name: str,
        base: CodeCommitRow,
        head: CodeCommitRow,
        *,
        is_active: bool,
    ) -> Payload:
        before = base["files"].get(name)
        return {
            "apiName": name,
            "before": self.code_source_service._file(session.ctx, before, base["files"]) if before else None,
            "after": self.code_source_service._file(session.ctx, head["files"][name], head["files"]),
            "isStale": is_active and not self.code_source_service._main_matches(session, name, before),
        }

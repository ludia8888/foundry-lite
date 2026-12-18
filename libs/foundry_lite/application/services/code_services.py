"""Composition of SQL repository services independent of transform execution."""

from __future__ import annotations

from dataclasses import dataclass

from foundry_lite.application.dependencies import CoreDependencies
from foundry_lite.application.services.base import CoreService, build_service
from foundry_lite.application.services.code_branch_service import CodeBranchService
from foundry_lite.application.services.code_build_service import CodeBuildService
from foundry_lite.application.services.code_check_service import CodeCheckService
from foundry_lite.application.services.code_command_service import CodeCommandService
from foundry_lite.application.services.code_reader import CodeReader
from foundry_lite.application.services.code_review_service import CodeReviewService
from foundry_lite.application.services.code_source_service import CodeSourceService


@dataclass(frozen=True)
class CodeServices:
    """Wire SQL source visibility, branches, queries, checks and reviews together."""

    source: CodeSourceService
    branch: CodeBranchService
    review: CodeReviewService
    build: CodeBuildService
    check: CodeCheckService
    command: CodeCommandService
    reader: CodeReader

    @classmethod
    def create(cls, dependencies: CoreDependencies) -> CodeServices:
        return cls(
            source=build_service(CodeSourceService, dependencies),
            branch=build_service(CodeBranchService, dependencies),
            review=build_service(CodeReviewService, dependencies),
            build=build_service(CodeBuildService, dependencies),
            check=build_service(CodeCheckService, dependencies),
            command=build_service(CodeCommandService, dependencies),
            reader=build_service(CodeReader, dependencies),
        )

    def items(self) -> tuple[CoreService, ...]:
        return (
            self.source,
            self.branch,
            self.review,
            self.build,
            self.check,
            self.command,
            self.reader,
        )

"""Public projections for SQL build evidence, without filesystem handles or private source."""

from __future__ import annotations

from foundry_lite.application.ports.code_repository import BuildOutput, CodeBranchRow, CodeBuildRow, CodeCommitRow
from foundry_lite.application.ports.compute_adapter import (
    ComputeAdapter,
    DatasetExplorationQuery,
    DatasetExplorationResult,
)
from foundry_lite.application.ports.dataset_storage import DatasetStorageAdapter
from foundry_lite.application.services.code_build_artifacts import read_output
from foundry_lite.application.services.code_build_plans import ImpactPlan
from foundry_lite.application.services.dataset.exploration import build_exploration_plan
from foundry_lite.domain.errors import NotFound

type Payload = dict[str, object]


def build_summary(row: CodeBuildRow) -> Payload:
    """The history list exposes identity and outcome only."""
    return {
        "id": row["id"],
        "branchId": row["branch_id"],
        "commitId": row["commit_id"],
        "baseCommitId": row["base_commit_id"],
        "actor": row["actor_user_id"],
        "requestId": row["request_id"],
        "status": row["status"],
        "startedAt": row["started_at"],
        "finishedAt": row["finished_at"],
    }


def build_view(row: CodeBuildRow, branch: CodeBranchRow, changed_inputs: list[str]) -> Payload:
    """Compare outputs by producing file. A renamed output still has a baseline."""
    outputs = []
    for output in row["outputs"]:
        allowed = {
            key: value for key, value in output.items() if key not in {"manifestUri", "datasetId", "contentHash"}
        }
        outputs.append(allowed)
    return {
        **build_summary(row),
        "outputs": outputs,
        "inputs": row["inputs"],
        "selected": row["selected"],
        "failure": row["failure"],
        "changedInputs": changed_inputs,
        "isCurrentCommit": row["commit_id"] == branch["head_commit_id"],
    }


def impact_view(
    head: CodeCommitRow, base: CodeCommitRow, plan: ImpactPlan, stale: list[str], history: list[CodeBuildRow]
) -> Payload:
    """Separate downstream candidates from changed code for the initial review selection."""
    nodes = []
    for name in [*plan.direct, *plan.derived]:
        original = base["files"].get(name)
        snapshot = head["files"][name]
        row = snapshot["row"]
        nodes.append(
            {
                "apiName": name,
                "baseDatasetRef": original["row"]["output_dataset_ref"] if original else None,
                "baseInputs": sorted(set(original["row"]["inputs"].values())) if original else [],
                "datasetRef": row["output_dataset_ref"],
                "inputs": sorted(set(row["inputs"].values())),
                "revision": snapshot["revision"],
                "isDirect": name in plan.direct,
                "isStale": name in stale,
                "mode": row["mode"],
                "checks": [str(c.get("type", "")) for c in row["checks"]],
            }
        )
    return {
        "branchId": head["branch_id"],
        "commitId": head["id"],
        "nodes": nodes,
        "builds": [build_summary(row) for row in history],
    }


def explore_build_output(
    storage: DatasetStorageAdapter,
    compute: ComputeAdapter,
    build: CodeBuildRow,
    version_id: str,
    query: DatasetExplorationQuery,
) -> DatasetExplorationResult:
    """Share the same typed filters, sorting and profiles as Dataset Preview."""
    output = next((o for o in build["outputs"] if o["versionId"] == version_id), None)
    if not output or build["status"] != "passed":
        raise NotFound("no output for this build version")
    schema = {"columns": [{"name": name, "type": kind} for name, kind in output["columns"].items()]}
    plan = build_exploration_plan(query, schema, {}, set())
    page = compute.explore_parquet(read_output(storage, output).paths, plan)
    return {**page, "versionId": version_id, "datasetRef": output["datasetRef"]}


def check_evidence(build: CodeBuildRow, head: CodeCommitRow, names: list[str], scope: str) -> list[Payload]:
    """Full builds can certify a branch, including dependent SQL files absent on main."""
    inputs = [
        {
            "datasetRef": ref,
            "versionId": item["versionId"],
            "rowCount": item["rowCount"],
            "sampledRows": item["rowCount"],
        }
        for ref, item in build["inputs"].items()
    ]
    return [
        {
            "apiName": name,
            "revision": head["files"][name]["revision"],
            "status": build["status"],
            "outputDatasetRef": head["files"][name]["row"]["output_dataset_ref"],
            "buildId": build["id"],
            "inputs": inputs,
            "visibility": scope,
        }
        for name in names
    ]


def validate_column_names(output: BuildOutput, masked: set[str]) -> bool:
    """Detect known protected outputs including case-only renames."""
    return not any(name.casefold() in masked for name in output["columns"])

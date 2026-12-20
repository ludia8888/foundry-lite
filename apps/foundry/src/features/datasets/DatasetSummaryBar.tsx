import { GitBranch, RefreshCw, Table2 } from "lucide-react";
import { Link } from "react-router";
import { StatusPill } from "@/components/shared/StatusPill";
import { Button } from "@/components/ui/button";
import { DatasetBuildButton } from "./DatasetBuildButton";
import {
  formatByteSize,
  formatRowCount,
  formatTimestamp,
} from "./dataset-schema";
import type { DatasetExplorerState } from "./use-dataset-explorer";

interface Props {
  explorer: DatasetExplorerState;
  datasetRef: string;
  onSelectVersion: (version: string) => void;
}

export function DatasetSummaryBar({
  explorer,
  datasetRef,
  onSelectVersion,
}: Props) {
  const {
    selectedDataset: dataset,
    inspectedVersion: version,
    versions,
  } = explorer;
  const historical = version && version.id !== explorer.latestVersion?.id;
  return (
    <div className="flex min-h-10 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b px-3 py-1.5 text-xs">
      <span className="flex min-w-0 items-center gap-1.5">
        <Table2 className="size-4 shrink-0 text-primary" />
        <strong className="max-w-60 truncate text-sm">
          {dataset?.name ?? datasetRef}
        </strong>
        {dataset && (
          <StatusPill
            intent={dataset.status === "active" ? "success" : "neutral"}
          >
            {dataset.status}
          </StatusPill>
        )}
      </span>
      {version && (
        <>
          <span className="flex items-center gap-1 text-muted-foreground">
            <GitBranch className="size-3.5" />
            {version.branch}
          </span>
          <select
            aria-label="저장된 버전 선택"
            className="h-7 max-w-52 rounded border bg-card px-1.5 text-xs"
            value={version.id}
            onChange={(event) => onSelectVersion(event.target.value)}
          >
            {[...versions]
              .sort((a, b) => b.version_number - a.version_number)
              .map((v) => (
                <option key={v.id} value={v.id}>
                  v{v.version_number} · {formatTimestamp(v.created_at)}{" "}
                  {v.id === explorer.latestVersion?.id ? "(최신)" : ""}
                </option>
              ))}
          </select>
          {historical && (
            <button
              type="button"
              className="text-primary hover:underline"
              onClick={() => onSelectVersion("")}
            >
              최신으로 돌아가기
            </button>
          )}
          <span className="text-muted-foreground">
            {formatRowCount(explorer.rowCount)}행 ·{" "}
            {formatByteSize(explorer.byteSize)} · schema_v
            {version.schema_version}
          </span>
        </>
      )}
      <div className="ml-auto flex items-center gap-1.5">
        <button
          className="rounded p-1.5 hover:bg-secondary"
          type="button"
          aria-label="데이터셋 새로고침"
          disabled={explorer.isRefreshing}
          onClick={() => void explorer.reload()}
        >
          <RefreshCw
            className={
              explorer.isRefreshing ? "size-3.5 animate-spin" : "size-3.5"
            }
          />
        </button>
        <Button size="sm" variant="outline" asChild>
          <Link
            to={
              "/lineage?" +
              new URLSearchParams({
                ref: datasetRef,
                ...(version ? { versionId: version.id } : {}),
              })
            }
          >
            <GitBranch />
            Data Lineage
          </Link>
        </Button>
        {!historical && (
          <DatasetBuildButton
            datasetRef={datasetRef}
            lineage={explorer.lineage}
            onBuildComplete={() => {
              onSelectVersion("");
              void explorer.reload();
            }}
          />
        )}
      </div>
    </div>
  );
}

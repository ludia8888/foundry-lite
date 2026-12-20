import {
  Columns3,
  GitBranch,
  GitCompareArrows,
  History,
  ShieldCheck,
  Table2,
  SquareTerminal,
} from "lucide-react";
import { lazy, useState } from "react";
import { ErrorState } from "@/components/shared/ErrorState";
import { LoadingState } from "@/components/shared/LoadingState";
import { cn } from "@/lib/utils";
import { DatasetPreviewTable } from "./DatasetPreviewTable";
import { DatasetSummaryBar } from "./DatasetSummaryBar";
import { DatasetComparison } from "./DatasetComparison";
import { LineagePanel } from "./LineagePanel";
import { QualityPanel } from "./QualityPanel";
import { SchemaPanel } from "./SchemaPanel";
import { VersionHistoryPanel } from "./VersionHistoryPanel";
import { parsePrimaryKey, parseSchemaColumns } from "./dataset-schema";
import type { DatasetExplorerState } from "./use-dataset-explorer";

const SqlConsole = lazy(() =>
  import("@/features/sql-studio/SqlConsole").then((m) => ({
    default: m.SqlConsole,
  })),
);

const tabs = [
  { id: "preview", label: "미리보기", icon: Table2 },
  { id: "versions", label: "버전", icon: History },
  { id: "details", label: "상세 정보", icon: Columns3 },
  { id: "quality", label: "품질", icon: ShieldCheck },
  { id: "compare", label: "비교", icon: GitCompareArrows },
  { id: "lineage", label: "리니지", icon: GitBranch },
] as const;

interface DatasetDetailProps {
  explorer: DatasetExplorerState;
  namespace: string;
  name: string;
  onSelectVersion: (versionId: string) => void;
}

export function DatasetDetail({
  explorer,
  namespace,
  name,
  onSelectVersion,
}: DatasetDetailProps) {
  const [tab, setTab] = useState<(typeof tabs)[number]["id"]>("preview");
  const [sqlOpen, setSqlOpen] = useState(false);
  const [opened, setOpened] = useState(false);
  const datasetRef = namespace + "." + name;
  if (explorer.isLoading && !explorer.hasInspection)
    return <LoadingState rowCount={8} className="p-4" />;
  if (explorer.error)
    return (
      <div className="space-y-3 p-4">
        <ErrorState error={explorer.error} onRetry={explorer.reload} />
        <button
          type="button"
          className="text-sm text-primary hover:underline"
          onClick={() => onSelectVersion("")}
        >
          최신 버전 열기
        </button>
      </div>
    );
  const selectVersion = (version: string) => {
    onSelectVersion(version);
    setTab("preview");
  };
  return (
    <div className="flex h-full min-h-0 flex-col bg-card">
      <DatasetSummaryBar
        explorer={explorer}
        datasetRef={datasetRef}
        onSelectVersion={selectVersion}
      />
      <div className="flex shrink-0 items-center overflow-x-auto border-b">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={tab === item.id}
            className={cn(
              "flex h-9 shrink-0 items-center gap-1.5 border-b-2 px-3 text-xs font-medium hover:bg-secondary",
              tab === item.id
                ? "border-primary text-primary"
                : "border-transparent text-muted-foreground",
            )}
            onClick={() => setTab(item.id)}
          >
            <item.icon className="size-3.5" />
            {item.label}
          </button>
        ))}
        <button
          type="button"
          className={cn(
            "ml-auto mr-2 flex h-7 shrink-0 items-center gap-1 rounded-sm border px-2 text-xs hover:bg-secondary",
            sqlOpen && "border-primary/30 bg-primary/10 text-primary",
          )}
          disabled={!explorer.inspectedVersion}
          aria-pressed={sqlOpen}
          onClick={() => {
            setOpened(true);
            setSqlOpen(!sqlOpen);
          }}
        >
          <SquareTerminal size={14} />
          SQL 콘솔
        </button>
      </div>
      <div className={cn("min-h-0 flex-1", tab !== "preview" && "hidden")}>
        <DatasetPreviewTable
          key={explorer.inspectedVersion?.id}
          explorer={explorer}
        />
      </div>
      {tab !== "preview" && (
        <div className="min-h-0 flex-1 overflow-auto bg-background p-3">
          {tab === "versions" && (
            <VersionHistoryPanel
              versions={explorer.versions}
              inspectedVersionId={explorer.inspectedVersion?.id ?? null}
              onSelectVersion={selectVersion}
            />
          )}
          {tab === "quality" && (
            <>
              <p className="mb-2 text-xs text-muted-foreground">
                데이터셋의 최신 품질 검사 결과를 표시합니다.
              </p>
              <QualityPanel
                namespace={namespace}
                name={name}
                qualitySummary={explorer.qualitySummary}
              />
            </>
          )}
          {tab === "details" && (
            <div className="grid gap-3 lg:grid-cols-[minmax(280px,1fr)_2fr]">
              <SchemaPanel
                columns={parseSchemaColumns(explorer.schema)}
                primaryKey={parsePrimaryKey(explorer.schema)}
                manifest={explorer.manifest}
              />
              <div className="min-w-0 overflow-auto rounded border bg-card">
                <h3 className="border-b px-3 py-2 text-xs font-semibold">
                  파일 · {explorer.manifestFiles.length}개
                </h3>
                {explorer.manifestFiles.map((file) => (
                  <div
                    key={file.uri}
                    className="space-y-1 border-b p-3 text-xs"
                  >
                    <strong className="break-all">
                      {file.uri.split("/").pop()}
                    </strong>
                    <div>
                      {file.format} · {file.row_count.toLocaleString()}행 ·{" "}
                      {file.byte_size.toLocaleString()} bytes
                    </div>
                    <p className="font-mono text-[11px] break-all text-muted-foreground">
                      {file.content_hash}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
          {tab === "compare" && <DatasetComparison explorer={explorer} />}
          {tab === "lineage" && (
            <LineagePanel
              lineage={explorer.lineage}
              datasetRef={datasetRef}
              versionId={explorer.inspectedVersion?.id}
            />
          )}
        </div>
      )}
      {opened && explorer.inspectedVersion && (
        <div className={cn("h-[46%] min-h-40 shrink-0", !sqlOpen && "hidden")}>
          <SqlConsole
            key={datasetRef + explorer.inspectedVersion.id}
            source={datasetRef}
            version={explorer.inspectedVersion.id}
            onClose={() => setSqlOpen(false)}
          />
        </div>
      )}
    </div>
  );
}

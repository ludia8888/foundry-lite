import type { TransformRunResult } from "@foundry-lite/sdk";
import {
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  Database,
  Loader2,
  RotateCw,
  Table2,
} from "lucide-react";
import { Link } from "react-router";

import { ErrorState } from "@/components/shared/ErrorState";
import { StatusPill } from "@/components/shared/StatusPill";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { CodeTabs } from "../use-code-tabs";

import { datasetPreviewHref } from "../code-model";
import type { CodeRepositoryState } from "../use-code-repository";

export function ExecutionPanel({
  code,
  tabs,
  canRun,
}: {
  code: CodeRepositoryState;
  tabs: CodeTabs;
  canRun: boolean;
}) {
  const { submit, loadOutputPreview, outputPreview } = code;
  const { run } = submit;
  const conflict = submit.error?.code === "CONFLICT";
  return (
    <div className="h-full overflow-auto bg-card">
      <div className="flex min-h-8 flex-wrap items-center gap-3 border-b bg-muted/25 px-3 py-1 font-mono text-[11px] text-muted-foreground">
        <strong className="font-sans text-foreground">
          {tabs.current.draft.apiName}.sql
        </strong>
        {submit.requestId && <span>request_id={submit.requestId}</span>}
        {submit.revision && (
          <span>revision={submit.revision.slice(0, 14)}</span>
        )}
      </div>
      <div className="grid min-w-0 grid-cols-1 items-start gap-3 p-3 lg:grid-cols-[minmax(320px,440px)_minmax(280px,1fr)]">
        <div className="min-w-0 space-y-2">
          {submit.isRunning && (
            <div className="flex items-center gap-2 p-2">
              <Loader2 size={15} className="animate-spin" />
              {submit.phase === "running" ? "빌드 중…" : "SQL 저장 중…"}
            </div>
          )}
          {submit.phase === "idle" && (
            <p className="text-muted-foreground">
              빌드를 실행하면 이곳에서 생성된 데이터셋과 버전을 확인할 수
              있습니다.
            </p>
          )}
          {submit.phase === "saved" && (
            <p className="flex items-center gap-2 text-success">
              <CheckCircle2 size={15} />
              SQL 저장됨 · 데이터셋 버전은 유지됩니다.
            </p>
          )}
          {submit.error && (
            <>
              <ErrorState error={submit.error} />
              {conflict ? (
                <>
                  <p>
                    같은 이름의 파일이 있거나 다른 사용자가 먼저 저장했습니다.
                    지금 쓰던 코드는 탭에 남아 있습니다.
                  </p>
                  <div className="flex gap-1">
                    <button
                      className="ide-action border"
                      onClick={() =>
                        void tabs.open(
                          tabs.current.draft.apiName,
                          undefined,
                          true,
                        )
                      }
                    >
                      최신 파일 열기
                    </button>
                    <button
                      className="ide-action border"
                      onClick={() => tabs.create(tabs.current.draft)}
                    >
                      사본 만들기
                    </button>
                  </div>
                </>
              ) : (
                <button
                  className="ide-action border"
                  disabled={!canRun}
                  onClick={() => void code.persist(true)}
                >
                  다시 빌드
                </button>
              )}
            </>
          )}
          {run && (
            <RunEvidence
              run={run}
              onPreview={() => void loadOutputPreview.execute(run)}
              isPreviewLoading={loadOutputPreview.isRunning}
            />
          )}
          {code.reloadError != null && <ErrorState error={code.reloadError} />}
        </div>
        <div className="min-w-0 space-y-2">
          {outputPreview && (
            <OutputPreviewTable
              datasetRef={outputPreview.datasetRef}
              rows={outputPreview.rows}
            />
          )}
          {loadOutputPreview.error && (
            <ErrorState error={loadOutputPreview.error} />
          )}
          <TransformSchedulerEvidence code={code} />
        </div>
      </div>
    </div>
  );
}
export function TransformSchedulerEvidence({
  code,
}: {
  code: CodeRepositoryState;
}) {
  const latest = code.schedulerTick.result ?? code.transformsQuery.data;
  const dueItems = latest?.due ?? [];
  const startedItems = latest?.started ?? [];
  const skippedItems = latest?.skipped ?? [];

  return (
    <section className="space-y-2 rounded border bg-card p-2.5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-1.5 text-[12px] font-semibold">
            <CalendarClock className="size-3.5 text-primary" />
            Transform scheduler
            {latest ? (
              <StatusPill intent={dueItems.length > 0 ? "info" : "neutral"}>
                due {dueItems.length}
              </StatusPill>
            ) : null}
          </div>
          <div className="mt-0.5 font-mono text-[10px] text-muted-foreground">
            evaluatedAt={latest?.evaluatedAt ?? "—"}
          </div>
        </div>
        <Button
          size="sm"
          variant="outline"
          className="h-7 text-[12px]"
          disabled={code.schedulerTick.isRunning}
          onClick={() => void code.schedulerTick.execute(undefined)}
        >
          {code.schedulerTick.isRunning ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <RotateCw className="size-3.5" />
          )}
          scheduler tick
        </Button>
      </div>

      <div className="grid grid-cols-4 gap-1 font-mono text-[10px]">
        <SchedulerMetric
          label="evaluated"
          value={latest ? String(latest.evaluated) : "—"}
        />
        <SchedulerMetric label="due" value={String(dueItems.length)} />
        <SchedulerMetric label="started" value={String(startedItems.length)} />
        <SchedulerMetric label="skipped" value={String(skippedItems.length)} />
      </div>

      {dueItems.length > 0 ? (
        <div className="space-y-1">
          <div className="section-label">due transforms</div>
          {dueItems.slice(0, 3).map((decision) => (
            <div
              key={decision.transformId}
              className="rounded border bg-muted/30 px-2 py-1 font-mono text-[10px]"
            >
              <div className="truncate">transform={decision.apiName}</div>
              <div className="truncate text-muted-foreground">
                reason={decision.reason} · changed=
                {decision.changedInputRefs.join(",") || "—"}
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {startedItems.length > 0 ? (
        <div className="rounded border border-success/30 bg-success/5 px-2 py-1.5 font-mono text-[10px]">
          <div className="section-label mb-1">tick started runs</div>
          <div className="space-y-0.5">
            {startedItems.slice(0, 3).map((item, index) => (
              <div
                key={`${readSchedulerRunField(item, "transformRunId") ?? index}`}
              >
                transform={readSchedulerDecisionField(item, "apiName") ?? "—"} ·
                run={readSchedulerRunField(item, "transformRunId") ?? "—"} ·
                version={readSchedulerRunField(item, "versionId") ?? "—"} ·
                rows=
                {readSchedulerRunField(item, "rowCount") ?? "—"}
              </div>
            ))}
          </div>
          {code.schedulerTick.requestId ? (
            <div className="mt-1 text-muted-foreground">
              request_id={code.schedulerTick.requestId}
            </div>
          ) : null}
        </div>
      ) : null}

      {code.schedulerTick.error ? (
        <ErrorState
          error={code.schedulerTick.error}
          onRetry={() => void code.schedulerTick.execute(undefined)}
        />
      ) : null}
    </section>
  );
}

function SchedulerMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded border bg-muted/30 px-1.5 py-1">
      <div className="text-muted-foreground">{label}</div>
      <div>{value}</div>
    </div>
  );
}

function readSchedulerRunField(
  item: Record<string, unknown>,
  field: string,
): string | null {
  const run = readRecord(item["run"]);
  const value = run?.[field] ?? item[field];
  if (typeof value === "number") return String(value);
  return typeof value === "string" ? value : null;
}

function readSchedulerDecisionField(
  item: Record<string, unknown>,
  field: string,
): string | null {
  const decision = readRecord(item["decision"]);
  const value = decision?.[field];
  return typeof value === "string" ? value : null;
}

function readRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : null;
}

interface RunEvidenceProps {
  run: TransformRunResult;
  onPreview: () => void;
  isPreviewLoading: boolean;
}

function RunEvidence({ run, onPreview, isPreviewLoading }: RunEvidenceProps) {
  const rows: Array<{ label: string; value: string; mono?: boolean }> = [
    { label: "출력 데이터셋", value: run.dataset_ref, mono: true },
    { label: "버전", value: `v${run.version_number}`, mono: true },
    { label: "version_id", value: run.version_id, mono: true },
    { label: "transaction_id", value: run.transaction_id, mono: true },
    { label: "row count", value: String(run.row_count), mono: true },
    { label: "schema_hash", value: run.schema_hash, mono: true },
  ];

  return (
    <section className="space-y-2 rounded border border-success/30 bg-success/5 p-2.5">
      <div className="flex items-center gap-1.5 text-[12px] font-semibold text-success">
        <CheckCircle2 className="size-4" />
        빌드 성공 · 출력 데이터셋 생성됨
      </div>
      <dl className="space-y-1">
        {rows.map((row) => (
          <div key={row.label} className="flex items-baseline gap-2">
            <dt className="w-24 shrink-0 text-[11px] text-muted-foreground">
              {row.label}
            </dt>
            <dd
              className={cn(
                "min-w-0 flex-1 truncate text-[11px] text-foreground",
                row.mono && "font-mono",
              )}
              title={row.value}
            >
              {row.value}
            </dd>
          </div>
        ))}
        <div className="flex items-baseline gap-2">
          <dt className="w-24 shrink-0 text-[11px] text-muted-foreground">
            manifest
          </dt>
          <dd
            className="min-w-0 flex-1 truncate font-mono text-[10px] text-muted-foreground"
            title={run.manifest_uri}
          >
            {run.manifest_uri}
          </dd>
        </div>
      </dl>
      <div className="flex items-center gap-1.5 pt-1">
        <Button
          size="sm"
          variant="outline"
          className="h-7 flex-1 text-[12px]"
          disabled={isPreviewLoading}
          onClick={onPreview}
        >
          {isPreviewLoading ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <Table2 className="size-3.5" />
          )}
          출력 프리뷰
        </Button>
        <Button
          asChild
          size="sm"
          variant="outline"
          className="h-7 flex-1 text-[12px] text-primary"
        >
          <Link to={datasetPreviewHref(run.dataset_ref, run.version_id)}>
            <Database className="size-3.5" />
            Dataset Preview
            <ArrowUpRight className="size-3" />
          </Link>
        </Button>
      </div>
    </section>
  );
}

interface OutputPreviewTableProps {
  datasetRef: string;
  rows: Record<string, unknown>[];
}

function OutputPreviewTable({ datasetRef, rows }: OutputPreviewTableProps) {
  if (rows.length === 0) {
    return (
      <section className="rounded border bg-card p-3 text-[11px] text-muted-foreground">
        {datasetRef} 프리뷰에 표시할 행이 없습니다.
      </section>
    );
  }
  const columns = Object.keys(rows[0]);
  return (
    <section className="space-y-1">
      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground">
        <Table2 className="size-3.5" />
        출력 프리뷰
        <span className="font-mono text-[10px] font-normal">
          {datasetRef} · {rows.length}행
        </span>
      </div>
      <div className="overflow-auto rounded border bg-card">
        <table className="w-full border-collapse text-[11px]">
          <thead>
            <tr className="border-b">
              {columns.map((column) => (
                <th
                  key={column}
                  className="section-label h-7 px-2 text-left align-middle whitespace-nowrap"
                >
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={index} className="border-b last:border-b-0">
                {columns.map((column) => (
                  <td
                    key={column}
                    className="h-7 px-2 align-middle font-mono whitespace-nowrap"
                    title={formatCell(row[column])}
                  >
                    {formatCell(row[column])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function formatCell(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

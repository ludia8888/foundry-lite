import { useState } from "react";
import { Link } from "react-router";
import {
  ChartColumn,
  Database,
  ExternalLink,
  Loader2,
  Pin,
  Table2,
} from "lucide-react";
import type { DatasetSqlResult, SqlObjectCatalog } from "@foundry-lite/sdk";
import { ErrorState } from "@/components/shared/ErrorState";
import { PreviewTable } from "@/features/code/components/PreviewPanel";
import { datasetPreviewHref } from "@/features/code/code-model";
import { cn } from "@/lib/utils";
import { chartValues, type SqlDraft, usedVersions } from "./sql-model";
import { SqlDownload } from "./SqlDownload";
import { ObjectInput } from "./ObjectBrowser";
import type { SqlRun } from "./use-sql-run";

function Chart({ page }: { page: DatasetSqlResult }) {
  const metrics = page.columns.filter((c) =>
    page.rows.some((r) => typeof r[c.name] === "number"),
  );
  const [metric, setMetric] = useState(metrics[0]?.name ?? "");
  const [category, setCategory] = useState(
    page.columns.find((c) => !metrics.includes(c))?.name ?? "",
  );
  if (!metrics.length)
    return (
      <p className="p-4 text-muted-foreground">
        숫자 값이 있는 열이 필요합니다.
      </p>
    );
  const values = chartValues(page, category, metric);
  const visible = values.slice(0, 100);
  const min = Math.min(0, ...visible.map((d) => d.value)),
    max = Math.max(0, ...visible.map((d) => d.value));
  const scale = Math.max(Math.abs(min), Math.abs(max)) || 1;
  const range = max / scale - min / scale || 1;
  const x = (v: number) => ((v / scale - min / scale) * 100) / range;
  return (
    <div className="min-h-0 flex-1 overflow-auto p-3">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <label>
          항목{" "}
          <select
            aria-label="차트 항목"
            className="max-w-48 rounded border bg-card p-1"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            <option value="">행 번호</option>
            {page.columns.map((c) => (
              <option key={c.name}>{c.name}</option>
            ))}
          </select>
        </label>
        <label>
          값{" "}
          <select
            aria-label="차트 값"
            className="max-w-48 rounded border bg-card p-1"
            value={metric}
            onChange={(e) => setMetric(e.target.value)}
          >
            {metrics.map((c) => (
              <option key={c.name}>{c.name}</option>
            ))}
          </select>
        </label>
        <small className="text-muted-foreground">
          숫자 값 {values.length}개 중 첫 {visible.length}개 · 결과 행 순서
        </small>
      </div>
      <div
        aria-label="행별 막대 차트"
        role="figure"
        className="grid grid-cols-[minmax(60px,18%)_1fr_auto] items-center gap-x-3 gap-y-1 tabular-nums"
      >
        {visible.map((item, i) => (
          <div key={i} className="contents">
            <span title={item.label} className="truncate text-right">
              {item.label}
            </span>
            <div className="relative h-6 border-x bg-muted/40">
              <span
                className="absolute inset-y-0 w-px bg-foreground/40"
                style={{ left: x(0) + "%" }}
              />
              <span
                className={cn(
                  "absolute inset-y-1 rounded-[1px]",
                  item.value < 0 ? "bg-amber-600" : "bg-[#287abd]",
                )}
                style={{
                  left: x(Math.min(item.value, 0)) + "%",
                  width: Math.abs(x(item.value) - x(0)) + "%",
                }}
              />
            </div>
            <span className="text-right font-mono">{String(item.value)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Result({
  page,
  sql,
  stale,
  objects,
  draft,
  change,
  readOnly,
}: {
  readOnly: boolean;
  page: DatasetSqlResult;
  sql: string;
  stale: boolean;
  objects?: SqlObjectCatalog;
  draft: SqlDraft;
  change: (update: Partial<SqlDraft>) => void;
}) {
  const [chart, setChart] = useState(false);
  const partial = page.inputs.some((i) => i.sampledRows < i.rowCount);
  const pinned = page.inputs.every(
    (i) => i.versionId === draft.versions[i.datasetRef],
  );
  const versions = { ...draft.versions, ...usedVersions(page) };
  const full = Object.keys(versions).length > 12;
  return (
    <>
      <div className="flex h-8 shrink-0 items-center gap-1 overflow-x-auto border-b bg-muted/35 px-2 whitespace-nowrap">
        <button
          className={cn("ide-action", !chart && "bg-primary/10 text-primary")}
          aria-pressed={!chart}
          onClick={() => setChart(false)}
        >
          <Table2 size={13} />표
        </button>
        <button
          className={cn("ide-action", chart && "bg-primary/10 text-primary")}
          aria-pressed={chart}
          onClick={() => setChart(true)}
        >
          <ChartColumn size={13} />
          차트
        </button>
        {partial && (
          <span className="px-1 font-medium text-amber-700 dark:text-amber-400">
            일부 입력 행만 계산
          </span>
        )}
        {page.hasMore && (
          <span className="text-muted-foreground">
            첫 {page.outputLimit}행 표시
          </span>
        )}
        <span className="ml-auto" />
        <SqlDownload sql={sql} result={page} stale={stale} />
        {draft.mode !== "object" && page.inputs.length > 0 && (
          <button
            className="ide-action"
            disabled={readOnly || pinned || full}
            onClick={() => change({ versions })}
          >
            <Pin size={13} />
            {pinned
              ? "입력 고정됨"
              : full
                ? "최대 12개까지 고정"
                : "입력 버전 고정"}
          </button>
        )}
      </div>
      {chart ? (
        <Chart page={page} />
      ) : (
        <PreviewTable
          name="실행 결과"
          resizable
          pageSize={Math.max(
            10,
            Math.min(250, Math.floor(5000 / page.columns.length)),
          )}
          rows={page.rows}
          columns={page.columns}
          duration={page.durationMs}
          more={page.hasMore}
        />
      )}
      {page.inputs.length > 0 && (
        <div className="flex h-7 shrink-0 items-center gap-4 overflow-x-auto border-t px-3 text-[11px] whitespace-nowrap text-muted-foreground">
          {page.inputs.map((input) =>
            draft.mode === "object" ? (
              <ObjectInput
                key={input.datasetRef}
                catalog={objects}
                refName={input.datasetRef}
                version={input.versionId}
                rows={input.rowCount}
              />
            ) : (
              <Link
                className="inline-flex items-center gap-1 hover:text-primary"
                to={datasetPreviewHref(input.datasetRef, input.versionId)}
                title={input.versionId}
                key={input.datasetRef}
              >
                <Database size={12} />
                <span className="font-medium text-foreground">
                  {input.datasetRef}
                </span>
                <span>
                  {input.sampledRows.toLocaleString()} /{" "}
                  {input.rowCount.toLocaleString()}행
                </span>
                <span className="font-mono">{input.versionId.slice(-8)}</span>
                <ExternalLink size={11} />
              </Link>
            ),
          )}
        </div>
      )}
    </>
  );
}

export function SqlResults({
  explorer,
  run,
  draft,
  change,
  readOnly,
}: {
  explorer?: boolean;
  readOnly: boolean;
  run: SqlRun;
  draft: SqlDraft;
  change: (update: Partial<SqlDraft>) => void;
}) {
  const page = run.pages[run.selected];
  return (
    <section
      aria-label="SQL 실행 결과"
      className="flex h-full min-h-0 flex-col bg-card"
    >
      {explorer && (
        <div
          role="note"
          className="shrink-0 border-b bg-[#f5f8fb] px-2 py-1 text-[11px] leading-4 text-slate-600"
        >
          검색 조건과 체크 선택은 적용되지 않습니다. SQL은 열람 가능한 전체
          객체에서 조회합니다.
        </div>
      )}
      {run.pages.length > 1 && (
        <div
          className="flex shrink-0 overflow-auto border-b bg-muted/20"
          role="tablist"
          aria-label="문장별 결과"
        >
          {run.pages.map((p, i) => (
            <button
              role="tab"
              className={cn(
                "shrink-0 border-r px-3 py-1.5 hover:bg-muted",
                run.selected === i && "bg-primary/10 text-primary",
              )}
              aria-selected={run.selected === i}
              title={p.sql}
              key={i}
              onClick={() => run.select(i)}
            >
              쿼리 {i + 1}
              {"error" in p && " · 오류"}
            </button>
          ))}
        </div>
      )}
      {run.issue && (
        <div className="border-b p-2 text-destructive" role="alert">
          {run.issue}
        </div>
      )}
      {run.stale && (
        <p className="border-b bg-amber-500/10 px-3 py-1.5 text-amber-900 dark:text-amber-300">
          쿼리 또는 설정이 바뀌었습니다. 이전 결과를 보고 있습니다.
        </p>
      )}
      {run.progress && (
        <p role="status" className="flex gap-2 border-b p-2">
          <Loader2 size={15} className="animate-spin" />
          실행 중 {run.progress}
        </p>
      )}
      {page ? (
        "error" in page ? (
          <div className="overflow-auto p-2">
            <ErrorState error={page.error} />
            <p className="p-2 text-muted-foreground">
              {draft.mode === "object"
                ? "객체 목록을 새로고침하고 사용 가능한 속성과 버전을 확인하세요."
                : "표 이름과 열을 확인하고 다시 실행하세요."}{" "}
              오류가 난 다음 문장은 실행되지 않았습니다.
            </p>
          </div>
        ) : (
          <Result
            readOnly={readOnly}
            key={run.selected}
            page={page.result}
            sql={page.sql}
            stale={run.stale}
            objects={run.objects}
            draft={draft}
            change={change}
          />
        )
      ) : (
        !run.progress && (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 bg-muted/35 p-3 text-center text-muted-foreground">
            <Database className="size-8 opacity-30" />
            <span className="font-medium">SQL 실행 결과</span>
            <span>쿼리를 실행하면 이곳에 표와 차트가 표시됩니다.</span>
          </div>
        )
      )}
    </section>
  );
}

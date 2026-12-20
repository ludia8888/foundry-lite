import type { TransformSqlPreview, TabularRow } from "@foundry-lite/sdk";
import { previewColumnWidth, PreviewColumnResize } from "./PreviewColumnResize";
import {
  useFoundryLiteClient,
  useFoundryLiteQuery,
} from "@foundry-lite/sdk/react";
import {
  ChevronLeft,
  ChevronRight,
  ArrowDown,
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  Database,
  ExternalLink,
  FastForward,
  Loader2,
  Pin,
  PinOff,
  Search,
  Table2,
} from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router";
import { ErrorState } from "@/components/shared/ErrorState";
import { cn } from "@/lib/utils";
import { datasetPreviewHref, previewRequest } from "../code-model";
import type { CodeRepositoryState } from "../use-code-repository";
import type { CodeTabs } from "../use-code-tabs";

type Sample = TransformSqlPreview["inputs"][number];

export function PreviewPanel({
  code,
  tabs,
}: {
  code: CodeRepositoryState;
  tabs: CodeTabs;
}) {
  const tab = tabs.current;
  const { preview, sampleRows } = code;
  const [source, setSource] = useState("");
  const current = tab.id === code.previewOwner;
  const result = preview.result?.id === tab.id ? preview.result : null;
  const stale =
    result &&
    result.signature !== JSON.stringify(previewRequest(tab, sampleRows));
  const selected = result?.page.inputs.find(
    (sample) => sample.datasetRef === source,
  );
  const inputRefs =
    result?.page.inputs.map((input) => input.datasetRef) ??
    Object.values(tab.draft.inputs);
  const busy = preview.isRunning || code.submit.isRunning;
  const failed = current && preview.error;
  return (
    <div className="flex h-full min-h-0 bg-card">
      <div className="ide-sidebar flex shrink-0 flex-col border-r">
        <div className="flex h-8 shrink-0 items-center gap-1 border-b px-2 font-medium">
          <span className="truncate" title={tab.draft.apiName}>
            {tab.draft.apiName}
          </span>
          <button
            className="ide-action ml-auto text-primary"
            disabled={busy}
            onClick={code.previewDraft}
          >
            <FastForward size={13} />
            실행
          </button>
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-auto p-2">
          <div className="flex items-center justify-between text-[10px] font-semibold tracking-wider text-muted-foreground">
            INPUTS
            <select
              className="max-w-28 rounded-sm border px-1 py-0.5 text-[11px] font-normal tracking-normal text-foreground"
              aria-label="입력 샘플 행 수"
              disabled={busy}
              value={sampleRows}
              onChange={(e) => code.setSampleRows(Number(e.target.value))}
            >
              {[1, 10, 50, 100, 500, 1000].map((size) => (
                <option value={size} key={size}>
                  {size}행씩
                </option>
              ))}
            </select>
          </div>
          {inputRefs.map((ref) => {
            const sample = result?.page.inputs.find(
              (i) => i.datasetRef === ref,
            );
            const pinned = tab.pinned[ref];
            return (
              <div
                key={ref}
                className={cn(
                  "flex items-center gap-0.5 rounded-[2px] border px-1",
                  selected?.datasetRef === ref
                    ? "border-[#2d72d2] bg-primary/5"
                    : "bg-muted/20",
                )}
              >
                <button
                  className="min-w-0 flex-1 py-1.5 text-left"
                  disabled={!sample}
                  onClick={() => setSource(ref)}
                >
                  <span className="flex items-center gap-1.5">
                    <Database size={13} className="shrink-0 text-primary" />
                    <span className="truncate" title={ref}>
                      {ref}
                    </span>
                  </span>
                  <span className="block truncate pl-[19px] text-[10px] text-muted-foreground">
                    {sample
                      ? sample.sampledRows.toLocaleString() +
                        " / " +
                        sample.rowCount.toLocaleString() +
                        "행"
                      : "실행 대기"}
                    {pinned ? " · 고정" : ""}
                  </span>
                </button>
                {sample && (
                  <button
                    className="ide-icon"
                    title={
                      pinned ? "입력 버전 고정 해제" : "이번 입력 버전 고정"
                    }
                    aria-pressed={!!pinned}
                    onClick={() => {
                      const versions = { ...tab.pinned };
                      if (pinned) delete versions[ref];
                      else versions[ref] = sample.versionId;
                      tabs.patch(tab.id, { pinned: versions });
                    }}
                  >
                    {pinned ? <PinOff size={13} /> : <Pin size={13} />}
                  </button>
                )}
              </div>
            );
          })}
          <ArrowDown
            size={14}
            className="mx-auto -my-0.5 shrink-0 text-muted-foreground"
          />
          <span className="text-[10px] font-semibold tracking-wider text-muted-foreground">
            OUTPUT
          </span>
          <button
            className={cn(
              "rounded-[2px] border p-1.5 text-left",
              !selected && "border-[#2d72d2] bg-primary/5",
            )}
            onClick={() => setSource("")}
          >
            <span className="flex items-center gap-1.5">
              <Table2 size={13} className="shrink-0 text-primary" />
              <span className="truncate" title={tab.draft.outputDatasetRef}>
                {tab.draft.outputDatasetRef || "결과"}
              </span>
            </span>
            <span className="mt-1 block text-[10.5px] leading-4 text-muted-foreground">
              입력 샘플로 계산한 결과입니다. 저장과 빌드는 실행하지 않습니다.
            </span>
          </button>
        </div>
      </div>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {current && preview.isRunning ? (
          <div className="m-auto flex items-center gap-2 text-muted-foreground">
            <Loader2 size={16} className="animate-spin" />
            샘플 계산 중…
          </div>
        ) : failed ? (
          <div className="overflow-auto p-3">
            <ErrorState error={failed} />
            <p className="mt-2 text-muted-foreground">
              입력 이름과 열의 자료형, SQL 문법을 확인하세요. 입력 샘플을 줄여서
              다시 실행할 수도 있습니다.
            </p>
          </div>
        ) : result ? (
          <>
            {stale && (
              <p role="status" className="bg-amber-50 px-2 py-1 text-amber-900">
                코드 또는 입력 설정이 바뀌었습니다.{" "}
                <button
                  onClick={code.previewDraft}
                  className="font-medium underline"
                >
                  다시 실행
                </button>
              </p>
            )}
            {selected ? (
              <InputTable key={selected.versionId} sample={selected} />
            ) : (
              <PreviewTable
                key={result.signature}
                columns={result.page.columns}
                rows={result.page.rows}
                name={tab.draft.outputDatasetRef}
                more={result.page.hasMore}
                duration={result.page.durationMs}
              />
            )}
          </>
        ) : (
          <div className="m-auto flex max-w-sm flex-col items-center gap-3 p-2 text-center text-muted-foreground">
            <Table2 size={24} />
            <p>코드를 실행해 샘플 결과를 확인하세요.</p>
            <button
              className="ide-action border text-primary"
              disabled={busy}
              onClick={code.previewDraft}
            >
              <FastForward size={14} />
              샘플 미리보기
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function InputTable({ sample }: { sample: Sample }) {
  const client = useFoundryLiteClient();
  const [namespace, ...rest] = sample.datasetRef.split(".");
  const data = useFoundryLiteQuery(
    ["code", "input", sample.versionId, sample.sampledRows],
    () =>
      client.datasets.preview(namespace, rest.join("."), {
        version: sample.versionId,
        limit: Math.max(1, sample.sampledRows),
      }),
  );
  if (data.error) return <ErrorState error={data.error} />;
  if (data.isLoading || !data.data)
    return <Loader2 className="m-auto animate-spin" />;
  const rows = data.data;
  const columns = Object.keys(rows[0] ?? {}).map((name) => ({
    name,
    type: "",
  }));
  return (
    <PreviewTable
      rows={rows}
      columns={columns}
      name={sample.datasetRef}
      versionId={sample.versionId}
    />
  );
}

function display(value: unknown) {
  if (value == null) return "null";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}
export function PreviewTable({
  name,
  rows,
  columns,
  more,
  duration,
  versionId,
  pageSize,
  resizable = false,
}: {
  resizable?: boolean;
  name: string;
  rows: TabularRow[];
  columns: TransformSqlPreview["columns"];
  more?: boolean;
  duration?: number;
  pageSize?: number;
  versionId?: string;
}) {
  const [number, setNumber] = useState(0);
  const [widths, setWidths] = useState<Map<string, number>>(() => new Map());
  function resize(name: string, px?: number) {
    setWidths((before) => {
      const next = new Map(before);
      if (px == null) next.delete(name);
      else next.set(name, px);
      return next;
    });
  }
  const widthOf = (column: TransformSqlPreview["columns"][number]) =>
    widths.get(column.name) ?? previewColumnWidth(column.name, column.type);
  const size = Math.max(1, pageSize ?? rows.length);
  const pages = Math.ceil(rows.length / size);
  const current = Math.min(number, Math.max(0, pages - 1));
  const offset = current * size;
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ name: string; dir: number }>();
  const filtered = columns.filter((c) =>
    c.name.toLowerCase().includes(q.toLowerCase()),
  );
  const sorted = useMemo(
    () =>
      !sort
        ? rows
        : [...rows].sort((a, b) => {
            const x = a[sort.name],
              y = b[sort.name];
            return (
              sort.dir *
              (typeof x === "number" && typeof y === "number"
                ? x - y
                : display(x).localeCompare(display(y), undefined, {
                    numeric: true,
                  }))
            );
          }),
    [rows, sort],
  );
  return (
    <>
      <div className="flex h-8 shrink-0 items-center gap-1.5 border-b px-2">
        <span className="rounded-sm bg-primary/10 px-1 py-0.5 text-[10px] font-semibold text-primary">
          {versionId ? "Input" : "Output"}
        </span>
        <span className="truncate font-medium">{name}</span>
        {versionId && (
          <Link
            className="flex shrink-0 items-center gap-1 text-primary"
            title={versionId}
            to={datasetPreviewHref(name, versionId)}
          >
            <ExternalLink size={12} />
          </Link>
        )}
        <span className="ml-auto shrink-0 text-[11px] text-muted-foreground">
          {rows.length.toLocaleString()}
          {more ? "+" : ""}행 · {columns.length}열
          {duration !== undefined && " · " + duration + " ms"}
        </span>
        <label className="ml-1 flex w-[145px] min-w-14 items-center gap-1 border-l pl-2 text-muted-foreground">
          <Search className="shrink-0" size={13} />
          <input
            className="min-w-0 outline-none"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="결과 열 검색"
            placeholder="열 검색…"
          />
        </label>
      </div>
      {pages > 1 && (
        <div className="flex h-7 shrink-0 items-center justify-end gap-1 border-b bg-muted/25 px-2 text-[11px] text-muted-foreground">
          <span className="mr-auto" aria-live="polite">
            {offset + 1}–{Math.min(offset + size, rows.length)}행
          </span>
          <button
            className="ide-icon"
            aria-label="이전 결과 페이지"
            disabled={!current}
            onClick={() => setNumber(current - 1)}
          >
            <ChevronLeft size={13} />
          </button>
          <label>
            페이지{" "}
            <input
              type="number"
              aria-label="결과 페이지"
              value={current + 1}
              min={1}
              max={pages}
              className="w-14 rounded-sm border bg-card px-1"
              onChange={(event) =>
                setNumber(
                  Math.max(
                    0,
                    Math.min(
                      pages - 1,
                      Math.trunc(Number(event.target.value)) - 1,
                    ),
                  ),
                )
              }
            />{" "}
            / {pages}
          </label>
          <button
            className="ide-icon"
            aria-label="다음 결과 페이지"
            disabled={current + 1 >= pages}
            onClick={() => setNumber(current + 1)}
          >
            <ChevronRight size={13} />
          </button>
        </div>
      )}
      <div key={current} className="min-h-0 flex-1 overflow-auto">
        {filtered.length > 0 && (
          <table
            className="ide-table"
            style={
              resizable
                ? {
                    tableLayout: "fixed",
                    width: filtered.reduce(
                      (sum, column) => sum + widthOf(column),
                      40,
                    ),
                  }
                : undefined
            }
          >
            <thead>
              <tr>
                <th></th>
                {filtered.map((c) => (
                  <th
                    key={c.name}
                    style={
                      resizable
                        ? { width: widthOf(c), maxWidth: widthOf(c) }
                        : undefined
                    }
                  >
                    <button
                      className="flex w-full min-w-0 items-center gap-1 text-left"
                      onClick={() => {
                        setNumber(0);
                        setSort(
                          sort?.name !== c.name
                            ? { name: c.name, dir: 1 }
                            : sort.dir > 0
                              ? { name: c.name, dir: -1 }
                              : undefined,
                        );
                      }}
                    >
                      <span className="truncate">
                        {c.name}
                        <span className="block text-[10px] font-normal text-muted-foreground">
                          {c.type}
                        </span>
                      </span>
                      {sort?.name === c.name &&
                        (sort.dir > 0 ? (
                          <ArrowUpNarrowWide size={12} />
                        ) : (
                          <ArrowDownWideNarrow size={12} />
                        ))}
                    </button>
                    {resizable && (
                      <PreviewColumnResize
                        name={c.name}
                        width={widthOf(c)}
                        resize={(px) => resize(c.name, px)}
                      />
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sorted.slice(offset, offset + size).map((row, i) => (
                <tr key={i}>
                  <td>{offset + i + 1}</td>
                  {filtered.map((c) => (
                    <td
                      key={c.name}
                      title={display(row[c.name])}
                      style={resizable ? { maxWidth: widthOf(c) } : undefined}
                      className={cn(
                        row[c.name] == null && "italic text-muted-foreground",
                        typeof row[c.name] === "number" &&
                          "text-right tabular-nums",
                      )}
                    >
                      {display(row[c.name])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {sorted.length === 0 ? (
          <p className="p-3 text-muted-foreground">결과 행이 없습니다.</p>
        ) : !filtered.length ? (
          <p className="p-3 text-muted-foreground">일치하는 열이 없습니다.</p>
        ) : null}
      </div>
    </>
  );
}

import type {
  DatasetPreviewFilter,
  DatasetPreviewSort,
} from "@foundry-lite/sdk";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  PanelLeft,
  Search,
  Table2,
  X,
} from "lucide-react";
import { useState } from "react";

import { ErrorState } from "@/components/shared/ErrorState";
import { LoadingState } from "@/components/shared/LoadingState";
import { cn } from "@/lib/utils";
import { ColumnProfile } from "./ColumnProfile";
import { CellMenu, ColumnMenu, isNumeric, labels } from "./PreviewMenus";
import { SchemaPanel } from "./SchemaPanel";
import {
  formatByteSize,
  formatCellValue,
  formatRowCount,
  formatTimestamp,
  parsePrimaryKey,
  parseSchemaColumns,
} from "./dataset-schema";
import type { DatasetExplorerState } from "./use-dataset-explorer";
import { useScreenQuery } from "./use-screen-query";

const PAGE_SIZE = 100;
const panels = ["정보", "컬럼", "통계"] as const;
type Panel = (typeof panels)[number];

export function DatasetPreviewTable({
  explorer,
}: {
  explorer: DatasetExplorerState;
}) {
  const { selectedDataset: dataset, inspectedVersion: version } = explorer;
  const [filters, setFilters] = useState<DatasetPreviewFilter[]>([]);
  const [sort, setSort] = useState<DatasetPreviewSort | null>(null);
  const [search, setSearch] = useState("");
  const [offset, setOffset] = useState(0);
  const [profile, setProfile] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel>("컬럼");
  const [showPanel, setShowPanel] = useState(
    () =>
      typeof window === "undefined" ||
      window.matchMedia("(min-width: 1024px)").matches,
  );
  const [system, setSystem] = useState(false);
  const client = useFoundryLiteClient();
  const columns = parseSchemaColumns(explorer.schema);
  const primaryKey = parsePrimaryKey(explorer.schema);
  const filtered = filters.length > 0 || sort !== null;
  const interactive = filtered || offset > 0 || profile !== null;
  const query = {
    version: version?.id,
    filters,
    sort,
    profile,
    limit: PAGE_SIZE,
    offset,
  };
  const results = useScreenQuery(
    ["explore", dataset?.id, query],
    () => {
      if (!dataset || !version)
        throw new Error("데이터셋 버전을 먼저 선택하세요.");
      return client.datasets.explore(dataset.namespace, dataset.name, query);
    },
    { enabled: Boolean(!!dataset && !!version && interactive) },
  );
  if (!dataset || !version)
    return (
      <div className="p-6 text-sm">
        아직 이 데이터셋에 저장된 버전이 없습니다.
      </div>
    );

  const rows = interactive ? (results.data?.rows ?? []) : explorer.previewRows;
  const total = interactive
    ? results.data?.filteredRowCount
    : explorer.rowCount;
  const visible = columns.filter((col) =>
    col.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const addFilter = (filter: DatasetPreviewFilter) => {
    setFilters((current) => [
      ...current.filter(
        (old) => JSON.stringify(old) !== JSON.stringify(filter),
      ),
      filter,
    ]);
    setOffset(0);
  };
  const changeSort = (next: DatasetPreviewSort | null) => {
    setOffset(0);
    setSort(next);
  };
  const clear = () => {
    setFilters([]);
    changeSort(null);
    setProfile(null);
    setPanel("컬럼");
  };
  const selectProfile = (name: string) => {
    setProfile(name);
    setShowPanel(true);
    setPanel("통계");
    setOffset(0);
  };
  const togglePanel = (next: Panel) => {
    if (next === "통계") {
      if (columns.length) selectProfile(profile ?? columns[0].name);
    } else {
      setPanel(next);
      setProfile(null);
      setOffset(0);
    }
  };
  const stats = results.data?.profile;
  const isFirstSample = !interactive;
  const hasNext =
    total != null && offset + rows.length < total && rows.length > 0;

  return (
    <div className="relative flex h-full min-h-0 flex-1">
      {showPanel && (
        <aside
          aria-label="데이터셋 정보"
          className="flex w-64 shrink-0 flex-col overflow-auto border-r bg-card max-lg:absolute max-lg:inset-y-0 max-lg:left-0 max-lg:z-30 max-lg:shadow-lg"
        >
          <div className="flex h-9 shrink-0 items-center gap-2 border-b bg-secondary px-3 text-xs font-semibold">
            <Table2 className="size-3.5 text-primary" />
            <span className="min-w-0 flex-1 truncate">{dataset.name}</span>
            <button
              type="button"
              className="rounded p-1 hover:bg-accent"
              aria-label="정보 패널 닫기"
              onClick={() => setShowPanel(false)}
            >
              <X className="size-3.5" />
            </button>
          </div>
          <div className="m-2 flex rounded bg-secondary p-0.5">
            {panels.map((tab) => (
              <button
                key={tab}
                type="button"
                aria-pressed={panel === tab}
                onClick={() => togglePanel(tab)}
                className={cn(
                  "h-6 flex-1 rounded text-xs",
                  panel === tab
                    ? "bg-card font-semibold shadow-sm"
                    : "text-muted-foreground hover:bg-muted",
                )}
              >
                {tab}
              </button>
            ))}
          </div>
          {panel === "컬럼" && (
            <SchemaPanel
              columns={columns}
              primaryKey={primaryKey}
              manifest={explorer.manifest}
              onChooseColumn={selectProfile}
            />
          )}
          {panel === "정보" && (
            <div className="p-3 pt-1 text-xs">
              {dataset.description && (
                <p className="mb-4 text-muted-foreground">
                  {dataset.description}
                </p>
              )}
              <dl className="space-y-3">
                {Object.entries({
                  경로: explorer.selectedDatasetRef,
                  생성: formatTimestamp(dataset.created_at),
                  "선택한 버전": formatTimestamp(version.created_at),
                  "소유 팀": dataset.owner_team,
                  분류: dataset.classification,
                  크기: formatByteSize(explorer.byteSize),
                  "기본 키": primaryKey.join(", "),
                  "데이터셋 ID": dataset.id,
                  트랜잭션: version.transaction_id,
                }).map(([label, value]) => (
                  <div
                    key={label}
                    className="grid grid-cols-[72px_minmax(0,1fr)] gap-2"
                  >
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className="break-all">{value || "—"}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
          {panel === "통계" && (
            <div>
              <select
                className="mx-3 w-[calc(100%-1.5rem)] rounded border bg-background p-1 text-xs"
                value={profile ?? ""}
                onChange={(e) => selectProfile(e.target.value)}
                aria-label="통계 컬럼"
              >
                {columns.map((col) => (
                  <option key={col.name} value={col.name}>
                    {col.name}
                  </option>
                ))}
              </select>
              {stats && (
                <ColumnProfile
                  profile={stats}
                  total={total ?? 0}
                  onFilter={addFilter}
                  onClose={() => togglePanel("컬럼")}
                />
              )}
              {results.isLoading && (
                <LoadingState className="p-3" rowCount={4} />
              )}
              {results.error && (
                <button
                  type="button"
                  className="p-3 text-xs text-primary"
                  onClick={() => togglePanel("컬럼")}
                >
                  통계 닫기
                </button>
              )}
            </div>
          )}
        </aside>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex min-h-9 shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b bg-card px-2 py-1 text-xs">
          <button
            aria-label="데이터셋 정보 열기"
            aria-expanded={showPanel}
            type="button"
            className="rounded p-1 hover:bg-accent"
            onClick={() => setShowPanel(!showPanel)}
          >
            <PanelLeft className="size-3.5" />
          </button>
          <strong className="mr-auto max-w-56 truncate">{dataset.name}</strong>
          <span
            aria-live="polite"
            className="tabular-nums text-muted-foreground"
          >
            {total == null
              ? "조회 중"
              : `${rows.length ? formatRowCount(offset + 1) + "–" + formatRowCount(offset + rows.length) : 0}행 표시 · ${filtered ? "조건 일치 " + formatRowCount(total) + "행 / " : ""}전체 ${formatRowCount(explorer.rowCount)}행`}
          </span>
          <span className="border-l pl-2 text-muted-foreground">
            {columns.length}개 컬럼
          </span>
          <button
            type="button"
            aria-pressed={system}
            onClick={() => setSystem(!system)}
            className="flex items-center gap-1 border-l pl-2 text-muted-foreground hover:text-foreground"
          >
            <span className="flex size-3 items-center rounded-[2px] border">
              {system && <Check className="size-3" />}
            </span>
            시스템 컬럼 표시
          </button>
          <label className="flex items-center gap-1 border-l pl-2">
            <Search className="size-3.5 text-muted-foreground" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="컬럼 검색..."
              aria-label="컬럼 검색"
              className="w-28 bg-transparent px-1 py-0.5"
            />
          </label>
        </div>
        {filtered && (
          <div className="flex flex-wrap items-center gap-1.5 border-b px-2 py-1.5 text-xs">
            {sort && (
              <button
                type="button"
                onClick={() => changeSort(null)}
                className="flex items-center gap-1 rounded bg-accent px-2 py-1 text-primary"
              >
                {sort.direction === "asc" ? (
                  <ArrowUp className="size-3" />
                ) : (
                  <ArrowDown className="size-3" />
                )}
                {sort.column}
                <X className="size-3" />
              </button>
            )}
            {filters.map((f, i) => (
              <button
                key={i}
                type="button"
                className="flex max-w-72 items-center gap-1 rounded bg-accent px-2 py-1 text-primary"
                onClick={() => {
                  setFilters(filters.filter((_, j) => j !== i));
                  setOffset(0);
                }}
              >
                <span className="truncate">
                  {f.column} {labels[f.operator]}{" "}
                  {f.value != null ? String(f.value) : ""}
                </span>
                <X className="size-3 shrink-0" />
              </button>
            ))}
            <button
              type="button"
              onClick={clear}
              className="px-1 text-muted-foreground hover:underline"
            >
              전체 초기화
            </button>
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-auto">
          {results.error ? (
            <div className="space-y-2 p-4">
              <ErrorState error={results.error} onRetry={results.reload} />
              <button className="text-xs text-primary" onClick={clear}>
                미리보기로 돌아가기
              </button>
            </div>
          ) : results.isLoading ? (
            <LoadingState className="p-4" rowCount={4} />
          ) : visible.length === 0 ? (
            <p className="p-4 text-sm">검색한 컬럼이 없습니다.</p>
          ) : (
            <table className="w-full border-separate border-spacing-0 text-xs whitespace-nowrap">
              <thead className="sticky top-0 z-10">
                <tr>
                  <th
                    className="sticky left-0 z-20 w-10 border-r border-b bg-secondary"
                    aria-label="행 번호"
                  />
                  {visible.map((col) => (
                    <ColumnMenu
                      key={col.name}
                      column={col}
                      sort={sort}
                      hasFilter={filters.some((f) => f.column === col.name)}
                      onFilter={addFilter}
                      onProfile={selectProfile}
                      onSort={changeSort}
                    />
                  ))}
                  {system &&
                    ["branch", "version"].map((name) => (
                      <th
                        className="border-r border-b bg-secondary px-2 text-left text-muted-foreground"
                        key={name}
                      >
                        {name}
                      </th>
                    ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, i) => (
                  <tr
                    key={offset + i}
                    className="group even:bg-secondary/35 hover:bg-accent"
                  >
                    <td className="sticky left-0 z-[1] border-r border-b bg-secondary px-2 text-right text-[11px] text-muted-foreground tabular-nums">
                      {offset + i + 1}
                    </td>
                    {visible.map((col) => (
                      <td key={col.name} className="border-r border-b p-0">
                        <CellMenu
                          column={col.name}
                          value={row[col.name]}
                          onFilter={addFilter}
                        >
                          <button
                            type="button"
                            className={cn(
                              "block h-6 w-full max-w-80 truncate px-2 text-left hover:bg-primary/10 focus-visible:ring-1 focus-visible:ring-inset",
                              isNumeric(col.type) && "text-right tabular-nums",
                              row[col.name] == null &&
                                "text-muted-foreground italic",
                            )}
                          >
                            {formatCellValue(row[col.name])}
                          </button>
                        </CellMenu>
                      </td>
                    ))}
                    {system && (
                      <>
                        <td className="border-r border-b px-2 text-muted-foreground">
                          {version.branch}
                        </td>
                        <td className="border-r border-b px-2 text-muted-foreground">
                          {version.id}
                        </td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {total === 0 && (
            <div className="p-5 text-center text-sm text-muted-foreground">
              {filters.length
                ? "필터 조건에 맞는 행이 없습니다."
                : "이 버전에 저장된 행이 없습니다."}
            </div>
          )}
        </div>
        <footer className="flex h-8 shrink-0 items-center gap-2 border-t bg-secondary px-3 text-[11px] text-muted-foreground">
          <span className="shrink-0">
            {isFirstSample ? "미리보기" : "전체 데이터 조회"} · v
            {version.version_number}
          </span>
          <span className="min-w-0 flex-1 truncate" title={version.id}>
            version={version.id}
          </span>
          <button
            type="button"
            className="flex items-center gap-1 disabled:opacity-40"
            disabled={!offset}
            onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
          >
            <ChevronLeft className="size-3.5" />
            이전
          </button>
          <button
            type="button"
            className="flex items-center gap-1 disabled:opacity-40"
            disabled={!hasNext}
            onClick={() => setOffset(offset + rows.length)}
          >
            다음
            <ChevronRight className="size-3.5" />
          </button>
        </footer>
      </div>
    </div>
  );
}

import { useState } from "react";
import type {
  CodeBuildOutput,
  CodeBuild,
  DatasetPreviewFilter,
  DatasetPreviewSort,
} from "@foundry-lite/sdk";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { ErrorState } from "@/components/shared/ErrorState";
import { useScreenQuery } from "@/lib/use-screen-query";
import { cn } from "@/lib/utils";
import { ColumnProfile } from "../../datasets/ColumnProfile";
import {
  ColumnMenu,
  CellMenu,
  labels,
  isNumeric,
} from "../../datasets/PreviewMenus";
import { formatByteSize, formatCellValue } from "../../datasets/dataset-schema";
import { shortId } from "../use-review-workspace";

const limit = 50;
export function BuildPreview({
  output,
  build,
}: {
  output: CodeBuildOutput;
  build: CodeBuild;
}) {
  const client = useFoundryLiteClient();
  const [sort, setSort] = useState<DatasetPreviewSort | null>(null);
  const [filters, setFilters] = useState<DatasetPreviewFilter[]>([]);
  const [offset, setOffset] = useState(0);
  const [profile, setProfile] = useState<string | null>(null);
  const query = {
    version: output.versionId,
    sort,
    filters,
    offset,
    limit,
    profile,
  };
  const state = useScreenQuery(
    ["code", "preview-build", build.branchId, build.id, query],
    () => client.code.exploreOutput(build.branchId, build.id, query),
  );
  const columns = Object.entries(output.columns).map(([name, type]) => ({
    name,
    type,
    nullable: true,
  }));
  const rows = state.data?.rows ?? [];
  const total = state.data?.filteredRowCount ?? 0;
  function changeFilters(next: DatasetPreviewFilter[]) {
    setOffset(0);
    setFilters(next);
  }
  function apply(filter: DatasetPreviewFilter) {
    changeFilters([
      ...filters.filter((f) => JSON.stringify(f) !== JSON.stringify(filter)),
      filter,
    ]);
  }
  return (
    <div className="min-w-0 border-t bg-card">
      <div className="flex flex-wrap items-center gap-2 px-3 py-2 text-[11px] text-muted-foreground">
        <span className="mr-auto">
          <strong className="text-foreground">{output.datasetRef}</strong> ·{" "}
          {columns.length}개 열 · {formatByteSize(output.byteSize)} ·{" "}
          {output.durationMs} ms ·{" "}
          <code title={output.versionId}>{shortId(output.versionId)}</code>
        </span>
        {state.data && (
          <span>
            {rows.length
              ? (offset + 1).toLocaleString() +
                "–" +
                (offset + rows.length).toLocaleString()
              : "0"}{" "}
            / {total.toLocaleString()}행
          </span>
        )}
        <button
          className="cr-preview-page"
          disabled={!offset}
          aria-label="이전 빌드 결과 행"
          onClick={() => setOffset(offset - limit)}
        >
          <ChevronLeft size={14} />
        </button>
        <button
          className="cr-preview-page"
          disabled={!rows.length || offset + rows.length >= total}
          aria-label="다음 빌드 결과 행"
          onClick={() => setOffset(offset + limit)}
        >
          <ChevronRight size={14} />
        </button>
      </div>
      {(!!sort || filters.length > 0) && (
        <div className="flex flex-wrap items-center gap-2 border-t px-3 py-1.5">
          {sort && (
            <button
              className="cr-filter"
              onClick={() => {
                setSort(null);
                setOffset(0);
              }}
            >
              {sort.column} {sort.direction === "asc" ? "↑" : "↓"}
              <X size={12} />
            </button>
          )}
          {filters.map((f, i) => (
            <button
              className="cr-filter"
              key={i}
              onClick={() => changeFilters(filters.filter((_, j) => j !== i))}
            >
              {f.column} {labels[f.operator]} {String(f.value ?? "")}{" "}
              <X size={12} />
            </button>
          ))}
          <button
            className="cr-link"
            onClick={() => {
              changeFilters([]);
              setSort(null);
              setProfile(null);
            }}
          >
            모두 지우기
          </button>
        </div>
      )}
      {state.error && (
        <ErrorState error={state.error} onRetry={() => void state.reload()} />
      )}
      <div className="flex flex-col-reverse border-t md:flex-row">
        <div className="max-h-[380px] min-w-0 flex-1 overflow-auto">
          <table
            className="w-max min-w-full border-separate border-spacing-0 text-xs"
            aria-label="브랜치 빌드 결과"
          >
            <thead className="sticky top-0 z-10">
              <tr>
                <th className="border-r border-b bg-secondary px-2 text-muted-foreground">
                  #
                </th>
                {columns.map((col) => (
                  <ColumnMenu
                    key={col.name}
                    column={col}
                    sort={sort}
                    hasFilter={filters.some((f) => f.column === col.name)}
                    onSort={(s) => {
                      setSort(s);
                      setOffset(0);
                    }}
                    onFilter={apply}
                    onProfile={(name) => {
                      setOffset(0);
                      setProfile(name);
                    }}
                  />
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={i} className="even:bg-muted/40 hover:bg-accent">
                  <td className="border-r border-b px-2 text-right text-muted-foreground">
                    {offset + i + 1}
                  </td>
                  {columns.map((col) => (
                    <td key={col.name} className="border-r border-b">
                      <CellMenu
                        column={col.name}
                        value={row[col.name]}
                        onFilter={apply}
                      >
                        <button
                          className={cn(
                            "block h-6 w-full max-w-72 truncate px-2 text-left hover:bg-primary/10",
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
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && !state.error && (
            <p className="p-4 text-center text-muted-foreground">
              {state.data
                ? "조건에 맞는 행이 없습니다."
                : "결과를 불러오는 중…"}
            </p>
          )}
        </div>
        {state.data?.profile && (
          <aside className="max-h-[380px] w-full overflow-auto border-l p-3 md:w-[260px]">
            <ColumnProfile
              profile={state.data.profile}
              total={total}
              onClose={() => setProfile(null)}
              onFilter={apply}
            />
          </aside>
        )}
      </div>
    </div>
  );
}

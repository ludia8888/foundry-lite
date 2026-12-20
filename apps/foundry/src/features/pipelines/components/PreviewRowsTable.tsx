import { ChartBar, Pin, Search } from "lucide-react";
import { PreviewColumnOrder } from "../preview-column-order";
import { useContext, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { displayCell, type PreviewRecord } from "../pipeline-preview-model";
import {
  readCell,
  sampleFields,
  sampleType,
  visibleSample,
  type SampleFilter,
  type SampleOrder,
} from "../preview-table-model";
import { PreviewColumnMenu, PreviewFilter } from "./PreviewColumnMenu";
import { PreviewColumnProfile } from "./PreviewColumnProfile";

const PAGE_SIZE = 50;

function renderCell(value: unknown, clock: Intl.DateTimeFormat | null) {
  if (value === undefined) return <span className="text-slate-400">누락</span>;
  if (value === null)
    return <span className="italic text-slate-400">NULL</span>;
  if (clock && typeof value === "string") return clock.format(new Date(value));
  return displayCell(value);
}

export function PreviewRowsTable({
  items,
}: {
  items: readonly PreviewRecord[];
}) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SampleOrder | null>(null);
  const [filter, setFilter] = useState<SampleFilter | null>(null);
  const [pin, setPin] = useState<string | null>(null);
  const [profile, setProfile] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const [timeZone, setTimeZone] = useState("");
  const headers = useRef(new Map<string, HTMLTableCellElement>());
  const schema = useContext(PreviewColumnOrder);
  const fields = useMemo(() => {
    const visible = sampleFields(items);
    if (!schema?.length) return visible;
    const positions = new Map(
      schema.map((column, index) => [column.name, index]),
    );
    return visible.sort(
      (a, b) =>
        (positions.get(a) ?? schema.length) -
        (positions.get(b) ?? schema.length),
    );
  }, [items, schema]);
  const types = useMemo(
    () => new Map(fields.map((f) => [f, sampleType(items, f)])),
    [items, fields],
  );
  const columns =
    pin == null ? fields : [pin, ...fields.filter((field) => field !== pin)];
  const matches = columns.filter((field) =>
    field.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const rows = useMemo(
    () => visibleSample(items, filter, sort),
    [items, filter, sort],
  );
  const clock = useMemo(
    () =>
      timeZone
        ? new Intl.DateTimeFormat("ko-KR", {
            timeZone,
            dateStyle: "medium",
            timeStyle: "long",
          })
        : null,
    [timeZone],
  );
  const hasTimestamp = fields.some((field) => types.get(field) === "timestamp");
  const focusColumn = (field: string) => {
    const header = headers.current.get(field);
    header?.scrollIntoView({ block: "nearest", inline: "center" });
    header?.querySelector("button")?.focus({ preventScroll: true });
  };
  const applyFilter = (next: SampleFilter | null) => {
    setFilter(next);
    setPage(0);
  };
  const applySort = (next: SampleOrder | null) => {
    setSort(next);
    setPage(0);
  };
  return (
    <section
      className="overflow-hidden border border-[#C5CBD3] bg-white text-[11px]"
      aria-label="데이터 표본"
    >
      <div className="flex min-h-8 flex-wrap items-center gap-2 border-b bg-[#F7F8FA] px-2 py-1">
        <strong>데이터 미리보기</strong>
        {filter && <PreviewFilter filter={filter} change={applyFilter} />}
        {hasTimestamp && (
          <select
            aria-label="시간대"
            className="h-6 rounded-sm border bg-white"
            value={timeZone}
            onChange={(event) => setTimeZone(event.target.value)}
          >
            <option value="">원본 시간대</option>
            <option value="Asia/Seoul">서울 (KST)</option>
            <option value="UTC">UTC</option>
            <option value="America/New_York">뉴욕</option>
            <option value="Europe/London">런던</option>
          </select>
        )}
        <span className="ml-auto text-muted-foreground">
          표본 {rows.length} / {items.length}행 · {fields.length}열
        </span>
        {rows.length > PAGE_SIZE && (
          <>
            <button
              type="button"
              className="px-1 disabled:opacity-40"
              disabled={page === 0}
              onClick={() => setPage(page - 1)}
            >
              이전
            </button>
            {page + 1} / {Math.ceil(rows.length / PAGE_SIZE)}
            <button
              type="button"
              className="px-1 disabled:opacity-40"
              disabled={(page + 1) * PAGE_SIZE >= rows.length}
              onClick={() => setPage(page + 1)}
            >
              다음
            </button>
          </>
        )}
      </div>
      <div
        className={cn(
          "grid min-w-0 grid-cols-1 md:grid-cols-[166px_minmax(0,1fr)]",
          profile !== null && "md:grid-cols-[138px_minmax(0,1fr)_238px]",
        )}
      >
        <div className="max-h-36 overflow-auto border-r md:max-h-72">
          <label className="sticky top-0 flex h-9 items-center gap-1 border-b bg-white px-2">
            <Search className="size-3 text-muted-foreground" />
            <input
              type="search"
              aria-label="미리보기 열 검색"
              className="min-w-0 flex-1"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={fields.length + "개 열 검색"}
            />
          </label>
          {!matches.length && (
            <div className="p-2 text-muted-foreground">일치하는 열 없음</div>
          )}
          {matches.map((field) => (
            <div
              key={field}
              className={cn(
                "flex h-7 items-center border-b px-1.5",
                field === profile && "bg-blue-50 text-blue-900",
              )}
            >
              <button
                type="button"
                className="flex min-w-0 flex-1 items-center gap-1 text-left hover:underline"
                aria-label={field + " 열로 이동"}
                onClick={() => focusColumn(field)}
              >
                {field === pin ? (
                  <Pin className="size-3 shrink-0" />
                ) : (
                  <span className="text-[10px] text-slate-500">
                    {types.get(field) === "number"
                      ? "123"
                      : types.get(field) === "string"
                        ? "❞"
                        : "·"}
                  </span>
                )}
                <span className="truncate" title={field}>
                  {field}
                </span>
              </button>
              <button
                type="button"
                aria-label={field + " 통계 보기"}
                aria-pressed={field === profile}
                className="rounded-sm p-1 text-slate-600 hover:bg-slate-100"
                onClick={() => setProfile(field)}
              >
                <ChartBar className="size-3.5" />
              </button>
            </div>
          ))}
        </div>
        <div className="max-h-72 min-w-0 overflow-auto">
          <table
            className="w-full border-separate border-spacing-0 whitespace-nowrap text-left"
            aria-label="미리보기 표본 행"
          >
            <thead className="sticky top-0 z-20 bg-[#F7F8FA]">
              <tr>
                <th
                  scope="col"
                  className="w-9 border-r border-b px-2 text-center text-slate-500"
                >
                  #
                </th>
                {columns.map((field) => (
                  <th
                    key={field}
                    scope="col"
                    aria-sort={
                      field === sort?.field ? sort.direction : undefined
                    }
                    ref={(element) => {
                      if (element) headers.current.set(field, element);
                      else headers.current.delete(field);
                    }}
                    className={cn(
                      "border-r border-b p-0",
                      field === pin &&
                        "sticky left-0 z-10 bg-blue-50 shadow-sm",
                    )}
                  >
                    <PreviewColumnMenu
                      field={field}
                      type={types.get(field) ?? "null"}
                      pinned={field === pin}
                      active={field === profile}
                      sort={field === sort?.field ? sort.direction : undefined}
                      changePin={setPin}
                      changeFilter={applyFilter}
                      changeSort={applySort}
                      showStats={setProfile}
                    />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows
                .slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)
                .map(({ data, source }) => (
                  <tr key={source} className="hover:bg-blue-50">
                    <th
                      scope="row"
                      className="border-r border-b bg-[#F7F8FA] px-2 text-right font-normal text-slate-500"
                    >
                      {source}
                    </th>
                    {columns.map((field) => {
                      const value = readCell(data, field);
                      return (
                        <td
                          key={field}
                          title={displayCell(value)}
                          className={cn(
                            "max-w-72 truncate border-r border-b px-2 py-1 font-mono",
                            field === profile && "bg-blue-50/60",
                            field === pin &&
                              "sticky left-0 z-10 bg-blue-50 shadow-sm",
                            types.get(field) === "number" && "text-right",
                          )}
                        >
                          {renderCell(
                            value,
                            types.get(field) === "timestamp" ? clock : null,
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
            </tbody>
          </table>
          {!rows.length && (
            <div className="p-4 text-center text-muted-foreground">
              필터에 맞는 표본이 없습니다.
            </div>
          )}
        </div>
        {profile !== null && (
          <PreviewColumnProfile
            field={profile}
            rows={rows}
            total={items.length}
            close={() => setProfile(null)}
          />
        )}
      </div>
    </section>
  );
}

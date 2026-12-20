import type { ActionBatchPreview } from "@foundry-lite/sdk";
import type {
  FoundryLiteOntologyObjectView as View,
  FoundryLiteActionParameterField as Field,
} from "@foundry-lite/sdk/react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpDown,
  BadgeCheck,
  ChevronLeft,
  ChevronRight,
  List,
  Table2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { ActionRowsState, ActionRow } from "../hooks/use-action-rows";
import { objectTitle } from "../lib/explorer-model";
import { ActionParameterInput } from "./ActionParameterInput";
import { targetIssue } from "./GroupTargets";
import { ActionTableCsv } from "./ActionTableCsv";

type ModeProps = { state: ActionRowsState; locked: boolean };
type TableProps = ModeProps & {
  allowCsv: boolean;
  inlineName?: string;
  view: View;
  plan: ActionBatchPreview | null;
  finished: boolean;
  pendingStatus?: string;
};
const size = 20;
const compact =
  "inline-flex items-center justify-center gap-1 rounded border bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:pointer-events-none disabled:opacity-40";

export function ActionInputMode({
  state,
  locked,
  compactMode,
}: ModeProps & { compactMode?: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <div
        role="group"
        aria-label="입력 방식"
        className="inline-flex gap-0.5 rounded bg-slate-100 p-0.5"
      >
        {[false, true].map((active) => (
          <button
            key={String(active)}
            type="button"
            disabled={locked}
            aria-pressed={active === state.active}
            className="inline-flex items-center gap-1.5 rounded-sm px-3 py-1.5 font-medium text-slate-600 hover:text-slate-900 aria-pressed:bg-white aria-pressed:text-blue-800 aria-pressed:shadow-sm disabled:opacity-60"
            onClick={() => state.toggle(active)}
          >
            {active ? (
              <>
                <Table2 size={14} />
                행마다 입력
              </>
            ) : (
              <>
                <List size={14} />
                같은 값
              </>
            )}
          </button>
        ))}
      </div>
      <span className={compactMode ? "sr-only" : "text-[11px] text-slate-500"}>
        {state.active
          ? "처음 열 때 공통값을 복사합니다. 두 방식의 입력은 따로 보관됩니다."
          : "현재 선택한 방식의 값만 적용합니다."}
      </span>
    </div>
  );
}

function cellProblem(field: Field) {
  if (!field.isVisible) return null;
  return (
    field.constraintError ||
    (field.isRequired && !field.hasValue ? "필수 입력" : null)
  );
}

type RowProps = ModeProps & {
  row: ActionRow;
  title: string;
  checked: boolean;
  code?: string | null;
  finished: boolean;
  pendingStatus?: string;
  position: number;
  columns: Field[];
};
function TableRow({
  row,
  title,
  columns,
  state,
  locked,
  checked,
  code,
  finished,
  pendingStatus,
  position,
}: RowProps) {
  const { objectId: id, objectVersion: version } = row.object;
  const issue = code ? targetIssue(code) : !row.valid ? "입력 확인" : null;
  const marker = (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-[11px]",
        issue
          ? "text-amber-800"
          : checked
            ? "text-emerald-700"
            : "text-slate-500",
      )}
    >
      {checked && !issue && <BadgeCheck size={14} />}
      {pendingStatus ||
        issue ||
        (finished ? "적용됨" : checked ? "통과" : "확인 전")}
    </span>
  );
  return (
    <tr className="border-t hover:bg-slate-50">
      <th
        scope="row"
        className="sticky left-0 z-10 w-20 min-w-20 max-w-44 sm:w-36 sm:min-w-28 border-r bg-white px-2.5 py-2 text-left font-medium"
      >
        {title !== id && (
          <span className="mb-0.5 block truncate" title={title}>
            {title}
          </span>
        )}
        <span className="block break-all font-mono text-[11px] text-slate-700">
          {id}
        </span>
        <span className="text-[10px] text-slate-500">
          v{version}
          {finished && " → v" + (version + 1)}
        </span>
        <span className="block sm:hidden">{marker}</span>
      </th>
      {columns.map((column, i) => {
        const field = row.form.parameterFields.find(
          (f) => f.name === column.name,
        );
        if (!field?.isVisible)
          return (
            <td key={column.name} className="px-3 text-slate-400">
              —
            </td>
          );
        const issueText = cellProblem(field);
        return (
          <td
            key={field.name}
            className="min-w-44 border-r px-2 py-1.5 align-middle"
          >
            <fieldset
              disabled={locked || !field.isEditable}
              className="min-w-0"
              data-entry={position + "-" + i}
            >
              <ActionParameterInput
                field={{ ...field, label: id + " · " + field.label }}
                onChange={(value) => state.edit(id, field.name, value)}
              />
            </fieldset>
            {issueText && (
              <div className="mt-1 max-w-[280px] text-[11px] text-amber-800">
                {issueText}
              </div>
            )}
          </td>
        );
      })}
      <td className="hidden w-28 min-w-24 px-2.5 sm:table-cell">{marker}</td>
    </tr>
  );
}

function useRowNavigation(count: number, locked: boolean) {
  const [page, setPage] = useState(0);
  const grid = useRef<HTMLTableElement>(null);
  const pending = useRef<string | null>(null);
  const start = page * size;
  const focus = (key: string) => {
    const input = grid.current?.querySelector<HTMLElement>(
      '[data-entry="' + key + '"] :is(input,select,textarea,button)',
    );
    if (input && !input.matches(":disabled")) input.focus();
  };
  useEffect(() => {
    if (pending.current !== null) {
      focus(pending.current);
      pending.current = null;
    }
  }, [page]);

  function keyDown(event: KeyboardEvent<HTMLTableElement>) {
    if (
      locked ||
      event.nativeEvent.isComposing ||
      !(event.target instanceof Element)
    )
      return;
    const key =
      event.target.closest<HTMLElement>("[data-entry]")?.dataset.entry;
    if (!key) return;
    const [row, col] = key.split("-").map(Number);
    const enter =
      event.key === "Enter" && event.target instanceof HTMLInputElement;
    const delta = enter
      ? event.shiftKey
        ? -1
        : 1
      : event.altKey
        ? ({ ArrowUp: -1, ArrowDown: 1 }[event.key] ?? 0)
        : 0;
    if (!delta) return;
    event.preventDefault();
    const next = row + delta;
    if (next < 0 || next >= count) return;
    const target = next + "-" + col;
    const at = Math.floor(next / size);
    if (at === page) focus(target);
    else {
      pending.current = target;
      setPage(at);
    }
  }
  return { grid, page, start, setPage, keyDown };
}

export function ActionRowsTable({
  state,
  allowCsv,
  inlineName,
  view,
  plan,
  locked,
  finished,
  pendingStatus,
}: TableProps) {
  const [sort, setSort] = useState<"asc" | "desc" | null>(null);
  const entries = state.rows.map((row, i) => ({
    row,
    code: plan?.targets[i]?.code,
    title: objectTitle(row.object, view),
  }));
  if (sort !== null)
    entries.sort(
      (a, b) =>
        (sort === "asc" ? 1 : -1) *
        a.row.object.objectId.localeCompare(b.row.object.objectId, "en", {
          numeric: true,
        }),
    );
  const count = entries.length;
  const { grid, page, start, setPage, keyDown } = useRowNavigation(
    count,
    locked,
  );
  const first = entries[0].row;
  const columns = first.form.parameterFields.filter((col) =>
    entries.some(({ row }) =>
      row.form.parameterFields.some((f) => f.name === col.name && f.isVisible),
    ),
  );
  const failures = entries.filter(({ row, code }) => !!code || !row.valid);
  const firstProblem = entries.findIndex(
    ({ row, code }, i) => i >= start + size && (!!code || !row.valid),
  );
  const end = Math.min(count, start + size);
  const nextIssue =
    firstProblem < 0 ? entries.indexOf(failures[0]) : firstProblem;
  const OrderIcon =
    sort === "asc" ? ArrowUp : sort === "desc" ? ArrowDown : ArrowUpDown;
  function order() {
    setSort(sort === null ? "asc" : sort === "asc" ? "desc" : null);
    setPage(0);
  }

  return (
    <section aria-label="항목별 입력표" className="min-w-0 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-semibold">
            {inlineName || view.displayName} · {count}개
          </h3>
          {failures.length > 0 ? (
            <span className="rounded-sm bg-amber-50 px-1.5 py-0.5 font-medium text-amber-800">
              확인 필요 {failures.length}개
            </span>
          ) : (
            <span className="text-slate-500">
              {pendingStatus ||
                (finished
                  ? "저장 완료"
                  : plan
                    ? "조건 확인 완료"
                    : "모든 행 입력 완료")}
            </span>
          )}
        </div>
        {!locked && allowCsv && <ActionTableCsv state={state} />}
      </div>
      <div className="max-h-[43dvh] overflow-auto rounded border border-slate-200">
        <table
          ref={grid}
          onKeyDown={keyDown}
          className="w-full border-separate border-spacing-0 text-left text-xs [&_tbody_td]:border-t [&_tbody_th]:border-t"
        >
          <caption className="sr-only">선택 항목별 입력값과 실행 조건</caption>
          <thead className="sticky top-0 z-20 bg-slate-100 text-slate-700">
            <tr>
              <th
                scope="col"
                className="sticky left-0 z-10 border-r bg-slate-100 px-2.5 py-2"
                aria-sort={
                  sort === "asc"
                    ? "ascending"
                    : sort === "desc"
                      ? "descending"
                      : "none"
                }
              >
                <button
                  type="button"
                  aria-label="대상 ID 정렬"
                  className="flex items-center gap-1.5"
                  onClick={order}
                >
                  대상 <OrderIcon size={13} />
                </button>
              </th>
              {columns.map((field) => {
                const canFill = entries.some(
                  (item) =>
                    !item.row.form.parameterFields.find(
                      (x) => x.name === field.name,
                    )?.hasValue,
                );
                return (
                  <th
                    key={field.name}
                    scope="col"
                    className="border-r px-2.5 py-2"
                    title={field.description || field.name}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span>
                        {field.label}
                        {field.isRequired && (
                          <span className="ml-1 text-red-600">*</span>
                        )}
                      </span>
                      {count > 1 && !finished && (
                        <button
                          type="button"
                          aria-label={field.label + " 첫 행 값으로 빈칸 채우기"}
                          title={
                            "첫 행(" +
                            first.object.objectId +
                            ")의 값으로 전체 빈칸 채우기"
                          }
                          disabled={locked || !field.hasValue || !canFill}
                          onClick={() =>
                            state.fillMissing(field.name, first.object.objectId)
                          }
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 disabled:text-slate-400"
                        >
                          <ArrowDownToLine size={12} />
                          빈칸 채우기
                        </button>
                      )}
                    </div>
                  </th>
                );
              })}
              <th scope="col" className="hidden px-2.5 py-2 sm:table-cell">
                상태
              </th>
            </tr>
          </thead>
          <tbody>
            {entries.slice(start, end).map((item, i) => (
              <TableRow
                key={item.row.object.objectId}
                {...item}
                state={state}
                columns={columns}
                position={start + i}
                checked={!!plan}
                pendingStatus={pendingStatus}
                finished={finished}
                locked={locked}
              />
            ))}
          </tbody>
        </table>
      </div>
      {!locked && (
        <p
          className={
            inlineName
              ? "sr-only"
              : "hidden text-[11px] text-slate-500 sm:block"
          }
        >
          Enter 다음 행 · Shift + Enter 이전 행
        </p>
      )}
      {count > size && (
        <div className="flex flex-wrap items-center justify-end gap-2 text-[11px] text-slate-600">
          {nextIssue >= 0 && (
            <button
              type="button"
              onClick={() => setPage(Math.floor(nextIssue / size))}
              className="mr-auto text-amber-800 underline"
            >
              확인할 행으로 이동
            </button>
          )}
          <span>
            {start + 1}–{end} / {count}개
          </span>
          <button
            className={compact}
            type="button"
            aria-label="이전 페이지"
            disabled={!start}
            onClick={() => setPage(page - 1)}
          >
            <ChevronLeft size={12} />
          </button>
          <button
            className={compact}
            type="button"
            aria-label="다음 페이지"
            disabled={end === count}
            onClick={() => setPage(page + 1)}
          >
            <ChevronRight size={12} />
          </button>
        </div>
      )}
    </section>
  );
}

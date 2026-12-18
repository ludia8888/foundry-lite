import { useState } from "react";
import type { StepField } from "../connected-step";
const commonTypes = [
  "VARCHAR",
  "DOUBLE",
  "BIGINT",
  "BOOLEAN",
  "TIMESTAMP",
  "DATE",
];
const control = "h-8 w-full min-w-0 rounded-sm border bg-white px-2 text-xs";

export function FieldMapping({
  columns,
  change,
}: {
  columns: readonly StepField[];
  change: (fields: StepField[]) => void;
}) {
  const [filter, setFilter] = useState("");
  const update = (index: number, patch: Partial<StepField>) =>
    change(columns.map((c, i) => (i === index ? { ...c, ...patch } : c)));
  const matches = (column: StepField) =>
    [column.source, column.name, column.type].some((value) =>
      value.toLowerCase().includes(filter.trim().toLowerCase()),
    );
  const visible = columns.filter(matches);
  const all = visible.length > 0 && visible.every((c) => c.enabled);
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 bg-slate-50 px-3 py-2">
        <input
          type="search"
          className={control + " max-w-60"}
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          placeholder="열 이름 또는 유형 검색"
          aria-label="변환할 열 검색"
        />
        <span className="text-muted-foreground">
          {columns.filter((c) => c.enabled).length} / {columns.length}열 선택
        </span>
        <button
          type="button"
          className="ml-auto text-primary disabled:opacity-50"
          disabled={!visible.length}
          onClick={() =>
            change(
              columns.map((c) => (matches(c) ? { ...c, enabled: !all } : c)),
            )
          }
        >
          {all ? "검색한 열 모두 해제" : "검색한 열 모두 선택"}
        </button>
      </div>
      <table
        className="w-full table-fixed text-left text-xs"
        aria-label="열 변환"
      >
        <thead className="sticky top-0 z-10 bg-slate-100">
          <tr>
            <th className="w-14 p-2 text-center">포함</th>
            <th className="p-2">입력 열</th>
            <th className="p-2">새 이름</th>
            <th className="w-[24%] p-2">유형</th>
          </tr>
        </thead>
        <tbody>
          {columns.map((column, index) =>
            matches(column) ? (
              <tr key={column.source} className="border-b hover:bg-blue-50">
                <td className="p-2 text-center">
                  <input
                    type="checkbox"
                    aria-label={column.source + " 포함"}
                    checked={column.enabled}
                    onChange={(event) =>
                      update(index, { enabled: event.target.checked })
                    }
                  />
                </td>
                <td className="truncate p-2 font-mono" title={column.source}>
                  {column.source}
                </td>
                <td className="p-1.5">
                  <input
                    className={control + " font-mono disabled:bg-slate-100"}
                    value={column.name}
                    aria-label={column.source + " 새 이름"}
                    disabled={!column.enabled}
                    onChange={(event) =>
                      update(index, { name: event.target.value })
                    }
                  />
                </td>
                <td className="p-1.5">
                  <select
                    aria-label={column.source + " 변환 유형"}
                    value={column.type}
                    className={control + " font-mono"}
                    disabled={!column.enabled}
                    onChange={(event) =>
                      update(index, { type: event.target.value })
                    }
                  >
                    {[...new Set([...commonTypes, column.type])].map((type) => (
                      <option key={type}>{type}</option>
                    ))}
                  </select>
                </td>
              </tr>
            ) : null,
          )}
        </tbody>
      </table>
      {!visible.length && (
        <div className="p-5 text-center text-muted-foreground">
          해당하는 입력 열이 없습니다.
        </div>
      )}
    </>
  );
}

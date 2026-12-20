import { useState } from "react";
import { CheckCircle2, CircleAlert, Search } from "lucide-react";
import {
  nodeLabel,
  type PipelineCanvasNode,
  type PipelineValidationIssue,
} from "../pipeline-model";
import {
  isUnionColumn,
  unionColumns,
  unionDifference,
  type UnionColumn,
} from "../union-columns";

function positionLabel(index: number | null, type: string | null) {
  return index == null ? "없음" : index + " · " + type;
}

function ColumnComparison({ rows }: { rows: UnionColumn[] }) {
  const [search, setSearch] = useState("");
  const [onlyChanges, setOnlyChanges] = useState(() =>
    rows.some(unionDifference),
  );
  const term = search.trim().toLowerCase();
  const visible = rows.filter(
    (item) =>
      (!onlyChanges || unionDifference(item)) &&
      item.name.toLowerCase().includes(term),
  );
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-2 border-b bg-white p-2">
        <label className="flex min-w-28 flex-1 items-center gap-1 rounded-sm border px-2">
          <Search className="size-3.5 shrink-0 text-slate-500" />
          <input
            type="search"
            aria-label="합칠 열 검색"
            placeholder={rows.length + "개 열 검색"}
            className="h-7 w-full min-w-0"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <label className="flex items-center gap-1">
          <input
            type="checkbox"
            checked={onlyChanges}
            onChange={(event) => setOnlyChanges(event.target.checked)}
          />
          다른 열만
        </label>
      </div>
      <div className="max-h-56 overflow-auto">
        <table
          aria-label="행 합치기 열 비교"
          className="w-full text-left text-xs"
        >
          <thead className="sticky top-0 z-10 bg-slate-100 text-slate-600">
            <tr>
              {["열 이름", "기준 입력", "비교 입력", "차이"].map((name) => (
                <th
                  key={name}
                  className="whitespace-nowrap px-2 py-1.5 font-medium"
                >
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map((item) => {
              const status = unionDifference(item);
              return (
                <tr
                  key={item.expectedPosition ?? "added-" + item.actualPosition}
                  className="border-t"
                >
                  <th
                    scope="row"
                    className="break-all px-2 py-1.5 font-mono font-medium"
                  >
                    {item.name}
                  </th>
                  <td className="break-all px-2">
                    {positionLabel(item.expectedPosition, item.expectedType)}
                  </td>
                  <td className="break-all px-2">
                    {positionLabel(item.actualPosition, item.actualType)}
                  </td>
                  <td
                    className={
                      "whitespace-nowrap px-2 font-medium " +
                      (status
                        ? "bg-amber-50 text-amber-900"
                        : "text-emerald-700")
                    }
                  >
                    {status || "일치"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!visible.length && (
          <p className="px-3 py-5 text-center text-slate-600">
            조건에 맞는 열이 없습니다.
          </p>
        )}
      </div>
    </div>
  );
}

export function UnionInputs({
  source,
  others,
}: {
  source: PipelineCanvasNode;
  others: PipelineCanvasNode[];
}) {
  const [selected, setSelected] = useState("");
  const inputs = others.map((node) => {
    const rows = unionColumns(source.schema, node.schema);
    const count = rows.filter(unionDifference).length;
    return {
      node,
      rows,
      count,
      known: !!source.schema?.length && !!node.schema?.length,
    };
  });
  const active =
    inputs.find((item) => item.node.id === selected) ??
    inputs.find((item) => item.count || !item.known) ??
    inputs[0];
  if (!active) return null;
  return (
    <section
      aria-label="입력별 열 비교"
      className="grid min-w-0 overflow-hidden rounded-sm border sm:grid-cols-[190px_minmax(0,1fr)]"
    >
      <div className="min-w-0 border-b bg-slate-50 sm:border-b-0 sm:border-r">
        <div className="break-all border-b px-2 py-2.5 font-medium">
          기준 · {nodeLabel(source)}
        </div>
        <div
          role="group"
          aria-label="비교할 입력"
          className="max-h-36 overflow-auto sm:max-h-56"
        >
          {inputs.map(({ node, count, known }, i) => (
            <button
              type="button"
              key={node.id}
              aria-pressed={node.id === active.node.id}
              onClick={() => setSelected(node.id)}
              className="flex w-full items-center gap-1.5 border-l-2 border-transparent px-2 py-2 text-left hover:bg-slate-100 aria-pressed:border-blue-600 aria-pressed:bg-blue-100"
            >
              {known && !count ? (
                <CheckCircle2 className="size-3.5 shrink-0 text-emerald-700" />
              ) : (
                <CircleAlert className="size-3.5 shrink-0 text-amber-700" />
              )}
              <span
                title={nodeLabel(node) + " · " + node.id}
                className="min-w-0 flex-1 truncate"
              >
                {i + 2}. {nodeLabel(node)}
              </span>
              <span className="shrink-0 font-medium">
                {!known ? "확인 필요" : count ? count + "열 차이" : "일치"}
              </span>
            </button>
          ))}
        </div>
      </div>
      {active.known ? (
        <ColumnComparison key={active.node.id} rows={active.rows} />
      ) : (
        <p className="p-4">
          기준 또는 비교 입력의 열 정보를 확인할 수 없습니다. 입력을 다시
          확인하세요.
        </p>
      )}
    </section>
  );
}

export function UnionSourceIssue({
  issue,
}: {
  issue: PipelineValidationIssue;
}) {
  const rows = Array.isArray(issue.columnDifferences)
    ? issue.columnDifferences.filter(isUnionColumn)
    : [];
  const total =
    typeof issue.differenceCount === "number"
      ? issue.differenceCount
      : rows.length;
  return (
    <div className="space-y-1 break-all text-[11px]">
      <strong>
        행 합치기 · {String(issue.actualSource)} 입력의 {total}개 열이{" "}
        {String(issue.expectedSource)} 기준과 다릅니다.
      </strong>
      <ul className="max-h-44 overflow-auto">
        {rows.map((item, i) => (
          <li className="border-t py-1" key={i}>
            {item.name} · {unionDifference(item)}
            <br />
            {positionLabel(item.expectedPosition, item.expectedType)} →{" "}
            {positionLabel(item.actualPosition, item.actualType)}
          </li>
        ))}
      </ul>
      {total > rows.length && (
        <p>
          전체 {total}개 중 처음 {rows.length}개를 표시합니다.
        </p>
      )}
    </div>
  );
}

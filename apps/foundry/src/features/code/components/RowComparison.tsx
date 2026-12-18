import { useState } from "react";
import { RefreshCw } from "lucide-react";
import type {
  CodeBuild,
  CodeComparison,
  CodeRowDelta,
} from "@foundry-lite/sdk";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import { ErrorState } from "@/components/shared/ErrorState";
import { useScreenQuery } from "@/lib/use-screen-query";
import { formatCellValue } from "../../datasets/dataset-schema";
import { shortId } from "../use-review-workspace";
import type { ImpactRow } from "../impact-model";

type Target = Pick<CodeComparison, "source" | "name"> & {
  label: string;
  columns: string[];
};
const kinds = {
  added: "추가",
  removed: "삭제",
  modified: "변경",
  same: "유지",
};
function cell(values: Record<string, unknown>, name: string) {
  if (!Object.hasOwn(values, name))
    return <span className="text-muted-foreground">없음</span>;
  return values[name] == null ? <i>NULL</i> : formatCellValue(values[name]);
}

function Difference({ delta }: { delta: CodeRowDelta }) {
  return (
    <tr>
      <td className="align-top font-mono">{formatCellValue(delta.key)}</td>
      <td className="align-top">
        <span
          className={
            "cr-delta " +
            (delta.kind === "added"
              ? "cr-added"
              : delta.kind === "removed"
                ? "cr-removed"
                : "bg-amber-100 text-amber-900")
          }
        >
          {kinds[delta.kind]}
        </span>
      </td>
      <td colSpan={3}>
        {delta.columns.map((name) => (
          <div
            key={name}
            className="grid grid-cols-3 gap-3 py-1 break-all font-mono"
          >
            <span>{name}</span>
            <span>{cell(delta.before, name)}</span>
            <span>{cell(delta.after, name)}</span>
          </div>
        ))}
      </td>
    </tr>
  );
}

function KeyComparison({
  target,
  build,
}: {
  target: Target;
  build: CodeBuild;
}) {
  const client = useFoundryLiteClient();
  const [key, setKey] = useState(
    target.columns.find((name) => /(^id$|_id$)/i.test(name)) ??
      target.columns[0] ??
      "",
  );
  const [filter, setFilter] = useState("");
  const [limit, setLimit] = useState(50);
  const { name, source } = target;
  const query = { name, source, key };
  const state = useScreenQuery(
    ["code", "compare", build.branchId, build.id, query],
    () => client.code.compareRows(build.branchId, build.id, query),
    { enabled: !!key },
  );
  const data = state.data;
  const rows = data?.changes.filter((d) => !filter || d.kind === filter) ?? [];
  if (!key) return <p className="p-3">함께 사용할 수 있는 열이 없습니다.</p>;
  return (
    <>
      <div className="flex flex-wrap items-center gap-3 px-3 pb-3">
        <label>
          기준 열{" "}
          <select
            className="cr-input"
            value={key}
            onChange={(e) => {
              setKey(e.target.value);
              setFilter("");
              setLimit(50);
            }}
          >
            {target.columns.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <span className="text-muted-foreground">
          중복과 빈 값이 없는 열로 양쪽 각 1,000행까지 비교합니다.
        </span>
        <button
          className="cr-btn ml-auto"
          aria-label="행 비교 새로고침"
          onClick={() => void state.reload()}
        >
          <RefreshCw size={13} />
        </button>
      </div>
      {state.isLoading && <p className="p-3">행을 비교하는 중…</p>}
      {state.error && (
        <ErrorState error={state.error} onRetry={() => void state.reload()} />
      )}
      {data && (
        <>
          <div className="flex flex-wrap items-center gap-3 border-y bg-muted/40 px-3 py-2">
            <strong>차이 {data.changes.length}행</strong>
            {Object.entries(kinds).map(([id, label]) => (
              <span key={id}>
                {label} {data.counts[id as keyof typeof kinds]}
              </span>
            ))}
            <select
              className="cr-input ml-auto"
              aria-label="변경 유형"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              <option value="">모든 변경</option>
              <option value="modified">변경</option>
              <option value="added">추가</option>
              <option value="removed">삭제</option>
            </select>
          </div>
          <div className="max-h-96 overflow-auto">
            <table
              className="cr-impact-table min-w-[620px]"
              aria-label="행 변경 내역"
            >
              <thead className="sticky top-0 bg-card">
                <tr>
                  <th className="w-32">{key}</th>
                  <th className="w-20">상태</th>
                  <th className="w-1/4">열</th>
                  <th title={data.beforeVersion}>
                    {source === "input" ? "빌드 당시" : "분기 기준"} ·{" "}
                    {shortId(data.beforeVersion)}
                  </th>
                  <th title={data.afterVersion}>
                    {source === "input" ? "현재 입력" : "변경 후"} ·{" "}
                    {shortId(data.afterVersion)}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, limit).map((d) => (
                  <Difference key={JSON.stringify(d.key)} delta={d} />
                ))}
              </tbody>
            </table>
            {!rows.length && (
              <p className="p-4 text-muted-foreground">
                {data.changes.length
                  ? "선택한 유형의 차이가 없습니다."
                  : "두 버전의 행이 모두 같습니다."}
              </p>
            )}
            {rows.length > limit && (
              <button
                className="cr-link m-3"
                onClick={() => setLimit(limit + 50)}
              >
                다음 50행 보기
              </button>
            )}
          </div>
        </>
      )}
    </>
  );
}

export function RowComparison({
  row,
  build,
}: {
  row: ImpactRow;
  build: CodeBuild;
}) {
  const { head, base } = row.pair;
  const targets: Target[] = [];
  if (head && base)
    targets.push({
      source: "output",
      name: head.apiName,
      label: "출력 · " + head.datasetRef,
      columns: Object.keys(head.columns).filter((c) =>
        Object.hasOwn(base.columns, c),
      ),
    });
  const refs = new Set([
    ...Object.keys(head?.inputs ?? {}),
    ...Object.keys(base?.inputs ?? {}),
  ]);
  for (const ref of refs) {
    const pinned = build.inputs[ref];
    if (
      pinned &&
      [head, base].some((side) => side?.inputs[ref] === pinned.versionId)
    )
      targets.push({
        source: "input",
        name: ref,
        label: "입력 · " + ref,
        columns: pinned.columns,
      });
  }
  const [index, setIndex] = useState(0);
  const target = targets[index];
  if (!target)
    return (
      <p className="p-4">
        같은 빌드에서 양쪽 출력을 계산하거나 원본 입력이 있는 단계를 선택하세요.
      </p>
    );
  return (
    <section aria-label="행 비교 설정">
      <div className="flex flex-wrap items-center gap-3 p-3">
        <label>
          비교 대상{" "}
          <select
            className="cr-input"
            value={index}
            onChange={(e) => setIndex(Number(e.target.value))}
          >
            {targets.map((t, i) => (
              <option key={t.label} value={i}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        {target.source === "input"
          ? "빌드 당시 사용한 입력과 현재 버전을 비교합니다."
          : "같은 빌드의 변경 전후 결과를 비교합니다."}
      </div>
      <KeyComparison key={index} target={target} build={build} />
    </section>
  );
}

import { useState } from "react";
import {
  KeyColumns,
  VersionChoice,
  ComparedVersion,
} from "./ComparisonControls";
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
const issues = new Map<string, string>([
  [
    "duplicate",
    "같은 기준값을 가진 행이 있습니다. 다른 열을 추가하거나 기준을 변경하세요.",
  ],
  [
    "empty_or_nested",
    "기준 열에 빈 값이나 목록이 있습니다. 값이 채워진 열을 선택하세요.",
  ],
  ["missing_column", "두 버전에 모두 있는 열을 선택하세요."],
  [
    "too_many_rows",
    "한쪽 데이터가 1,000행을 넘습니다. SQL Studio에서 범위를 좁혀 확인하세요.",
  ],
  ["incomplete", "전체 행을 읽지 못해 비교를 중단했습니다."],
]);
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

function Identity({ value, keys }: { value: unknown; keys: string[] }) {
  if (!value || typeof value !== "object" || keys.length === 1)
    return <>{formatCellValue(value)}</>;
  return (
    <>
      {keys.map((k) => (
        <div className="break-all" key={k}>
          <span className="font-sans text-muted-foreground">{k} · </span>
          {formatCellValue((value as Record<string, unknown>)[k])}
        </div>
      ))}
    </>
  );
}

function Difference({
  delta,
  keys,
  column,
}: {
  delta: CodeRowDelta;
  keys: string[];
  column: string;
}) {
  return (
    <tr>
      <td className="align-top break-all font-mono">
        <Identity value={delta.key} keys={keys} />
      </td>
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
        {delta.columns
          .filter((name) => !column || name === column)
          .map((name) => (
            <div
              key={name}
              className="cr-change-values grid grid-cols-3 gap-3 py-1 break-all font-mono"
            >
              <span>{name}</span>
              <span>
                <small className="cr-change-side">이전</small>
                {cell(delta.before, name)}
              </span>
              <span>
                <small className="cr-change-side">비교</small>
                {cell(delta.after, name)}
              </span>
            </div>
          ))}
      </td>
    </tr>
  );
}

export function PinnedComparison({
  build,
  name,
}: {
  build: CodeBuild;
  name: string;
}) {
  const pinned = build.inputs[name];
  if (!pinned) return null;
  return (
    <section className="min-w-0 pt-3" aria-label="고정 입력 행 비교">
      <KeyComparison
        key={JSON.stringify([build.id, name])}
        build={build}
        target={{ source: "input", name, label: name, columns: pinned.columns }}
      />
    </section>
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
  const { name, source, columns } = target;
  const suggested = source === "input" ? build.inputKeys?.[name] : undefined;
  const [keys, setKeys] = useState<string[]>(() => {
    if (suggested?.length) return suggested;
    return columns.length
      ? [columns.find((name) => /(^id$|_id$)/i.test(name)) ?? columns[0]]
      : [];
  });
  const [version, setVersion] = useState("");
  const isInput = source === "input";
  const history = useScreenQuery(
    ["code", "inputHistory", build.id, name],
    () => {
      const split = name.indexOf(".");
      return client.datasets.versions(
        name.slice(0, split),
        name.slice(split + 1),
      );
    },
    { enabled: isInput },
  );
  if (!keys.length)
    return <p className="p-3">함께 사용할 수 있는 열이 없습니다.</p>;
  return (
    <>
      {isInput && (
        <VersionChoice
          versions={history.data ?? []}
          selected={version}
          change={setVersion}
          loading={history.isLoading}
          failed={!!history.error}
          build={build}
          name={name}
        />
      )}
      <div className="space-y-2 px-3 pb-3">
        <KeyColumns columns={columns} keys={keys} change={setKeys} />
        {suggested?.length && suggested.join("\0") !== keys.join("\0") ? (
          <button
            type="button"
            className="cr-link break-all"
            onClick={() => setKeys(suggested)}
          >
            원본 기본 키 사용 · {suggested.join(" + ")}
          </button>
        ) : null}
        <p className="text-muted-foreground">
          최대 4개 열을 조합해 빈 값과 중복 없이 각 행을 구분합니다. 버전당 최대
          1,000행까지 비교합니다.
        </p>
      </div>
      <ComparisonResults
        key={JSON.stringify([build.id, name, keys, version])}
        build={build}
        keys={keys}
        source={source}
        name={name}
        version={version}
        refreshHistory={() => {
          if (isInput) void history.reload();
        }}
      />
    </>
  );
}

function ComparisonResults({
  build,
  keys,
  source,
  name,
  version,
  refreshHistory,
}: {
  build: CodeBuild;
  keys: string[];
  source: CodeComparison["source"];
  name: string;
  version: string;
  refreshHistory: () => void;
}) {
  const client = useFoundryLiteClient();
  const [filter, setFilter] = useState("");
  const [column, setColumn] = useState("");
  const [limit, setLimit] = useState(50);
  const query = {
    name,
    source,
    key: keys[0],
    additionalKeys: keys.slice(1),
    inputVersion: version || undefined,
  };
  const state = useScreenQuery(
    ["code", "compare", build.branchId, build.id, query],
    () => client.code.compareRows(build.branchId, build.id, query),
  );
  const data = state.data;
  const fields = [
    ...new Set(data?.changes.flatMap((row) => row.columns)),
  ].sort();
  const rows =
    data?.changes.filter(
      (d) =>
        (!filter || d.kind === filter) &&
        (!column || d.columns.includes(column)),
    ) ?? [];
  const issue = issues.get(String(state.error?.details.comparisonIssue));
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-t px-3 py-2">
        {data && source === "input" && (
          <ComparedVersion
            name={name}
            id={data.afterVersion}
            label={version ? "선택한 입력 열기" : "현재 입력 열기"}
          />
        )}
        {state.isRefreshing && <span role="status">새로고침 중…</span>}
        <button
          className="cr-btn ml-auto"
          aria-label="행 비교 새로고침"
          disabled={state.isRefreshing || state.isLoading}
          onClick={() => {
            setColumn("");
            setFilter("");
            setLimit(50);
            refreshHistory();
            void state.reload();
          }}
        >
          <RefreshCw size={13} />
          새로고침
        </button>
      </div>
      {state.isLoading && <p className="p-3">행을 비교하는 중…</p>}
      {issue ? (
        <p
          className="border-y border-amber-200 bg-amber-50 px-3 py-2 text-amber-950"
          role="alert"
        >
          {issue}
        </p>
      ) : (
        state.error && (
          <ErrorState error={state.error} onRetry={() => void state.reload()} />
        )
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
            {(filter || column) && (
              <span role="status">표시 {rows.length}행</span>
            )}
            <select
              className="cr-input ml-auto max-w-full"
              aria-label="변경된 열"
              value={column}
              onChange={(e) => {
                setColumn(e.target.value);
                setLimit(50);
              }}
            >
              <option value="">모든 열</option>
              {fields.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
            <select
              className="cr-input"
              aria-label="변경 유형"
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value);
                setLimit(50);
              }}
            >
              <option value="">모든 변경</option>
              <option value="modified">변경</option>
              <option value="added">추가</option>
              <option value="removed">삭제</option>
            </select>
          </div>
          <div className="cr-change-list max-h-96 overflow-auto">
            <table
              className="cr-impact-table min-w-[620px]"
              aria-label="행 변경 내역"
            >
              <thead className="sticky top-0 bg-card">
                <tr>
                  <th className="w-32 break-all">{keys.join(" + ")}</th>
                  <th className="w-20">상태</th>
                  <th className="w-1/4">열</th>
                  <th title={data.beforeVersion}>
                    {source === "input" ? "빌드 당시" : "분기 기준"} ·{" "}
                    {shortId(data.beforeVersion)}
                  </th>
                  <th title={data.afterVersion}>
                    {source === "input"
                      ? version
                        ? "선택한 입력"
                        : "현재 입력"
                      : "변경 후"}{" "}
                    · {shortId(data.afterVersion)}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, limit).map((d) => (
                  <Difference
                    key={JSON.stringify(d.key)}
                    delta={d}
                    keys={keys}
                    column={column}
                  />
                ))}
              </tbody>
            </table>
            {!rows.length && (
              <p className="p-4 text-muted-foreground">
                {data.changes.length
                  ? "선택한 조건에 맞는 차이가 없습니다."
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
          ? "빌드 당시 입력을 최신 버전이나 이전 버전과 비교합니다."
          : "같은 빌드의 변경 전후 결과를 비교합니다."}
      </div>
      <KeyComparison
        key={JSON.stringify([build.id, target.source, target.name])}
        target={target}
        build={build}
      />
    </section>
  );
}

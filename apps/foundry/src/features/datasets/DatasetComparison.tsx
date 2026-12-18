import type {
  Dataset,
  DatasetInspectionPayload,
  DatasetVersion,
} from "@foundry-lite/sdk";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import { BarChart3, GitCompareArrows } from "lucide-react";
import { useState } from "react";

import { ErrorState } from "@/components/shared/ErrorState";
import { LoadingState } from "@/components/shared/LoadingState";
import { cn } from "@/lib/utils";
import { ColumnProfile } from "./ColumnProfile";
import {
  formatByteSize,
  formatRowCount,
  formatTimestamp,
  parsePrimaryKey,
  parseSchemaColumns,
  type SchemaColumn,
} from "./dataset-schema";
import type { DatasetExplorerState } from "./use-dataset-explorer";
import { useScreenQuery } from "./use-screen-query";

function byNewest(a: DatasetVersion, b: DatasetVersion) {
  return b.version_number - a.version_number;
}
const selector = "h-8 min-w-0 max-w-full rounded border bg-card px-2 text-xs";
function versionLabel(v: DatasetVersion) {
  return `${v.branch} · v${v.version_number} · ${formatTimestamp(v.created_at)}`;
}

export function DatasetComparison({
  explorer,
}: {
  explorer: DatasetExplorerState;
}) {
  const client = useFoundryLiteClient();
  const source = explorer.selectedDataset;
  const left = explorer.inspection;
  const [targetId, setTargetId] = useState(source?.id ?? "");
  const [versionId, setVersionId] = useState("");
  const target = explorer.datasets.find((dataset) => dataset.id === targetId);
  const same = source?.id === targetId;
  const selectedVersions = useScreenQuery(
    ["compare-versions", targetId],
    () => client.datasets.versions(target!.namespace, target!.name),
    { enabled: !!target && !same },
  );
  const versions = (same ? explorer.versions : (selectedVersions.data ?? []))
    .filter((v) => v.id !== left?.version.id)
    .sort(byNewest);
  const targetVersion = versions.find((v) => v.id === versionId) ?? versions[0];
  const right = useScreenQuery(
    ["compare-inspection", targetId, targetVersion?.id],
    () =>
      client.datasets.inspect(target!.namespace, target!.name, {
        version: targetVersion.id,
      }),
    { enabled: !!targetVersion && !!target },
  );
  if (!source || !left)
    return (
      <p className="p-2 text-xs">비교하려면 먼저 저장된 버전을 선택하세요.</p>
    );

  return (
    <section className="space-y-3 text-xs" aria-label="데이터셋 비교">
      <div className="flex flex-wrap items-center gap-2 rounded border bg-card p-3">
        <span className="font-semibold">
          {left.dataset} · v{left.version.version_number}
        </span>
        <GitCompareArrows className="size-4 text-muted-foreground" />
        <select
          value={targetId}
          className={selector}
          aria-label="비교 데이터셋"
          onChange={(e) => {
            setTargetId(e.target.value);
            setVersionId("");
          }}
        >
          {explorer.datasets.map((d) => (
            <option key={d.id} value={d.id}>
              {d.namespace}.{d.name}
            </option>
          ))}
        </select>
        {versions.length > 0 && (
          <select
            aria-label="비교 버전"
            className={selector}
            value={targetVersion.id}
            onChange={(e) => setVersionId(e.target.value)}
          >
            {versions.map((v) => (
              <option key={v.id} value={v.id}>
                {versionLabel(v)}
              </option>
            ))}
          </select>
        )}
      </div>
      {selectedVersions.error && (
        <ErrorState
          error={selectedVersions.error}
          onRetry={selectedVersions.reload}
        />
      )}
      {right.error && <ErrorState error={right.error} onRetry={right.reload} />}
      {(selectedVersions.isLoading || right.isLoading) && (
        <LoadingState rowCount={5} />
      )}
      {!targetVersion &&
        !selectedVersions.isLoading &&
        !selectedVersions.error && (
          <p className="p-2 text-muted-foreground">
            {same
              ? "이 데이터셋은 버전이 하나입니다. 위 목록에서 다른 데이터셋을 선택하세요."
              : "선택한 데이터셋에 저장된 버전이 없습니다."}
          </p>
        )}
      {right.data && target && (
        <ComparisonTable
          key={right.data.version.id}
          left={left}
          right={right.data}
          source={source}
          target={target}
        />
      )}
    </section>
  );
}

function field(column: SchemaColumn | undefined, primary: string[]) {
  if (!column) return "—";
  return [
    column.type,
    primary.includes(column.name)
      ? "PK " + (primary.indexOf(column.name) + 1)
      : "",
    column.nullable ? "" : "not null",
  ]
    .filter(Boolean)
    .join(" · ");
}

function ComparisonTable({
  left,
  right,
  source,
  target,
}: {
  left: DatasetInspectionPayload;
  right: DatasetInspectionPayload;
  source: Dataset;
  target: Dataset;
}) {
  const [selected, setSelected] = useState("");
  const [changesOnly, setChangesOnly] = useState(false);
  const a = parseSchemaColumns(left.schema);
  const b = parseSchemaColumns(right.schema);
  const aFields = new Map(a.map((c) => [c.name, c]));
  const bFields = new Map(b.map((c) => [c.name, c]));
  const aKey = parsePrimaryKey(left.schema);
  const bKey = parsePrimaryKey(right.schema);
  const columns = [...new Set([...aFields.keys(), ...bFields.keys()])].map(
    (name) => {
      const valueA = field(aFields.get(name), aKey);
      const valueB = field(bFields.get(name), bKey);
      const status = !aFields.has(name)
        ? "오른쪽만"
        : !bFields.has(name)
          ? "왼쪽만"
          : valueA !== valueB
            ? "정의 변경"
            : "동일";
      return { name, valueA, valueB, status };
    },
  );
  const changed = columns.filter((c) => c.status !== "동일");
  const visible = changesOnly ? changed : columns;
  const overview: Array<[string, string | number, string | number, boolean?]> =
    [
      [
        "행 수",
        formatRowCount(left.version.row_count),
        formatRowCount(right.version.row_count),
      ],
      ["컬럼", a.length, b.length],
      [
        "크기",
        formatByteSize(left.version.byte_size),
        formatByteSize(right.version.byte_size),
        left.version.byte_size === right.version.byte_size,
      ],
      ["파일", left.manifest.files.length, right.manifest.files.length],
      ["기본 키", aKey.join(", ") || "—", bKey.join(", ") || "—"],
    ];

  return (
    <div
      className={cn(
        "grid gap-3",
        selected && "xl:grid-cols-[minmax(0,1.4fr)_minmax(440px,1fr)]",
      )}
    >
      <div className="overflow-auto rounded border bg-card">
        <table className="w-full text-left whitespace-nowrap tabular-nums [&_td]:border-b [&_td]:px-3 [&_td]:py-2 [&_th]:border-b [&_th]:px-3 [&_th]:py-2">
          <thead className="bg-secondary">
            <tr>
              <th>항목</th>
              <th>
                {left.dataset} · v{left.version.version_number}
              </th>
              <th>
                {right.dataset} · v{right.version.version_number}
              </th>
              <th>비교</th>
            </tr>
          </thead>
          <tbody>
            {overview.map(([label, l, r, identical]) => (
              <tr key={label}>
                <th>{label}</th>
                <td>{l}</td>
                <td>{r}</td>
                <td
                  className={
                    (identical ?? l === r)
                      ? "text-muted-foreground"
                      : "text-primary"
                  }
                >
                  {(identical ?? l === r) ? "동일" : "다름"}
                </td>
              </tr>
            ))}
            <tr className="bg-secondary">
              <th colSpan={4}>
                <div className="flex items-center justify-between gap-3">
                  <span>컬럼 정의 · 차이 {changed.length}개</span>
                  <label className="flex cursor-pointer items-center gap-1.5 font-normal">
                    <input
                      type="checkbox"
                      checked={changesOnly}
                      onChange={(e) => setChangesOnly(e.target.checked)}
                    />
                    차이만 표시
                  </label>
                </div>
              </th>
            </tr>
            {visible.map(({ name, valueA, valueB, status }) => (
              <tr
                key={name}
                className={
                  selected === name ? "bg-accent" : "hover:bg-secondary/60"
                }
              >
                <th>
                  <button
                    className="flex items-center gap-1 text-primary hover:underline"
                    type="button"
                    aria-label={name + " 분포 비교"}
                    onClick={() => setSelected(selected === name ? "" : name)}
                  >
                    <BarChart3 className="size-3.5" />
                    {name}
                  </button>
                </th>
                <td>{valueA}</td>
                <td>{valueB}</td>
                <td
                  className={
                    status === "동일" ? "text-muted-foreground" : "text-primary"
                  }
                >
                  {status}
                </td>
              </tr>
            ))}
            {visible.length === 0 && (
              <tr>
                <td colSpan={4}>컬럼 정의가 같습니다.</td>
              </tr>
            )}
          </tbody>
        </table>
        <p className="p-3 text-muted-foreground">
          컬럼 이름을 누르면 두 버전의 전체 값 분포가 열립니다. 같은 컬럼
          정의에서도 저장된 값은 다를 수 있습니다.
        </p>
      </div>
      {selected && (
        <div className="grid content-start gap-2 sm:grid-cols-2">
          <ComparisonProfile
            dataset={source}
            version={left.version}
            column={aFields.get(selected)}
          />
          <ComparisonProfile
            dataset={target}
            version={right.version}
            column={bFields.get(selected)}
          />
        </div>
      )}
    </div>
  );
}

function ComparisonProfile({
  dataset,
  version,
  column,
}: {
  dataset: Dataset;
  version: DatasetVersion;
  column?: SchemaColumn;
}) {
  const client = useFoundryLiteClient();
  const result = useScreenQuery(
    ["compare-profile", version.id, column?.name],
    () =>
      client.datasets.explore(dataset.namespace, dataset.name, {
        version: version.id,
        profile: column?.name,
        limit: 1,
      }),
    { enabled: !!column },
  );
  return (
    <div className="min-w-0 overflow-hidden rounded border bg-card">
      <div className="truncate border-b bg-secondary px-3 py-2 font-semibold">
        {dataset.namespace}.{dataset.name} · v{version.version_number}
      </div>
      {!column && <p className="p-3">이 버전에는 해당 컬럼이 없습니다.</p>}
      {result.error && (
        <ErrorState error={result.error} onRetry={result.reload} />
      )}
      {result.isLoading && <LoadingState rowCount={3} className="p-3" />}
      {result.data?.profile && (
        <ColumnProfile
          profile={result.data.profile}
          total={result.data.filteredRowCount}
        />
      )}
    </div>
  );
}

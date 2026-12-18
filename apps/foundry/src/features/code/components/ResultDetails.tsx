import { useState } from "react";
import { Link } from "react-router";
import type { CodeBuild } from "@foundry-lite/sdk";
import {
  Table2,
  FileCode2,
  Columns3,
  Rows3,
  Database,
  CheckCircle2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { datasetPreviewHref } from "../code-model";
import { schemaDelta, type ImpactRow } from "../impact-model";
import { shortId } from "../use-review-workspace";
import { RowComparison } from "./RowComparison";
import { BuildPreview } from "./BuildPreview";
import { FileReview } from "./FileReview";
import type { RepoProps } from "./RepositoryNavigation";

export function DeltaLabel({ row }: { row: ImpactRow }) {
  const delta = schemaDelta(row);
  if (!delta) return <span className="text-muted-foreground">비교 전</span>;
  if (!row.node.baseDatasetRef)
    return (
      <span className="text-emerald-700 dark:text-green-400">
        열 {delta.length}개 추가
      </span>
    );
  const changed = delta.filter((d) => d.kind !== "same").length;
  return changed ? (
    <span className="font-medium text-amber-700 dark:text-amber-400">
      열 {changed}개 변경
    </span>
  ) : (
    <span>변경 없음</span>
  );
}
export function SchemaComparison({ row }: { row: ImpactRow }) {
  const [all, setAll] = useState(false);
  const delta = schemaDelta(row);
  if (!delta)
    return (
      <div className="p-4 text-muted-foreground">
        두 결과를 같은 빌드에서 계산하면 열 이름과 형식을 비교할 수 있습니다.
      </div>
    );
  const changed = delta.filter((d) => d.kind !== "same");
  return (
    <div>
      {row.node.baseDatasetRef &&
        row.node.baseDatasetRef !== row.node.datasetRef && (
          <p className="border-b px-3 py-2">
            출력 변경 · {row.node.baseDatasetRef} → {row.node.datasetRef}
          </p>
        )}
      <div className="flex items-center justify-between border-b px-3 py-2">
        <span>
          {delta.length}개 열 중 {changed.length}개 변경
        </span>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={!all} onChange={() => setAll(!all)} />
          변경된 열만
        </label>
      </div>
      <div className="max-h-[300px] overflow-auto">
        <table className="cr-impact-table" aria-label="열 변경 내역">
          <thead>
            <tr>
              <th>열 이름</th>
              <th>분기 기준</th>
              <th>변경 후</th>
              <th>상태</th>
            </tr>
          </thead>
          <tbody>
            {(all ? delta : changed).map((d) => (
              <tr key={d.name}>
                <td className="font-mono">{d.name}</td>
                <td>{d.before ?? "—"}</td>
                <td>{d.after ?? "—"}</td>
                <td>
                  <span
                    className={cn(
                      "cr-delta",
                      d.kind === "added"
                        ? "cr-added"
                        : d.kind === "removed"
                          ? "cr-removed"
                          : d.kind === "changed"
                            ? "bg-amber-100 text-amber-900"
                            : "bg-muted",
                    )}
                  >
                    {d.kind === "added"
                      ? "추가"
                      : d.kind === "removed"
                        ? "삭제"
                        : d.kind === "changed"
                          ? "형식 변경"
                          : "유지"}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!all && !changed.length && (
          <p className="p-4 text-muted-foreground">변경된 열이 없습니다.</p>
        )}
      </div>
    </div>
  );
}

export function ResultDetails({
  row,
  build,
  repo,
  start = "schema",
}: RepoProps & { row: ImpactRow; build: CodeBuild | null; start?: string }) {
  const {
    node,
    pair: { head, base },
  } = row;
  const [tab, setTab] = useState(start);
  const file = repo.pull?.files.find((f) => f.apiName === node.apiName);
  const output = tab === "head" ? head : tab === "base" ? base : null;
  const checks = head?.checks;
  const sections = [
    { id: "schema", name: "열 비교", icon: Columns3 },
    { id: "rows", name: "행 비교", icon: Rows3, disabled: !head && !base },
    { id: "head", name: "변경 후 데이터", icon: Table2, disabled: !head },
    { id: "base", name: "분기 기준 데이터", icon: Table2, disabled: !base },
    { id: "code", name: "코드", icon: FileCode2 },
    { id: "checks", name: "품질 검사", icon: CheckCircle2 },
    { id: "inputs", name: "입력 버전", icon: Database },
  ];
  return (
    <div className="min-w-0 overflow-hidden bg-card">
      <nav
        aria-label={node.datasetRef + " 상세"}
        className="cr-analysis-nav px-2"
      >
        {sections.map((s) => (
          <button
            key={s.id}
            aria-current={tab === s.id ? "page" : undefined}
            onClick={() => setTab(s.id)}
            disabled={s.disabled}
          >
            <s.icon size={13} />
            {s.name}
          </button>
        ))}
      </nav>
      {tab === "schema" && <SchemaComparison row={row} />}
      {tab === "rows" && build && <RowComparison row={row} build={build} />}
      {output && build && (
        <BuildPreview key={output.versionId} output={output} build={build} />
      )}
      {tab === "code" &&
        (file && repo.pull ? (
          <FileReview repo={repo} file={file} detail={repo.pull} />
        ) : (
          <button
            className="cr-link m-4"
            onClick={() =>
              repo.editBranch(
                repo.pull?.branch.id ?? repo.branchId,
                node.apiName,
                repo.pull?.pullRequest.commitId ?? repo.details?.commit.id,
              )
            }
          >
            {node.apiName}.sql 열기
          </button>
        ))}
      {tab === "checks" && (
        <div className="divide-y">
          {node.checks.map((type, i) => (
            <p key={i} className="flex justify-between px-3 py-2">
              <code>{type}</code>
              <span>
                {checks?.[i]?.status ??
                  (build?.failure?.apiName === node.apiName &&
                  type === build.failure.check
                    ? "실패"
                    : "확인 전")}
              </span>
            </p>
          ))}
          {!node.checks.length && (
            <p className="p-4 text-muted-foreground">
              설정된 품질 규칙이 없습니다.
            </p>
          )}
        </div>
      )}
      {tab === "inputs" && (
        <div className="divide-y">
          {([head, base] as const).map(
            (side, i) =>
              side &&
              Object.entries(side.inputs).map(([ref, id]) => (
                <div key={i + ref} className="flex flex-wrap gap-3 px-3 py-2">
                  <span className="min-w-20 text-muted-foreground">
                    {i ? "분기 기준" : "변경 후"}
                  </span>
                  {build?.inputs[ref]?.versionId === id ? (
                    <Link to={datasetPreviewHref(ref, id)} className="cr-link">
                      {ref}
                    </Link>
                  ) : (
                    <span>{ref} · 브랜치 출력</span>
                  )}
                  <code className="ml-auto" title={id}>
                    {shortId(id)}
                  </code>
                </div>
              )),
          )}
          {!head && !base && (
            <p className="p-4 text-muted-foreground">
              계산 후 사용한 입력 버전을 확인할 수 있습니다.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

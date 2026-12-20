import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import { Code2, ArrowRight, Search, ExternalLink } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { ErrorState } from "@/components/shared/ErrorState";
import { LoadingState } from "@/components/shared/LoadingState";
import { useScreenQuery } from "@/lib/use-screen-query";
import { cn } from "@/lib/utils";
import {
  datasetNodeId,
  type LineageGraphNode,
  type LineageGraphModel,
} from "./lineage-model";
import type { SelectedRunRef } from "./lineage-selection";

interface LogicProps {
  node: LineageGraphNode | null;
  model: LineageGraphModel | null;
  onSelectNode: (id: string) => void;
  onSelectRun: (run: SelectedRunRef) => void;
}
const reasons: Record<string, string> = {
  no_transform:
    "이 버전을 만든 SQL 변환 기록이 없습니다. 직접 올린 파일과 동기화한 원본에는 변환 코드가 없을 수 있습니다.",
  no_verified_sql: "실행 당시의 SQL 원문과 검증값을 확인할 수 없습니다.",
  unavailable_inputs: "사용한 입력 전체를 확인할 수 없습니다.",
  unsupported_or_restricted:
    "이 계산식에는 지원하지 않는 문법이나 열람할 수 없는 컬럼이 있습니다.",
};
export function LineageLogicTab({
  node,
  model,
  onSelectNode,
  onSelectRun,
}: LogicProps) {
  const client = useFoundryLiteClient();
  const id = node?.latestVersion?.id;
  const query = useScreenQuery(
    ["lineage", "logic", id],
    () => client.operations.lineage.logic(id!),
    { enabled: !!id },
  );
  const [active, setActive] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  if (!id)
    return (
      <p className="p-4 text-xs text-muted-foreground">
        버전이 있는 데이터셋을 선택하면 그 버전을 만든 계산식을 볼 수 있습니다.
      </p>
    );
  if (query.isLoading) return <LoadingState rowCount={4} />;
  if (query.error)
    return (
      <ErrorState error={query.error} onRetry={() => void query.reload()} />
    );
  const logic = query.data;
  if (!logic?.sql)
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 px-5 text-xs text-muted-foreground">
        <Code2 size={18} />
        {reasons[logic?.reason ?? ""] ?? "코드를 확인할 수 없습니다."}
      </div>
    );
  const filtered = logic.columns.filter((c) =>
    [c.column, ...c.inputs.map((i) => i.column)]
      .join(" ")
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  );
  const chosen = filtered.find((c) => c.column === active) ?? filtered[0];
  return (
    <div className="flex h-full min-w-[650px] flex-col text-xs">
      <div className="flex shrink-0 items-center gap-3 border-b px-2 pb-2">
        <Code2 size={14} />
        <strong>{logic.transform}</strong>
        {logic.transform && logic.runId && (
          <Link
            className="flex items-center gap-1 text-primary hover:underline"
            to={
              "/code?" +
              new URLSearchParams({ file: logic.transform, runId: logic.runId })
            }
          >
            실행한 SQL 열기
            <ExternalLink size={11} />
          </Link>
        )}
        <span className="text-muted-foreground">
          v{node?.latestVersion?.version_number} · SQL · 문자값 숨김
        </span>
        <span
          title={logic.sourceHash ?? ""}
          className="font-mono text-[10px] text-muted-foreground"
        >
          SHA-256 {logic.sourceHash?.slice(0, 12)}
        </span>
        {logic.runId && (
          <button
            onClick={() =>
              onSelectRun({ runType: "transform", runId: logic.runId! })
            }
            className="ml-auto text-primary hover:underline"
          >
            실행 기록
          </button>
        )}
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-[190px_minmax(0,1fr)_minmax(0,1fr)] divide-x">
        <div className="flex min-h-0 flex-col">
          <label className="flex h-8 shrink-0 items-center gap-1.5 border-b px-2">
            <Search size={13} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="입력·결과 컬럼 찾기"
              className="min-w-0 flex-1 text-[11px] outline-none"
            />
          </label>
          <div className="min-h-0 flex-1 overflow-y-auto py-1">
            {filtered.map((c) => (
              <button
                key={c.column}
                aria-label={c.column + " 계산식"}
                aria-pressed={chosen === c}
                onClick={() => setActive(c.column)}
                className={cn(
                  "block w-full truncate px-3 py-1.5 text-left font-mono text-[11px] hover:bg-muted",
                  chosen === c && "bg-blue-50 text-primary",
                )}
              >
                {c.column}
              </button>
            ))}
            {!chosen && <p className="p-2">일치하는 컬럼이 없습니다.</p>}
          </div>
        </div>
        <div className="space-y-2 overflow-y-auto p-3">
          {chosen && (
            <>
              <div className="section-label">결과 컬럼의 계산식</div>
              <pre className="rounded-sm bg-muted p-2 font-mono text-[11px] leading-5 break-all whitespace-pre-wrap">
                {chosen.expression}
              </pre>
              <h4 className="section-label">입력 컬럼</h4>
              {!chosen.inputs.length && (
                <p className="text-muted-foreground">
                  직접 참조한 컬럼이 없습니다.
                </p>
              )}
              {chosen.inputs.map((origin) => {
                const key = datasetNodeId(origin.datasetRef);
                const input = model?.edges.find(
                  (e) => e.toNodeId === node?.id && e.fromNodeId === key,
                );
                return (
                  <div
                    key={origin.datasetRef + "." + origin.column}
                    className="flex flex-wrap items-center gap-1.5"
                  >
                    <button
                      className="font-mono text-xs text-primary hover:underline"
                      onClick={() => onSelectNode(key)}
                    >
                      {origin.datasetRef}
                    </button>
                    <ArrowRight size={12} />
                    <code>{origin.column}</code>
                    {input?.fromVersionId && (
                      <Link
                        className="ml-auto flex items-center gap-1 text-[11px] text-primary hover:underline"
                        to={
                          "/datasets?" +
                          new URLSearchParams({
                            ref: origin.datasetRef,
                            version: input.fromVersionId,
                          })
                        }
                      >
                        사용한 버전 <ExternalLink size={11} />
                      </Link>
                    )}
                  </div>
                );
              })}
              <p className="text-[10px] text-muted-foreground">
                선택한 값의 계산에 직접 쓰인 컬럼입니다. 행을 거르는 조건과 조인
                키는 옆의 SQL에서 확인하세요.
              </p>
            </>
          )}
        </div>
        <div
          className="min-h-0 overflow-auto bg-[#f7f9fc] p-2 font-mono text-[11px] leading-5"
          aria-label="실행된 SQL 구조"
        >
          {logic.sql.split("\n").map((line, n) => (
            <div className="flex min-w-max" key={n}>
              <span className="mr-3 w-5 shrink-0 text-right text-slate-400 select-none">
                {n + 1}
              </span>
              <pre>
                {line
                  .split(
                    /(\b(?:SELECT|FROM|WHERE|CASE|WHEN|THEN|ELSE|END|AS|CAST|JOIN|ON|GROUP BY|ORDER BY|WITH|LEFT|AND|OR)\b)/gi,
                  )
                  .map((p, i) => (
                    <span
                      key={i}
                      className={
                        i % 2 ? "font-semibold text-[#7243bb]" : undefined
                      }
                    >
                      {p}
                    </span>
                  ))}
              </pre>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

import { useMemo, useState } from "react";
import type { CodePullDetails, TransformSqlFile } from "@foundry-lite/sdk";
import {
  Check,
  ChevronDown,
  ChevronRight,
  MessageSquarePlus,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { lineChanges } from "../line-changes";
import { isOpen } from "../use-review-workspace";
import type { RepoProps } from "./RepositoryNavigation";

export function fileDecision(
  detail: CodePullDetails,
  apiName: string,
  actor?: string,
) {
  const decision = detail.events.find(
    (e) =>
      e.commitId === detail.pullRequest.commitId &&
      e.actor === actor &&
      e.apiName === apiName &&
      (e.kind === "approve_file" || e.kind === "reject_file"),
  );
  return decision?.kind;
}

function FileActions({
  repo,
  apiName,
  detail,
}: RepoProps & { apiName: string; detail: CodePullDetails }) {
  const pull = detail.pullRequest;
  const actor = repo.data?.actor;
  const decision = fileDecision(detail, apiName, actor);
  if (!isOpen(pull) || pull.author === actor || !repo.data?.canReview)
    return null;
  return (
    <span className="inline-flex items-center gap-1">
      <button
        className="cr-btn"
        disabled={repo.busy || decision === "approve_file"}
        title={apiName + ".sql 승인"}
        onClick={() => repo.prompt({ kind: "approve_file", pull, apiName })}
      >
        <Check size={13} className="text-emerald-600" />
        {decision === "approve_file" ? "파일 승인 완료" : "파일 승인"}
      </button>
      <button
        className="cr-btn"
        disabled={repo.busy || decision === "reject_file"}
        title={apiName + ".sql 수정 요청"}
        onClick={() => repo.prompt({ kind: "reject_file", pull, apiName })}
      >
        <X size={13} className="text-red-600" />
        {decision === "reject_file" ? "수정 요청함" : "파일 수정 요청"}
      </button>
    </span>
  );
}
type Difference = CodePullDetails["files"][number];
function contract(file: TransformSqlFile | null) {
  if (!file) return "새 SQL 파일";
  return JSON.stringify(
    {
      inputs: file.inputs,
      output: file.outputDatasetRef,
      mode: file.mode,
      checks: file.checks,
    },
    null,
    2,
  );
}
export function FileReview({
  repo,
  file,
  detail,
}: { file: Difference; detail: CodePullDetails } & RepoProps) {
  const { apiName, before, after } = file;
  const p = detail.pullRequest;
  const [collapsed, setCollapsed] = useState(false);
  const [limit, setLimit] = useState(600);
  const lines = useMemo(
    () =>
      lineChanges(before?.sql ?? "", after.sql).filter(
        (l) => before || l.right,
      ),
    [before, after],
  );
  const changed = contract(before) !== contract(after);
  const comments = detail.events.filter(
    (e) => e.commitId === p.commitId && e.apiName === apiName,
  );
  return (
    <section className="cr-section" id={"change-" + apiName}>
      <div className="flex flex-wrap items-center gap-2 px-3 py-2.5">
        <button
          className="flex items-center gap-1.5 font-medium"
          onClick={() => setCollapsed(!collapsed)}
          aria-expanded={!collapsed}
        >
          {collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
          {apiName}.sql
        </button>
        <span className="text-emerald-700 dark:text-emerald-400">
          +{lines.filter((l) => !l.left).length}
        </span>
        <span className="text-red-600 dark:text-red-400">
          −{lines.filter((l) => !l.right).length}
        </span>
        <FileActions repo={repo} apiName={apiName} detail={detail} />
        {file.isStale && (
          <span className="text-amber-700 dark:text-amber-400">main 충돌</span>
        )}
        <button
          className="cr-link ml-auto"
          onClick={() =>
            repo.editBranch(
              p.status === "merged" ? "" : p.branchId,
              apiName,
              p.status === "closed" ? p.commitId : undefined,
            )
          }
        >
          {p.status === "merged" ? "main에서 열기" : "코드 보기"}
        </button>
      </div>
      {!collapsed && (
        <>
          {changed && (
            <details className="border-t px-3 py-2">
              <summary className="cursor-pointer text-muted-foreground">
                입출력 설정 · {after.outputDatasetRef}
              </summary>
              <div className="grid gap-2 py-2 sm:grid-cols-2">
                {[before, after].map((c, i) => (
                  <pre
                    key={i}
                    className="overflow-auto bg-muted/60 p-2 text-[11px]"
                  >
                    {contract(c)}
                  </pre>
                ))}
              </div>
            </details>
          )}
          <div className="overflow-auto border-t font-mono text-[12px] leading-5">
            {lines.slice(0, limit).map((l, i) => (
              <div
                key={i}
                id={"diff-" + apiName + "-" + (l.right ?? "removed-" + i)}
              >
                <div
                  className={cn(
                    "group flex w-max min-w-full hover:brightness-95",
                    !l.left ? "cr-added" : !l.right ? "cr-removed" : "bg-card",
                  )}
                >
                  <span className="w-10 shrink-0 border-r px-1 text-right opacity-65">
                    {l.left}
                  </span>
                  <span className="w-10 shrink-0 border-r px-1 text-right opacity-65">
                    {l.right}
                  </span>
                  <span className="w-7 text-center">
                    {l.right && isOpen(p) && (
                      <button
                        className="inline-flex align-middle text-blue-600 opacity-35 group-hover:opacity-100 focus:opacity-100 dark:text-sky-300"
                        title={apiName + ".sql " + l.right + "행 댓글"}
                        onClick={() =>
                          repo.prompt({
                            kind: "comment",
                            pull: p,
                            line: { apiName, lineNumber: l.right! },
                          })
                        }
                      >
                        <MessageSquarePlus size={13} />
                      </button>
                    )}
                  </span>
                  <span className="w-5">
                    {!l.left ? "+" : !l.right ? "−" : ""}
                  </span>
                  <code className="pr-4 whitespace-pre">{l.text || " "}</code>
                </div>
                {l.right &&
                  comments
                    .filter((e) => e.line === l.right)
                    .map((e) => (
                      <div
                        key={e.id}
                        className="border-y bg-muted/50 px-4 py-2 font-sans whitespace-pre-wrap [overflow-wrap:anywhere]"
                      >
                        <strong>{e.actor}</strong> · {e.message}
                      </div>
                    ))}
              </div>
            ))}
            {limit < lines.length && (
              <button
                className="cr-link m-3"
                onClick={() => setLimit(limit + 600)}
              >
                다음 {Math.min(600, lines.length - limit)}줄 보기
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}

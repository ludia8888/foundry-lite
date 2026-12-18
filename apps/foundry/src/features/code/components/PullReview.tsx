import { useMemo, useState } from "react";
import type { CodePullDetails, TransformSqlFile } from "@foundry-lite/sdk";
import {
  Check,
  ChevronDown,
  ChevronRight,
  GitMerge,
  MessageSquare,
  MessageSquarePlus,
  Play,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { ErrorState } from "@/components/shared/ErrorState";
import { lineChanges } from "../line-changes";
import { isOpen, shortId, timeLabel } from "../use-review-workspace";
import { CheckMark, PullStatus, type RepoProps } from "./RepositoryNavigation";

const eventText = {
  approve: "승인",
  comment: "댓글",
  request_changes: "수정 요청",
  close: "요청 닫음",
  merge: "main에 병합",
};
export function PullReview({ repo }: RepoProps) {
  const { pull: detail, data } = repo;
  if (repo.pullQuery.error)
    return (
      <ErrorState
        error={repo.pullQuery.error}
        onRetry={() => void repo.reload()}
      />
    );
  if (!detail)
    return (
      <p className="p-4">
        {repo.pullId ? "검토 요청 불러오는 중…" : "검토 요청을 선택하세요."}
      </p>
    );
  const { pullRequest: p, files, branch, events } = detail;
  const mine = p.author === data?.actor;
  const open = isOpen(p);
  const hasConflict = files.some((f) => f.isStale);
  const check = branch.check?.commitId === p.commitId ? branch.check : null;
  const ready = !!files.length && !hasConflict && check?.status === "passed";
  const canMerge = ready && p.status === "approved" && data?.canMerge;
  return (
    <div className="cr-lists">
      <div className="cr-row">
        <button
          className="cr-link"
          aria-label="검토 목록으로 돌아가기"
          onClick={() => repo.go("pulls")}
        >
          Pull requests
        </button>
        <ChevronRight size={12} />
        <PullStatus pull={p} />
        <span className="ml-auto text-muted-foreground">
          {p.author} · {timeLabel(p.createdAt)}
        </span>
        {open && mine && (
          <button
            className="cr-btn"
            onClick={() => repo.prompt({ kind: "close", pull: p })}
          >
            <X size={13} />
            요청 닫기
          </button>
        )}
      </div>
      <div className="cr-section flex flex-col gap-2 p-4">
        <h2 className="text-[17px] font-semibold break-all">{p.title}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <button className="cr-ref" onClick={() => repo.editBranch(branch.id)}>
            {branch.name}
          </button>
          <span>→</span>
          <button className="cr-ref" onClick={() => repo.editBranch("")}>
            main
          </button>
          <button
            className="cr-link font-mono"
            onClick={() => repo.editBranch(branch.id, undefined, p.commitId)}
          >
            {shortId(p.commitId)}
          </button>
        </div>
        {p.description && (
          <p className="mt-1 whitespace-pre-wrap break-words text-muted-foreground">
            {p.description}
          </p>
        )}
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(275px,28%)]">
        <div className="flex min-w-0 flex-col gap-3">
          <h3 className="font-semibold">변경 파일 {files.length}개</h3>
          {files.map((f) => (
            <FileReview
              key={p.commitId + ":" + f.apiName}
              repo={repo}
              file={f}
              detail={detail}
            />
          ))}
          {!files.length && (
            <div className="cr-section p-4">
              현재 변경된 파일이 없습니다. 브랜치를 다시 편집하거나 요청을 닫을
              수 있습니다.
            </div>
          )}
        </div>
        <aside className="flex min-w-0 flex-col gap-3">
          <div className="cr-section space-y-3 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <button
                className="cr-link font-medium"
                onClick={() =>
                  repo.go("checks", {
                    branchId: branch.id,
                    commitId: open ? undefined : p.commitId,
                  })
                }
              >
                Checks
              </button>
              <CheckMark check={check} />
              {open && (
                <button
                  className="cr-btn"
                  disabled={!files.length || repo.busy}
                  onClick={() => repo.check(branch)}
                >
                  <Play size={12} />
                  {repo.busy ? "검사 중…" : "검사 실행"}
                </button>
              )}
            </div>
            {hasConflict && (
              <p className="rounded-sm bg-amber-100 px-2 py-1.5 text-amber-950">
                검토가 시작된 뒤 main의 코드가 변경됐습니다. 충돌을 해결하기
                전에는 승인하거나 병합할 수 없습니다.
              </p>
            )}
            {open && mine && p.status !== "approved" && (
              <p className="text-muted-foreground">
                다른 검토자의 승인이 필요합니다.
              </p>
            )}
            {p.reviewer && (
              <p className="text-muted-foreground">검토자 · {p.reviewer}</p>
            )}
            {open && !mine && data?.canReview && (
              <div className="flex flex-wrap gap-1.5">
                <button
                  className="cr-btn"
                  disabled={!files.length}
                  onClick={() =>
                    repo.prompt({ kind: "request_changes", pull: p })
                  }
                >
                  수정 요청
                </button>
                <button
                  className="cr-btn cr-primary"
                  disabled={!ready}
                  onClick={() => repo.prompt({ kind: "approve", pull: p })}
                >
                  <Check size={13} />
                  승인
                </button>
              </div>
            )}
            {open && data?.canMerge && (
              <button
                className="cr-btn cr-primary w-full"
                disabled={!canMerge || repo.busy}
                onClick={() => repo.prompt({ kind: "merge", pull: p })}
              >
                <GitMerge size={14} />
                main으로 병합
              </button>
            )}
            {p.status === "merged" && (
              <p className="text-muted-foreground">
                코드가 main에 반영됐습니다. 데이터셋은 빌드 후 바뀝니다.
              </p>
            )}
          </div>
          <div className="cr-section divide-y">
            <div className="flex items-center justify-between p-3">
              <strong>검토 이력 · {events.length}</strong>
              {open && (
                <button
                  className="cr-btn"
                  onClick={() => repo.prompt({ kind: "comment", pull: p })}
                >
                  <MessageSquare size={13} />
                  댓글 작성
                </button>
              )}
            </div>
            {events.map((e) => (
              <article key={e.id} className="space-y-1 p-3">
                <div className="flex flex-wrap gap-2">
                  <b>{e.actor}</b>
                  <span>{eventText[e.kind]}</span>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {timeLabel(e.createdAt)} · {shortId(e.commitId)}
                </p>
                {e.apiName && (
                  <button
                    className="cr-link"
                    onClick={() => {
                      if (p.commitId !== e.commitId)
                        repo.editBranch(
                          branch.id,
                          e.apiName ?? undefined,
                          e.commitId,
                        );
                      else
                        document
                          .getElementById("diff-" + e.apiName + "-" + e.line)
                          ?.scrollIntoView({ block: "center" });
                    }}
                  >
                    {e.apiName}.sql · {e.line}행
                    {e.commitId !== p.commitId ? " · 이전 버전" : ""}
                  </button>
                )}
                <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">
                  {e.message}
                </p>
              </article>
            ))}
            {!events.length && (
              <p className="p-3 text-muted-foreground">
                아직 검토 이력이 없습니다.
              </p>
            )}
          </div>
        </aside>
      </div>
    </div>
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
function FileReview({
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

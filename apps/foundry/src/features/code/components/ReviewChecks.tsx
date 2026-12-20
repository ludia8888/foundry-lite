import { useState } from "react";
import type { CodeCheckEvidence } from "@foundry-lite/sdk";
import { Loader2, Play, FileCode2, ChevronRight } from "lucide-react";
import { Link } from "react-router";
import { cn } from "@/lib/utils";
import { ErrorState } from "@/components/shared/ErrorState";
import { BranchMenu, CheckMark, type RepoProps } from "./RepositoryNavigation";
import { shortId, timeLabel } from "../use-review-workspace";
import { datasetPreviewHref } from "../code-model";

export function ReviewChecks({ repo }: RepoProps) {
  const { branch, details, data } = repo;
  const [selected, setSelected] = useState("");
  const history = details?.checks ?? [];
  const active =
    history.find((c) => c.id === selected) ??
    history.find((c) => c.commitId === details?.commit.id) ??
    (!repo.pinned ? history[0] : undefined);
  const count = details?.changed.length ?? 0;
  const current = branch?.commitId === active?.commitId;
  const buildId = active?.evidence.find((e) => e.buildId)?.buildId;
  return (
    <div className="cr-lists">
      <div className="cr-row">
        <h2>Checks</h2>
        <BranchMenu repo={repo} />
        <div className="ml-auto flex items-center gap-3">
          {branch && <span>변경 파일 {count}개</span>}
          {branch && count > 0 && (
            <button
              className="cr-btn"
              onClick={() => repo.openBuild(branch, undefined, repo.pinned)}
            >
              영향 분석 및 빌드
            </button>
          )}
          {branch?.status === "open" && !repo.pinned && (
            <button
              className="cr-btn cr-primary"
              disabled={repo.busy || !count}
              onClick={() => {
                setSelected("");
                repo.check(branch);
              }}
            >
              {repo.busy ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <Play size={13} />
              )}
              {repo.busy ? "검사 중…" : "검사 실행"}
            </button>
          )}
        </div>
      </div>
      {repo.branchQuery.error && (
        <ErrorState
          error={repo.branchQuery.error}
          onRetry={() => void repo.reload()}
        />
      )}
      {!repo.branchId ? (
        <div className="cr-section p-5">
          <h3 className="mb-2 text-[13px] font-semibold">검사할 브랜치 선택</h3>
          {data?.branches.map((b) => (
            <button
              key={b.id}
              className="flex w-full items-center gap-3 border-t py-2 text-left hover:text-primary"
              onClick={() => repo.go("checks", { branchId: b.id })}
            >
              <span className="cr-ref mr-auto">{b.name}</span>
              <CheckMark check={b.check} />
              <ChevronRight size={14} />
            </button>
          ))}
          {!data?.branches.length && (
            <p className="text-muted-foreground">
              브랜치에 변경 사항을 커밋한 뒤 검사할 수 있습니다.
            </p>
          )}
          {data?.canEdit && (
            <button
              className="cr-btn mt-3"
              onClick={() => repo.prompt({ kind: "branch" })}
            >
              새 브랜치
            </button>
          )}
        </div>
      ) : (
        <div className="grid items-start gap-4 md:grid-cols-[minmax(200px,26%)_minmax(0,1fr)]">
          <aside className="cr-section">
            <div className="border-b px-3 py-2 font-semibold">
              검사 이력 · {history.length}
            </div>
            {history.map((c) => (
              <button
                key={c.id}
                className={cn(
                  "block w-full border-b px-3 py-2 text-left last:border-0 hover:bg-muted",
                  c.id === active?.id &&
                    "bg-primary/5 shadow-[inset_3px_0_#2576bc]",
                )}
                onClick={() => setSelected(c.id)}
              >
                <div className="flex items-center justify-between">
                  <CheckMark check={c} />
                  <code>{shortId(c.commitId)}</code>
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {timeLabel(c.createdAt)} · {c.actor}
                </p>
              </button>
            ))}
            {!history.length && (
              <p className="p-3 text-muted-foreground">
                실행된 검사가 없습니다.
              </p>
            )}
          </aside>
          <div className="flex min-w-0 flex-col gap-3">
            <section className="cr-section p-4">
              <div className="flex flex-wrap items-center gap-3">
                <h3 className="text-[14px] font-semibold">SQL 변경 영향</h3>
                {active && (
                  <>
                    <CheckMark check={active} />
                    <button
                      className="cr-link font-mono"
                      onClick={() =>
                        repo.editBranch(
                          repo.branchId,
                          undefined,
                          active.commitId,
                        )
                      }
                    >
                      {shortId(active.commitId)}
                    </button>
                    {!current && (
                      <span className="text-amber-700 dark:text-amber-400">
                        이전 커밋
                      </span>
                    )}
                  </>
                )}
              </div>
              <p className="mt-1.5 text-muted-foreground">
                {buildId && branch && active ? (
                  <>
                    이 검사는 전체 입력을 사용한 브랜치 빌드입니다.{" "}
                    <button
                      className="cr-link"
                      onClick={() =>
                        repo.openBuild(
                          branch,
                          buildId,
                          current ? undefined : active.commitId,
                        )
                      }
                    >
                      빌드 결과 보기
                    </button>
                  </>
                ) : (
                  "표본 검사는 입력마다 최대 100행으로 변경 전후 SQL을 실행합니다. 전체 빌드 결과와 다를 수 있습니다."
                )}
              </p>
              {!active && (
                <p className="mt-3">
                  {count
                    ? "이 커밋에 대한 검사 결과가 없습니다."
                    : "브랜치에 변경한 파일을 커밋하면 검사할 수 있습니다."}
                </p>
              )}
            </section>
            {active?.evidence.map((item) => (
              <Evidence
                key={item.apiName}
                item={item}
                open={() =>
                  repo.editBranch(repo.branchId, item.apiName, active.commitId)
                }
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
export function Evidence({
  item: t,
  open,
}: {
  item: CodeCheckEvidence;
  open: () => void;
}) {
  const delta =
    (t.addedColumns?.length ?? 0) +
    (t.removedColumns?.length ?? 0) +
    (t.changedTypes?.length ?? 0);
  return (
    <section className="cr-section">
      <div className="flex items-center gap-2 border-b px-4 py-2.5">
        <FileCode2 size={14} />
        <button className="cr-link font-medium" onClick={open}>
          {t.apiName}.sql
        </button>
        <span className="truncate text-muted-foreground">
          → {t.outputDatasetRef}
        </span>
        <span className="ml-auto">
          {t.status === "passed" ? "통과" : "실패"}
        </span>
      </div>
      <div className="space-y-2 p-4">
        {t.buildId ? (
          <p>
            전체 빌드 · <code>{shortId(t.buildId)}</code>
          </p>
        ) : t.status === "failed" ? (
          <p className="text-red-700 dark:text-red-400">
            SQL을 실행하지 못했습니다. 파일에서 미리보기를 실행해 오류를
            확인하세요. {t.reason}
          </p>
        ) : !t.columns ? (
          <p>
            이 검사에서는 상태만 볼 수 있습니다. 세부 비교를 보려면 현재
            권한으로 다시 검사하세요.
          </p>
        ) : (
          <>
            <div className="flex flex-wrap gap-x-6 gap-y-1">
              <span>
                출력 표본{" "}
                <b>
                  {t.baseSampleRows ?? "—"} → {t.sampleRows}
                  {t.hasMore ? "+" : ""}행
                </b>
              </span>
              <span>
                <b>{t.columns.length}개</b> 열
              </span>
              <span>{t.durationMs} ms</span>
            </div>
            <div className="flex flex-wrap gap-2 font-mono">
              {t.addedColumns?.map((name) => (
                <span className="cr-delta cr-added" key={name}>
                  + {name}
                </span>
              ))}
              {t.removedColumns?.map((name) => (
                <span className="cr-delta cr-removed" key={name}>
                  − {name}
                </span>
              ))}
              {t.changedTypes?.map((d) => (
                <span
                  className="cr-delta bg-amber-100 text-amber-900"
                  key={d.name}
                >
                  {d.name} · {d.before} → {d.after}
                </span>
              ))}
              {!delta && (
                <span className="text-muted-foreground">열 변경 없음</span>
              )}
            </div>
            {!t.baseAvailable && (
              <p className="text-muted-foreground">
                비교할 이전 표본이 없어 현재 출력의 열을 모두 표시합니다.
              </p>
            )}
            {t.inputs?.map((i) => (
              <div
                className="flex flex-wrap items-center gap-2"
                key={i.datasetRef}
              >
                <Link
                  to={datasetPreviewHref(i.datasetRef, i.versionId)}
                  className="cr-link"
                >
                  {i.datasetRef}
                </Link>
                <code>{shortId(i.versionId)}</code>
                <span className="text-muted-foreground">
                  {i.rowCount.toLocaleString()}행 중{" "}
                  {i.sampledRows.toLocaleString()}행 사용
                </span>
              </div>
            ))}
            <details>
              <summary className="cursor-pointer text-muted-foreground">
                출력 열 보기
              </summary>
              <div className="mt-2 grid gap-x-4 md:grid-cols-2">
                {t.columns.map((c) => (
                  <div
                    key={c.name}
                    className="flex justify-between gap-2 border-b py-1 font-mono"
                  >
                    <span className="truncate">{c.name}</span>
                    <span className="text-muted-foreground">{c.type}</span>
                  </div>
                ))}
              </div>
            </details>
          </>
        )}
      </div>
    </section>
  );
}

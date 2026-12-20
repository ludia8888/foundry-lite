import { PipelineReview } from "./PipelineReview";
import { useState } from "react";
import {
  Hammer,
  Table2,
  ChevronDown,
  ChevronRight,
  PlusCircle,
  RefreshCw,
} from "lucide-react";
import { useScreenQuery } from "@/lib/use-screen-query";
import { ErrorState } from "@/components/shared/ErrorState";
import { type CodeBuildRequest } from "@foundry-lite/sdk";
import {
  includeIntermediates,
  needsBuild,
  toImpactRows,
} from "../impact-model";
import { shortId, timeLabel, isOpen } from "../use-review-workspace";
import { BuildDialog, SelectTargets, SideStatus } from "./BuildSelection";
import { ResultDetails, DeltaLabel } from "./ResultDetails";
import { type RepoProps } from "./RepositoryNavigation";

export function ImpactWorkspace({ repo }: RepoProps) {
  const branch = repo.pull?.branch ?? repo.branch;
  const id = branch?.id ?? "";
  const commit =
    repo.pull?.pullRequest.commitId ?? repo.details?.commit.id ?? "";
  const [dialog, setDialog] = useState("");
  const [selection, setSelection] = useState<string[] | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const impact = useScreenQuery(
    ["code", "impact", id, commit],
    () => repo.client.code.impact(id, commit),
    { enabled: !!id && !!commit },
  );
  const history =
    impact.data?.builds.filter((b) => b.commitId === commit) ?? [];
  const buildId = repo.buildId || history[0]?.id || "";
  const result = useScreenQuery(
    ["code", "build", id, buildId],
    () => repo.client.code.getBuild(id, buildId),
    { enabled: !!id && !!buildId },
  );
  const build = result.data?.commitId === commit ? result.data : null;
  const nodes = impact.data?.nodes ?? [];
  const direct = nodes.filter((n) => n.isDirect);
  const targets =
    selection ??
    nodes
      .filter((n) => !n.isDirect && build?.selected.includes(n.apiName))
      .map((n) => n.apiName);
  const rows = toImpactRows(includeIntermediates(nodes, targets), build);
  const active =
    branch?.status === "open" &&
    branch.commitId === commit &&
    !repo.pinned &&
    (!repo.pull || isOpen(repo.pull.pullRequest));
  const pipeline = repo.reviewTab === "pipeline";
  const selected = focus ?? rows[0]?.node.apiName;
  function submit(payload: CodeBuildRequest) {
    void repo.execute(
      "build:" + id + JSON.stringify(payload),
      (o) => repo.client.code.build(id, payload, o),
      async (receipt) => {
        setDialog("");
        setFocus(null);
        setSelection(null);
        repo.viewReview(repo.reviewTab, receipt.resourceId);
        await impact.reload();
      },
    );
  }
  const problem = impact.error ?? repo.branchQuery.error;
  if (problem)
    return <ErrorState error={problem} onRetry={() => void impact.reload()} />;
  if (!branch || !impact.data)
    return (
      <p className="p-4">
        {!repo.branchId
          ? "브랜치를 먼저 선택하세요."
          : "분석할 데이터를 확인하는 중…"}
      </p>
    );
  return (
    <div className={repo.pull ? "min-w-0" : "cr-lists"}>
      {!repo.pull && (
        <div className="cr-row">
          <button className="cr-link" onClick={() => repo.go("checks")}>
            Checks
          </button>
          <ChevronRight size={13} />
          <h2>Impact analysis</h2>
          <span className="cr-ref">{branch.name}</span>
          <code>{shortId(commit)}</code>
        </div>
      )}
      <div className="cr-section grid min-w-0 md:grid-cols-[236px_minmax(0,1fr)]">
        <aside className="space-y-3 border-r p-3">
          <strong className="block border-b pb-2">영향받는 데이터셋</strong>
          <div className="flex divide-x text-muted-foreground">
            {[
              ["전체", rows.length],
              ["신규", direct.filter((n) => !n.baseDatasetRef).length],
              ["수정", direct.filter((n) => n.baseDatasetRef).length],
              ["파생", rows.length - direct.length],
            ].map(([k, v]) => (
              <span key={k} className="flex-1 text-center">
                <b className="block text-base text-foreground">{v}</b>
                {k}
              </span>
            ))}
          </div>
          <button
            className="cr-btn w-full"
            onClick={() => setDialog("targets")}
          >
            <PlusCircle size={14} />
            분석에 데이터셋 추가
          </button>
          <div className="flex items-center justify-between gap-2 border-t pt-3">
            <span>확인 필요 {rows.filter(needsBuild).length}</span>
            <button
              className="cr-btn"
              disabled={
                !active || !rows.length || !repo.data?.canBuild || repo.busy
              }
              onClick={() => {
                repo.clearError();
                setDialog("build");
              }}
            >
              <Hammer size={14} />
              빌드 설정
            </button>
          </div>
          <div className="flex items-center justify-between border-t pt-3">
            <b>빌드 이력</b>
            <button
              title="빌드 새로고침"
              onClick={() => {
                void repo.reload();
                void impact.reload();
                if (buildId) void result.reload();
              }}
            >
              <RefreshCw size={13} />
            </button>
          </div>
          {history.map((b) => (
            <button
              key={b.id}
              className={
                "block w-full rounded-sm p-2 text-left hover:bg-muted " +
                (buildId === b.id ? "bg-muted" : "")
              }
              onClick={() => {
                setSelection(null);
                repo.viewReview(repo.reviewTab, b.id);
              }}
            >
              <span className="font-mono">{shortId(b.id)}</span> ·{" "}
              {b.status === "passed" ? "완료" : "실패"}
              <span className="block text-muted-foreground">
                {timeLabel(b.startedAt)}
              </span>
            </button>
          ))}
          {!history.length && (
            <p className="text-muted-foreground">
              아직 이 커밋의 빌드가 없습니다.
            </p>
          )}
        </aside>
        <div className="min-w-0">
          {result.error && (
            <ErrorState
              error={result.error}
              onRetry={() => void result.reload()}
            />
          )}
          {build?.failure && (
            <p className="bg-red-50 p-3 text-red-900" role="alert">
              {build.failure.apiName}.sql ·{" "}
              {build.failure.side === "base" ? "분기 기준" : "변경 후"} 빌드
              실패 · {build.failure.check || build.failure.code} · 이번 빌드의
              출력은 저장되지 않았습니다.
            </p>
          )}
          {!!build?.changedInputs.length && (
            <p className="bg-amber-50 p-3 text-amber-900">
              빌드 후 입력 데이터가 갱신되었습니다.{" "}
              {build.changedInputs.join(", ")}
            </p>
          )}
          {rows.some((r) => r.node.isStale) && (
            <p className="bg-amber-50 p-3 text-amber-900">
              브랜치를 만든 후 main의 코드가 변경되었습니다. 비교 기준은 분기
              시점입니다.
            </p>
          )}
          {pipeline && rows.length > 0 && (
            <PipelineReview
              key={JSON.stringify([
                commit,
                buildId,
                rows.map((r) => r.node.apiName),
              ])}
              build={build}
              repo={repo}
              rows={rows}
              selected={selected}
              select={setFocus}
            />
          )}
          {!pipeline && (
            <div className="overflow-x-auto">
              <table className="cr-impact-table min-w-[700px]">
                <thead>
                  <tr>
                    <th>데이터셋</th>
                    <th>{branch.name}</th>
                    <th>main · 분기 시점</th>
                    <th>열 변경</th>
                    <th>품질 검사</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const n = row.node;
                    const open = selected === n.apiName;
                    return (
                      <tr key={n.apiName} className={open ? "bg-muted/60" : ""}>
                        <td>
                          <button
                            className="cr-link flex items-center gap-2 text-left"
                            aria-expanded={open}
                            onClick={() => setFocus(open ? "" : n.apiName)}
                          >
                            {open ? (
                              <ChevronDown size={13} />
                            ) : (
                              <ChevronRight size={13} />
                            )}
                            <Table2 size={14} />
                            <span>
                              {n.datasetRef}
                              <span className="block text-[11px] text-muted-foreground">
                                {n.apiName}.sql
                              </span>
                            </span>
                          </button>
                        </td>
                        <td>
                          <SideStatus row={row} side="head" />
                          {row.pair.head &&
                            " · " +
                              row.pair.head.rowCount.toLocaleString() +
                              "행"}
                        </td>
                        <td>
                          <SideStatus row={row} side="base" />
                          {row.pair.base &&
                            " · " +
                              row.pair.base.rowCount.toLocaleString() +
                              "행"}
                        </td>
                        <td>
                          <DeltaLabel row={row} />
                        </td>
                        <td>
                          {row.pair.head
                            ? row.pair.head.checks.filter(
                                (c) => c.status === "PASS",
                              ).length +
                              " / " +
                              n.checks.length +
                              " 통과"
                            : n.checks.length + "개 규칙"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {!rows.length && <p className="p-4">커밋한 변경 사항이 없습니다.</p>}
          {!pipeline &&
            rows
              .filter((r) => r.node.apiName === selected)
              .map((row) => (
                <ResultDetails
                  key={JSON.stringify([row.node.apiName, build?.id, pipeline])}
                  row={row}
                  repo={repo}
                  build={build}
                  start={build ? "schema" : "code"}
                />
              ))}
        </div>
      </div>
      {dialog === "build" && (
        <BuildDialog
          repo={repo}
          branch={branch}
          rows={rows}
          targets={targets}
          close={() => {
            setDialog("");
            repo.clearError();
          }}
          submit={submit}
        />
      )}
      {dialog === "targets" && (
        <SelectTargets
          nodes={nodes}
          initial={targets}
          close={() => setDialog("")}
          apply={(next) => {
            setSelection(next);
            setDialog("");
            setFocus(null);
          }}
        />
      )}
    </div>
  );
}

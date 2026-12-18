import { useState } from "react";
import { Hammer, Loader2, Search, Table2 } from "lucide-react";
import type {
  CodeBranch,
  CodeImpactNode,
  CodeBuildRequest,
} from "@foundry-lite/sdk";
import { ErrorState } from "@/components/shared/ErrorState";
import {
  Dialog,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogContent,
} from "@/components/ui/dialog";
import {
  includeIntermediates,
  sideStatus,
  type Side,
  type ImpactRow,
} from "../impact-model";
import type { RepoProps } from "./RepositoryNavigation";

export function SideStatus({ row, side }: { row: ImpactRow; side: Side }) {
  const { text, tone } = sideStatus(row, side);
  return (
    <span className="cr-side-status" data-tone={tone}>
      {text}
    </span>
  );
}
export function SelectTargets({
  nodes,
  initial,
  apply,
  close,
}: {
  nodes: CodeImpactNode[];
  initial: string[];
  apply: (value: string[]) => void;
  close: () => void;
}) {
  const [targets, setTargets] = useState(initial);
  const [q, setQ] = useState("");
  const derived = nodes.filter((node) => !node.isDirect);
  const selection = includeIntermediates(nodes, targets);
  const choices = derived.filter((n) =>
    (n.datasetRef + " " + n.apiName)
      .toLowerCase()
      .includes(q.trim().toLowerCase()),
  );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent className="gap-3 sm:max-w-[590px]">
        <DialogTitle>분석에 데이터셋 추가</DialogTitle>
        <DialogDescription>
          변경한 파일과 선택한 출력 사이에 있는 중간 단계도 함께 분석합니다.
        </DialogDescription>
        <label className="cr-input flex gap-2">
          <Search size={14} />
          <input
            type="search"
            aria-label="파생 데이터셋 찾기"
            placeholder="데이터셋 또는 SQL 파일 검색"
            className="min-w-0 flex-1 outline-none"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
        <div className="max-h-[45vh] divide-y overflow-auto rounded-sm border text-xs">
          {choices.map((n) => {
            const explicit = targets.includes(n.apiName);
            const implied = !explicit && selection.includes(n);
            return (
              <label
                key={n.apiName}
                className="flex cursor-pointer items-center gap-2 px-3 py-2.5 hover:bg-muted"
              >
                <input
                  type="checkbox"
                  checked={explicit || implied}
                  disabled={implied}
                  onChange={() =>
                    setTargets(
                      explicit
                        ? targets.filter((t) => t !== n.apiName)
                        : [...targets, n.apiName],
                    )
                  }
                />
                <Table2 size={13} className="text-blue-600" />
                <span className="font-medium">{n.datasetRef}</span>
                {implied && (
                  <span className="text-muted-foreground">중간 단계</span>
                )}
                <span className="ml-auto text-muted-foreground">
                  {n.apiName}.sql
                </span>
              </label>
            );
          })}
          {!choices.length && (
            <p className="p-4 text-muted-foreground">
              {derived.length
                ? "일치하는 결과가 없습니다."
                : "이 브랜치에서 연결된 파생 SQL을 찾을 수 없습니다."}
            </p>
          )}
        </div>
        <DialogFooter>
          <button className="cr-btn" onClick={close}>
            취소
          </button>
          <button className="cr-btn cr-primary" onClick={() => apply(targets)}>
            {selection.length}개 분석
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function BuildDialog({
  repo,
  branch,
  rows,
  targets,
  submit,
  close,
}: RepoProps & {
  branch: CodeBranch;
  rows: ImpactRow[];
  targets: string[];
  submit: (payload: CodeBuildRequest) => void;
  close: () => void;
}) {
  const hasBase = rows.some((r) => !!r.node.baseDatasetRef);
  const [head, setHead] = useState(true);
  const [base, setBase] = useState(hasBase);
  const supported =
    rows.every((r) => r.node.mode === "snapshot") && rows.length <= 30;
  const count = rows.filter(
    (r) => head || (base && r.node.baseDatasetRef),
  ).length;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !repo.busy) close();
      }}
    >
      <DialogContent className="gap-3 sm:max-w-[655px]">
        <DialogTitle className="flex items-center gap-2">
          <Hammer size={17} />
          영향받는 데이터셋 빌드
        </DialogTitle>
        <DialogDescription>
          저장한 SQL로 전체 입력을 계산합니다. 결과는 이 브랜치에만 저장되며
          운영 데이터셋은 그대로 유지됩니다.
        </DialogDescription>
        <fieldset
          disabled={repo.busy}
          className="grid gap-3 rounded-sm bg-muted p-3 text-xs sm:grid-cols-2"
        >
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              checked={head}
              onChange={(e) => setHead(e.target.checked)}
            />
            <span className="min-w-0">
              <b className="block truncate">{branch.name}</b>
              <span className="mt-1 block text-muted-foreground">
                변경된 SQL과 품질 규칙 확인
              </span>
            </span>
          </label>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              checked={base}
              disabled={!hasBase}
              onChange={(e) => setBase(e.target.checked)}
            />
            <span>
              <b>main · 분기 시점</b>
              <span className="mt-1 block text-muted-foreground">
                {hasBase
                  ? "같은 입력으로 변경 전 결과 계산"
                  : "새 파일만 있어 이전 결과가 없습니다."}
              </span>
            </span>
          </label>
        </fieldset>
        <div className="max-h-[42vh] overflow-auto rounded-sm border">
          <table className="cr-impact-table min-w-[440px]">
            <thead>
              <tr>
                <th>대상 데이터셋 ({rows.length})</th>
                <th>변경 후</th>
                <th>분기 기준</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.node.apiName}>
                  <td>
                    <span className="flex items-center gap-2">
                      <Table2 size={14} />
                      {row.node.datasetRef}
                    </span>
                  </td>
                  <td>
                    <SideStatus row={row} side="head" />
                  </td>
                  <td>
                    <SideStatus row={row} side="base" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!head && (
          <p className="text-xs text-amber-700 dark:text-amber-400">
            분기 기준만 계산하면 변경안의 승인 조건은 충족되지 않습니다.
          </p>
        )}
        {!supported && (
          <p className="text-xs text-destructive">
            전체 데이터를 한 번에 교체하는 SQL 파일을 최대 30개까지 선택할 수
            있습니다.
          </p>
        )}
        {repo.error != null && <ErrorState error={repo.error} />}
        <DialogFooter>
          <button className="cr-btn" disabled={repo.busy} onClick={close}>
            취소
          </button>
          <button
            className="cr-btn cr-primary"
            disabled={!count || !supported || repo.busy}
            onClick={() =>
              submit({
                expectedCommit: branch.commitId,
                targets,
                includeHead: head,
                includeBase: base,
              })
            }
          >
            {repo.busy ? (
              <Loader2 className="animate-spin" size={14} />
            ) : (
              <Hammer size={14} />
            )}
            {repo.busy ? "빌드 중…" : count + "개 데이터셋 빌드"}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

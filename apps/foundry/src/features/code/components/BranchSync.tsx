import { useState } from "react";
import { GitBranchPlus, RefreshCw } from "lucide-react";
import type {
  CodeBranch,
  CodeSyncPreview,
  CodeSyncChoice,
  TransformSqlFile,
} from "@foundry-lite/sdk";
import { useScreenQuery } from "@/lib/use-screen-query";
import { ErrorState } from "@/components/shared/ErrorState";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { shortId } from "../use-review-workspace";
import type { RepoProps } from "./RepositoryNavigation";

type Props = RepoProps & { branch: CodeBranch };
type Side = "main" | "branch";

function Definition({ file }: { file: TransformSqlFile }) {
  return (
    <div className="min-w-0">
      <pre className="max-h-44 overflow-auto rounded-sm border bg-muted/50 p-2 text-[11px]">
        {file.sql}
      </pre>
      <details className="mt-2">
        <summary className="cursor-pointer text-muted-foreground">
          입출력 및 품질 규칙
        </summary>
        <pre className="overflow-auto p-2 text-[11px]">
          {JSON.stringify(
            {
              inputs: file.inputs,
              output: file.outputDatasetRef,
              mode: file.mode,
              checks: file.checks,
            },
            null,
            2,
          )}
        </pre>
      </details>
    </div>
  );
}

function Synchronize({
  repo,
  branch,
  plan,
  close,
}: Props & { plan: CodeSyncPreview; close: () => void }) {
  const [name, setName] = useState("");
  const [resolutions, setResolutions] = useState<CodeSyncChoice["resolutions"]>(
    {},
  );
  const valid =
    name.trim().length > 0 &&
    plan.conflicts.every((f) => Object.hasOwn(resolutions, f.apiName));
  const submit = () => {
    if (!valid || repo.busy) return;
    const payload = {
      name: name.trim(),
      fromBranchId: branch.id,
      fromCommitId: branch.commitId,
      sync: { expectedMain: plan.expectedMain, resolutions },
    };
    void repo.execute(
      "sync:" + JSON.stringify(payload),
      (o) => repo.client.code.createBranch(payload, o),
      (receipt) => {
        close();
        repo.editBranch(
          receipt.branchId,
          plan.conflicts[0]?.apiName ?? plan.local[0],
        );
      },
    );
  };
  return (
    <>
      <div className="max-h-[56vh] space-y-3 overflow-auto text-xs">
        <div className="grid gap-2 sm:grid-cols-2">
          {(
            [
              ["main에서 가져올 파일", plan.incoming],
              ["내 변경 유지", plan.local],
            ] as const
          ).map(([title, names]) => (
            <div className="rounded-sm border p-3" key={title}>
              <strong>
                {title} · {names.length}
              </strong>
              <div className="mt-1 max-h-24 overflow-auto break-all text-muted-foreground">
                {names.map((n) => n + ".sql").join(", ") || "없음"}
              </div>
            </div>
          ))}
        </div>
        <strong className="block">충돌 {plan.conflicts.length}건</strong>
        {plan.conflicts.map((file) => (
          <fieldset
            key={file.apiName}
            className="min-w-0 space-y-2 rounded-sm border p-3"
          >
            <legend className="px-1 font-mono font-semibold">
              {file.apiName}.sql
            </legend>
            {file.base ? (
              <details>
                <summary className="cursor-pointer">분기 시점 보기</summary>
                <Definition file={file.base} />
              </details>
            ) : (
              <p>양쪽에 같은 이름의 파일이 생겼습니다.</p>
            )}
            <div className="grid gap-3 md:grid-cols-2">
              {(["main", "branch"] as const).map((side: Side) => (
                <div key={side} className="min-w-0">
                  <label className="mb-2 flex cursor-pointer items-center gap-2">
                    <input
                      type="radio"
                      name={file.apiName}
                      disabled={repo.busy}
                      checked={resolutions[file.apiName] === side}
                      onChange={() =>
                        setResolutions({ ...resolutions, [file.apiName]: side })
                      }
                    />
                    {side === "main" ? "main 사용" : "내 변경 사용"} ·{" "}
                    {shortId(file[side].revision)}
                  </label>
                  <Definition file={file[side]} />
                </div>
              ))}
            </div>
          </fieldset>
        ))}
      </div>
      <label className="grid gap-1 text-xs">
        새 브랜치 이름
        <input
          className="cr-input"
          maxLength={96}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="feature/orders-updated"
          disabled={repo.busy}
        />
      </label>
      {repo.error != null && <ErrorState error={repo.error} />}
      <DialogFooter>
        <button className="cr-btn" disabled={repo.busy} onClick={close}>
          취소
        </button>
        <button
          className="cr-btn cr-primary"
          onClick={submit}
          disabled={repo.busy || !valid}
        >
          <GitBranchPlus size={14} />
          동기화한 브랜치 만들기
        </button>
      </DialogFooter>
    </>
  );
}

export function BranchSync({ repo, branch }: Props) {
  const [open, setOpen] = useState(false);
  const plan = useScreenQuery(
    ["code", "sync", branch.id, branch.commitId],
    () => repo.client.code.getBranch(branch.id, branch.commitId, true),
    { enabled: open },
  );
  function toggle(value: boolean) {
    if (repo.busy) return;
    repo.clearError();
    setOpen(value);
  }
  return (
    <>
      <button
        title={branch.name + " 동기화"}
        aria-label={branch.name + " 동기화"}
        className="ide-icon"
        disabled={repo.busy}
        onClick={() => toggle(true)}
      >
        <RefreshCw size={14} />
      </button>
      <Dialog open={open} onOpenChange={toggle}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-[850px]">
          <DialogTitle>main과 동기화</DialogTitle>
          <DialogDescription>
            {branch.name}의 저장된 변경을 최신 main에 맞춰 새 브랜치로 만듭니다.
            기존 파일과 검토 기록은 그대로 남습니다. 새 브랜치는 다시 검사하고
            승인을 받아야 합니다.
          </DialogDescription>
          {plan.error && (
            <ErrorState error={plan.error} onRetry={() => void plan.reload()} />
          )}
          {plan.isLoading && <p>두 버전을 비교하는 중…</p>}
          {plan.data?.sync && (
            <Synchronize
              key={plan.data.sync.expectedMain}
              repo={repo}
              branch={branch}
              plan={plan.data.sync}
              close={() => setOpen(false)}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

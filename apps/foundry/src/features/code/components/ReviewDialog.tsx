import { useState, type FormEvent } from "react";
import { GitBranch, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { ErrorState } from "@/components/shared/ErrorState";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { definition } from "../code-model";
import {
  shortId,
  isOpen,
  type Action,
  type ReviewWorkspace,
} from "../use-review-workspace";

const labels = {
  branch: ["새 브랜치", "브랜치 만들기"],
  commit: ["변경 커밋", "커밋"],
  tag: ["태그 만들기", "태그 만들기"],
  propose: ["새 검토 요청", "검토 요청 만들기"],
  archive: ["브랜치 보관", "보관"],
  comment: ["댓글 작성", "댓글 남기기"],
  request_changes: ["수정 요청", "수정 요청 보내기"],
  approve: ["변경 승인", "승인"],
  approve_file: ["파일 승인", "파일 승인"],
  reject_file: ["파일 수정 요청", "수정 요청 보내기"],
  merge: ["main으로 병합", "병합"],
  close: ["검토 요청 닫기", "요청 닫기"],
};
function explanation(a: Action) {
  switch (a.kind) {
    case "branch":
      return (
        (a.source?.name ?? "main") +
        "에 저장된 SQL에서 시작합니다. 편집 중인 파일은 원래 작업 공간에 남습니다."
      );
    case "commit":
      return (
        a.tab.draft.apiName +
        ".sql 파일을 " +
        a.branch.name +
        "에만 저장합니다. 기존 승인이 있으면 다시 검토해야 합니다."
      );
    case "tag":
      return (
        a.branch.name +
        "의 " +
        (a.commitId ? shortId(a.commitId) : "현재 버전") +
        "을 고정합니다. 만든 뒤에는 태그를 옮길 수 없습니다."
      );
    case "archive":
      return (
        a.branch.name +
        "을 읽기 전용으로 변경합니다. 이전 커밋과 검토 이력은 유지됩니다."
      );
    case "propose":
      return (
        a.branch.name +
        "에 저장된 변경을 main에 반영하기 전, 다른 사람에게 검토를 요청합니다."
      );
    case "merge":
      return "승인된 변경 사항을 main에 한 번에 반영합니다. 데이터셋은 main에서 빌드를 실행할 때 갱신됩니다.";
    case "approve_file":
      return (
        a.apiName +
        ".sql 검토를 완료합니다. 변경안 전체는 별도로 승인해야 합니다."
      );
    case "reject_file":
      return (
        a.apiName +
        ".sql 수정을 요청합니다. 변경안을 다시 승인할 때까지 병합이 중단됩니다."
      );
    case "approve":
      return "현재 커밋을 검토하고 병합할 수 있도록 승인합니다.";
    case "request_changes":
      return "작성자에게 필요한 변경을 알립니다. 다음 승인까지 병합할 수 없습니다.";
    case "comment":
      return a.line
        ? a.line.apiName + ".sql · " + a.line.lineNumber + "행에 남깁니다."
        : "현재 버전에 의견을 남깁니다.";
    case "close":
      return "변경 사항을 main에 반영하지 않고 검토를 끝냅니다.";
  }
}
export function ReviewDialog({
  repo,
  action,
}: {
  repo: ReviewWorkspace;
  action: Action;
}) {
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [from, setFrom] = useState(
    action.kind === "branch" ? action.source : undefined,
  );
  const [chosen, setChosen] = useState(
    "branch" in action ? action.branch : undefined,
  );
  const a: Action =
    action.kind === "branch"
      ? { ...action, source: from }
      : (action.kind === "propose" || action.kind === "tag") && chosen
        ? { ...action, branch: chosen }
        : action;
  const choices =
    repo.data?.branches.filter(
      (b) =>
        b.owner === repo.data?.actor &&
        (a.kind === "tag" ||
          (b.status === "open" &&
            !repo.data.pullRequests.some(
              (p) => p.branchId === b.id && isOpen(p),
            ))),
    ) ?? [];
  const { kind } = a;
  const target = "branch" in a ? a.branch : "pull" in a ? a.pull : from;
  const asksTitle = ["branch", "tag", "propose"].includes(kind);
  const asksMessage = !["branch", "merge", "archive", "close"].includes(kind);
  const required = [
    "commit",
    "comment",
    "request_changes",
    "reject_file",
  ].includes(kind);
  const valid =
    (!asksTitle || !!title.trim()) && (!required || !!message.trim());
  const client = repo.client.code;
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid || repo.busy) return;
    const head = { expectedCommit: target?.commitId ?? "" };
    const name = title.trim();
    const key = JSON.stringify([
      kind,
      target?.id,
      head,
      name,
      message,
      "pull" in a ? [a.apiName, a.line] : null,
    ]);
    switch (a.kind) {
      case "branch":
        return void repo.execute(
          key,
          (o) =>
            client.createBranch(
              { name, fromBranchId: from?.id, fromCommitId: from?.commitId },
              o,
            ),
          (r) => {
            toast.success(name + " 브랜치를 만들었습니다.");
            repo.editBranch(
              r.branchId,
              from?.id === repo.branchId || (!from && !repo.branchId)
                ? (new URLSearchParams(location.search).get("file") ??
                    undefined)
                : undefined,
            );
          },
        );
      case "commit": {
        const { apiName, inputs, mode, outputDatasetRef, sql, checks } =
          definition(a.tab);
        return void repo.execute(
          key,
          (o) =>
            client.commit(
              a.branch.id,
              {
                ...head,
                apiName,
                inputs,
                mode,
                outputDatasetRef,
                sql,
                checks,
                message,
              },
              o,
            ),
          async (r) => {
            toast.success(shortId(r.commitId) + "에 커밋했습니다.");
            await a.saved(r.commitId);
          },
        );
      }
      case "tag":
        return void repo.execute(
          key,
          (o) =>
            client.tag(
              a.branch.id,
              { ...head, name, message, commitId: a.commitId },
              o,
            ),
          () => repo.go("tags"),
        );
      case "propose":
        return void repo.execute(
          key,
          (o) =>
            client.propose(
              a.branch.id,
              { ...head, title: name, description: message },
              o,
            ),
          (r) =>
            repo.go("review", { branchId: a.branch.id, pullId: r.resourceId }),
        );
      case "archive":
        return void repo.execute(
          key,
          (o) => client.archive(a.branch.id, head, o),
          () => repo.go("branches", { branchId: "" }),
        );
      case "merge":
        return void repo.execute(
          key,
          (o) => client.merge(a.pull.id, head, o),
          () => {
            repo.refreshMain();
            toast.success("선택한 SQL을 main에 병합했습니다.");
          },
        );
      default: {
        const op = a.kind;
        return void repo.execute(
          key,
          (o) =>
            client.review(
              a.pull.id,
              { ...head, kind: op, message, apiName: a.apiName, ...a.line },
              o,
            ),
          () => void toast.success("검토 이력에 기록했습니다."),
        );
      }
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) repo.prompt(null);
      }}
    >
      <DialogContent className="gap-3 sm:max-w-[490px]">
        <DialogTitle>{labels[kind][0]}</DialogTitle>
        <DialogDescription className="text-[13px]">
          {explanation(a)}
        </DialogDescription>
        <form className="flex flex-col gap-3 text-[13px]" onSubmit={submit}>
          {kind === "branch" ? (
            <label className="grid gap-1">
              시작할 브랜치
              <select
                className="cr-input"
                disabled={repo.busy}
                value={from?.id ?? ""}
                onChange={(e) =>
                  setFrom(
                    repo.data?.branches.find((b) => b.id === e.target.value),
                  )
                }
              >
                <option value="">main</option>
                {repo.data?.branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} · {shortId(b.commitId)}
                  </option>
                ))}
              </select>
            </label>
          ) : (a.kind === "propose" || a.kind === "tag") &&
            !a.commitId &&
            choices.length > 1 ? (
            <label className="grid gap-1">
              대상 브랜치
              <select
                className="cr-input"
                disabled={repo.busy}
                value={a.branch.id}
                onChange={(e) =>
                  setChosen(choices.find((b) => b.id === e.target.value))
                }
              >
                {choices.map((b) => (
                  <option value={b.id} key={b.id}>
                    {b.name} · {shortId(b.commitId)}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            target && (
              <div className="flex items-center gap-2 rounded-sm bg-muted px-2 py-1.5">
                <GitBranch size={14} />
                <span className="truncate">
                  {"name" in target ? target.name : target.title}
                </span>
                <code className="ml-auto">
                  {shortId(
                    a.kind === "tag"
                      ? (a.commitId ?? target.commitId)
                      : target.commitId,
                  )}
                </code>
              </div>
            )
          )}
          {asksTitle && (
            <label className="grid gap-1">
              {kind === "propose"
                ? "요청 제목"
                : kind === "tag"
                  ? "태그 이름"
                  : "브랜치 이름"}
              <input
                className="cr-input"
                autoFocus
                required
                disabled={repo.busy}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={kind === "propose" ? 200 : 96}
                placeholder={
                  kind === "branch"
                    ? "feature/order-summary"
                    : kind === "tag"
                      ? "v1.0"
                      : "어떤 내용이 달라지나요?"
                }
              />
              {kind !== "propose" && (
                <span className="text-xs text-muted-foreground">
                  공백 없이 문자, 숫자, 밑줄, 마침표, 빗금, 하이픈을 사용할 수
                  있습니다.
                </span>
              )}
            </label>
          )}
          {asksMessage && (
            <label className="grid gap-1">
              {kind === "commit"
                ? "커밋 메시지"
                : required
                  ? "의견"
                  : "설명 (선택)"}
              <textarea
                className="cr-input min-h-24"
                disabled={repo.busy}
                autoFocus={!asksTitle}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                maxLength={kind === "commit" ? 500 : 2000}
                required={required}
                placeholder={
                  kind === "commit" ? "무엇을 왜 바꾸셨나요?" : "내용 입력…"
                }
              />
            </label>
          )}
          {repo.error != null && <ErrorState error={repo.error} />}
          <DialogFooter>
            <button
              className="cr-btn"
              type="button"
              disabled={repo.busy}
              onClick={() => repo.prompt(null)}
            >
              취소
            </button>
            <button
              className={
                kind === "close" || kind === "archive"
                  ? "cr-btn cr-danger"
                  : "cr-btn cr-primary"
              }
              type="submit"
              disabled={repo.busy || !valid}
            >
              {repo.busy && <Loader2 className="animate-spin" size={14} />}
              {labels[kind][1]}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

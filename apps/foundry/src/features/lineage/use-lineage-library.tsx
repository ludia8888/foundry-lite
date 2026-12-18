import { useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import {
  idempotencyKey,
  normalizeFoundryLiteError,
  retryWithBackoff,
  type LineageGraphFile,
  type LineageGraphDocument,
} from "@foundry-lite/sdk";
import {
  ClipboardPaste,
  FilePlus2,
  FolderOpen,
  Link2,
  Save,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ErrorState } from "@/components/shared/ErrorState";
import { LoadingState } from "@/components/shared/LoadingState";
import { useScreenQuery } from "@/lib/use-screen-query";
import { useBrowserSession } from "@/features/auth/BrowserAuthGate";
import {
  ProjectFileChooser,
  type NewFileLocation,
} from "@/features/projects/ProjectFileChooser";
import { projectHref } from "@/features/projects/use-resource-browser";
import { canShow } from "./graph-tools";
import { clipboardTarget, fileRoute } from "./lineage-file-links";
import type { GraphView } from "./graph-session";

type Mode = "open" | "create" | "clipboard" | "update";
type Props = {
  file?: LineageGraphFile;
  doc: LineageGraphDocument;
  view: GraphView;
  close: () => void;
};
type Question = { title: string; hint: string; to: string; confirm: string };
const row =
  "flex h-7 w-full items-center gap-2 rounded-sm px-2 text-left text-xs hover:bg-slate-100 disabled:opacity-50";
const names: Record<Mode, string> = {
  open: "그래프 열기",
  create: "다른 이름으로 저장",
  clipboard: "그래프 열기",
  update: "그래프 저장",
};

export function useLineageLibrary({ file, doc, view, close }: Props) {
  const { context } = useBrowserSession();
  const client = useFoundryLiteClient();
  const navigate = useNavigate();
  const [mode, setMode] = useState<Mode | null>(null);
  const [question, ask] = useState<Question | null>(null);
  const [pending, wait] = useState(false);
  const [text, change] = useState("");
  const [message, report] = useState("");
  const lock = useRef(false);
  const library = useScreenQuery(
    ["lineage-library", context.tenantId, context.userId, context.roles],
    () => client.resources.items.browse(),
    { enabled: mode !== null && mode !== "update" },
  );
  const partial =
    !!file &&
    file.document.state.ids.length !==
      canShow(view.model, file.document.state.ids).length;
  const editable = !!file?.canEdit && !partial;
  function show(next: Mode | null) {
    if (lock.current) return;
    close();
    ask(null);
    report("");
    change("");
    setMode(next);
  }
  function move(to: string, replace = false) {
    setMode(null);
    ask(null);
    navigate(to, { replace });
  }
  async function withLock(task: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    wait(true);
    report("");
    try {
      await task();
    } catch (err) {
      const fault = normalizeFoundryLiteError(err);
      report(
        fault.status === 409
          ? "다른 사람이 파일을 변경했거나 파일 위치가 바뀌었습니다. 현재 작업을 다른 이름으로 저장하거나 최신 파일을 다시 여세요."
          : fault.status === 403
            ? "프로젝트 권한 또는 원본 데이터의 열람 권한을 확인해 주세요."
            : fault.status === 404
              ? "파일이나 데이터 버전을 찾을 수 없습니다."
              : "처리할 수 없습니다. 선택한 항목과 네트워크 연결을 확인해 주세요.",
      );
    } finally {
      lock.current = false;
      wait(false);
    }
  }

  function saveAs(location: NewFileLocation) {
    void withLock(async () => {
      const opts = {
        idempotencyKey: idempotencyKey("lineage.create", location.projectId),
      };
      const created = await retryWithBackoff(() =>
        client.operations.lineage.createFile(
          { ...location, document: doc },
          opts,
        ),
      );
      toast.success("프로젝트에 그래프를 저장했습니다.");
      move(fileRoute(created.rid));
    });
  }

  function save() {
    if (!file || !editable || !doc.state.ids.length) {
      show("create");
      return;
    }
    const current = file.resource;
    show("update");
    void withLock(async () => {
      const opts = {
        idempotencyKey: idempotencyKey("lineage.update", current.rid),
      };
      const updated = await retryWithBackoff(() =>
        client.operations.lineage.updateFile(
          current.rid,
          { expectedUpdatedAt: current.updatedAt, document: doc },
          opts,
        ),
      );
      toast.success("그래프 변경 사항을 저장했습니다.");
      move(fileRoute(updated.rid), true);
    });
  }

  function openFile(rid: string) {
    void withLock(async () => {
      const next = await client.operations.lineage.getFile(rid);
      if (
        next.document.branch !== doc.branch ||
        next.document.pinnedVersionId !== doc.pinnedVersionId
      ) {
        ask({
          title: "저장된 브랜치로 전환할까요?",
          hint:
            "이 파일은 " +
            next.document.branch +
            " 브랜치" +
            (next.document.pinnedVersionId ? "의 특정 데이터 버전" : "") +
            "를 사용합니다.",
          to: fileRoute(rid),
          confirm: "전환하고 열기",
        });
      } else if (file)
        ask({
          title: "다른 그래프를 열까요?",
          hint: next.resource.displayName,
          to: fileRoute(rid),
          confirm: "파일 열기",
        });
      else move(fileRoute(rid));
    });
  }

  function readClipboard() {
    if (!library.data) return;
    const target = clipboardTarget(text, library.data, view.model, doc.branch);
    if (target.kind === "error") report(target.message);
    else if (target.kind === "file") openFile(target.rid);
    else
      ask({
        title: "선택한 데이터셋을 열까요?",
        hint: "현재 브랜치에서 " + target.count + "개 데이터셋을 엽니다.",
        to: target.href,
        confirm: "데이터셋 열기",
      });
  }
  async function copy() {
    if (!file) return;
    try {
      await navigator.clipboard.writeText(
        new URL(fileRoute(file.resource.rid), window.location.origin).href,
      );
      toast.success("저장된 프로젝트 파일의 링크를 복사했습니다.");
      close();
    } catch {
      toast.error("클립보드 권한을 확인해 주세요.");
    }
  }
  const actions = (
    <div className="space-y-0.5 border-b pb-2">
      {file && (
        <>
          <p className="truncate px-2 pb-1 font-semibold">
            {file.resource.displayName}
          </p>
          {!editable && (
            <p className="px-2 pb-1 text-[11px] leading-relaxed text-amber-800">
              {file.hiddenNodeCount || partial
                ? "볼 수 없는 항목이 있어 원본을 덮어쓸 수 없습니다."
                : "읽기 전용입니다."}{" "}
              변경 사항은 다른 이름으로 저장할 수 있습니다.
            </p>
          )}
          <button
            type="button"
            className={row}
            disabled={!editable || !doc.state.ids.length}
            onClick={save}
          >
            <Save className="size-3.5" />
            프로젝트 파일 저장
          </button>
        </>
      )}
      <button
        type="button"
        className={row}
        disabled={!doc.state.ids.length}
        onClick={() => show("create")}
      >
        <FilePlus2 className="size-3.5" />
        프로젝트에 다른 이름으로 저장…
      </button>
      <button type="button" className={row} onClick={() => show("open")}>
        <FolderOpen className="size-3.5" />
        프로젝트 그래프 열기…
      </button>
      {file && (
        <>
          <button type="button" className={row} onClick={() => void copy()}>
            <Link2 className="size-3.5" />
            저장된 파일 링크 복사
          </button>
          <Link
            className={row}
            to={projectHref(
              file.resource.projectId,
              file.resource.folderId,
              file.resource.rid,
            )}
          >
            <Users className="size-3.5" />
            프로젝트에서 공유 권한 보기
          </Link>
        </>
      )}
    </div>
  );
  const feedback = message ? (
    <div
      role="alert"
      className="border-t border-red-200 bg-red-50 p-3 text-xs text-red-800"
    >
      {message}
    </div>
  ) : null;
  const dialog = (
    <Dialog
      open={!!mode}
      onOpenChange={(open) => {
        if (!open) show(null);
      }}
    >
      <DialogContent className="max-h-[92dvh] gap-0 overflow-y-auto p-0 sm:max-w-[48rem]">
        <DialogHeader className="border-b px-4 py-3 text-left">
          <DialogTitle className="text-sm">{mode && names[mode]}</DialogTitle>
          <DialogDescription className="sr-only">
            그래프 파일과 프로젝트 위치 선택
          </DialogDescription>
        </DialogHeader>
        {question ? (
          <div className="space-y-4 p-4 text-xs">
            <h3 className="text-sm font-semibold">{question.title}</h3>
            <p>{question.hint} 저장하지 않은 화면 변경은 사라집니다.</p>
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="outline" onClick={() => ask(null)}>
                취소
              </Button>
              <Button size="sm" onClick={() => move(question.to)}>
                {question.confirm}
              </Button>
            </div>
          </div>
        ) : mode === "update" ? (
          <>
            {feedback}
            <div className="flex flex-wrap justify-end gap-2 p-4 text-xs">
              {pending ? (
                "변경 사항을 저장하고 있습니다…"
              ) : (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => show(null)}
                  >
                    닫기
                  </Button>
                  {file && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => move(fileRoute(file.resource.rid), true)}
                    >
                      최신 파일 열기
                    </Button>
                  )}
                  <Button size="sm" onClick={() => show("create")}>
                    다른 이름으로 저장
                  </Button>
                </>
              )}
            </div>
          </>
        ) : (
          <>
            {(mode === "open" || mode === "clipboard") && (
              <div className="flex gap-3 border-b bg-slate-50 px-4 pt-2.5 text-xs">
                {(["open", "clipboard"] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => show(value)}
                    aria-pressed={mode === value}
                    className={
                      "border-b-2 pb-2 " +
                      (mode === value
                        ? "border-blue-600 text-blue-700"
                        : "border-transparent")
                    }
                  >
                    {value === "open" ? "저장한 그래프" : "클립보드"}
                  </button>
                ))}
              </div>
            )}
            {library.error ? (
              <ErrorState
                error={library.error}
                onRetry={() => void library.reload()}
              />
            ) : !library.data ? (
              <div className="p-4">
                <LoadingState rowCount={4} />
              </div>
            ) : mode === "clipboard" ? (
              <div className="space-y-3 p-4 text-xs">
                <p>
                  그래프의 RID 또는 주소를 붙여넣으세요. 여러 데이터셋은
                  이름이나 ID를 쉼표 또는 줄바꿈으로 구분합니다.
                </p>
                <textarea
                  autoFocus
                  aria-label="그래프 또는 데이터셋 식별자"
                  className="h-32 w-full rounded-sm border p-2 font-mono text-xs"
                  value={text}
                  maxLength={18000}
                  onChange={(e) => {
                    change(e.target.value);
                    report("");
                  }}
                  placeholder="clean.orders, raw.erp_orders"
                />
                {feedback}
                <div className="flex justify-end gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => show(null)}
                  >
                    취소
                  </Button>
                  <Button
                    size="sm"
                    disabled={pending || !text.trim()}
                    onClick={readClipboard}
                  >
                    <ClipboardPaste className="size-3.5" />
                    붙여넣은 항목 열기
                  </Button>
                </div>
              </div>
            ) : (
              <ProjectFileChooser
                resourceType="data_lineage"
                snapshot={library.data}
                reload={library.reload}
                close={() => show(null)}
                option={
                  mode === "create"
                    ? {
                        kind: "save",
                        initialName: file
                          ? file.resource.displayName + " 사본"
                          : "",
                        initialLocation: file?.resource,
                        onSave: saveAs,
                      }
                    : { kind: "open", onOpen: (row) => openFile(row.rid) }
                }
                loading={pending}
                feedback={feedback}
              />
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
  return { actions, dialog, save, editable };
}

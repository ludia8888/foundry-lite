import {
  CloudCheck,
  Copy,
  FolderClosed,
  History,
  LockKeyhole,
  RefreshCw,
  Save,
  SaveAll,
  Undo2,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { Link } from "react-router";
import { projectHref } from "@/features/projects/use-resource-browser";
import { useDrafts } from "./Drafts";
import { WorksheetSaveDialog } from "./WorksheetSaveDialog";
import { WorksheetHistory } from "./WorksheetHistory";
import { SqlWorkspace } from "./SqlWorkspace";
import {
  changed,
  isLocked,
  isStale,
  issueMessage,
  matches,
  startTask,
  type Tab,
  type Task,
} from "./worksheet-state";

type Props = {
  tab: Tab;
  hidden: boolean;
  hideNarrow: () => void;
  sidebar: ReactNode;
  create: (ref: string, draft?: Tab["draft"]) => void;
  created: (id: string) => void;
  copy: () => void;
  refresh: () => void;
  canCreate: boolean;
};

export function WorksheetWorkspace({
  tab,
  hidden,
  hideNarrow,
  sidebar,
  create,
  created,
  copy,
  refresh,
  canCreate,
}: Props) {
  const { setTabs, change } = useDrafts();
  const [dialog, show] = useState<"save" | "history" | null>(null);
  const { file, draft, id } = tab;
  const info = file?.info;
  const locked = isLocked(file);
  const busy = file?.busy;
  const failure = file?.failed;
  const modified = file && (!matches(draft, file.saved) || !!file.revision);
  const canSave =
    !!draft.sql.trim() &&
    draft.sql.length <= 50000 &&
    !locked &&
    !failure &&
    !file?.nextSave &&
    (!busy || busy.kind === "draft") &&
    (!!info?.canEdit || canCreate);
  function start(spec: Omit<Task, "key">) {
    const task = { ...spec, key: crypto.randomUUID() };
    setTabs((list) =>
      list.map((item) => (item.id === id ? startTask(item, task) : item)),
    );
    show(null);
  }
  function save() {
    if (!canSave) return;
    if (!file) show("save");
    else start({ kind: "save", document: draft });
  }
  function retry() {
    setTabs((list) =>
      list.map((item) => {
        const prev = item.file;
        if (item.id !== id || !prev?.failed?.retryable || prev.busy)
          return item;
        return {
          ...item,
          file: { ...prev, busy: prev.failed.task, failed: undefined },
        };
      }),
    );
  }
  function discard() {
    if (
      file &&
      window.confirm(
        "이 워크시트의 내 초안을 버리고 저장된 버전으로 돌아갈까요?",
      )
    )
      start({ kind: "discard", document: file.saved });
  }
  const blocked = failure?.status === 403 || failure?.status === 404;
  return (
    <section
      className="flex h-full min-h-0 flex-col"
      aria-label="SQL 작업 영역"
      onKeyDown={(event) => {
        if (
          (event.metaKey || event.ctrlKey) &&
          event.key.toLowerCase() === "s"
        ) {
          event.preventDefault();
          if (!dialog) save();
        }
      }}
    >
      <div className="flex h-8 shrink-0 items-center gap-1 overflow-x-auto border-b px-2 whitespace-nowrap">
        {info && file ? (
          <>
            {info.projectId ? (
              <Link
                className="ide-action text-primary"
                aria-label="프로젝트 파일"
                to={projectHref(
                  info.projectId,
                  info.folderId,
                  info.rid ?? undefined,
                )}
              >
                <FolderClosed size={13} />
                <span className="max-md:hidden">프로젝트 파일</span>
              </Link>
            ) : (
              <span className="flex items-center gap-1 text-muted-foreground">
                <LockKeyhole size={12} />
                <span className="max-md:sr-only">나만 보기</span>
              </span>
            )}
            <button
              className="ide-action text-primary"
              title="버전 기록"
              aria-label="버전 기록"
              onClick={() => show("history")}
              disabled={blocked}
            >
              <History size={14} />v{info.head}
            </button>
            <span
              className="mr-auto flex min-w-0 items-center gap-1 px-1 text-[11px] max-md:truncate text-muted-foreground"
              role="status"
              aria-live="polite"
            >
              {!info.canEdit ? (
                "읽기 전용"
              ) : failure ? (
                "저장 중단"
              ) : busy ? (
                "저장 중…"
              ) : isStale(file) ? (
                "이전 버전의 초안"
              ) : changed(tab) ? (
                "저장 대기 중"
              ) : (
                <>
                  <CloudCheck size={13} className="text-emerald-600" />
                  {file.revision ? "개인 초안 자동 저장됨" : "버전 저장됨"}
                </>
              )}
            </span>
            <button
              className="ide-icon"
              title="최신 워크시트 다시 열기"
              aria-label="최신 워크시트 다시 열기"
              disabled={!!busy}
              onClick={refresh}
            >
              <RefreshCw size={13} />
            </button>
            {info.canEdit && modified && !failure && (
              <button
                className="ide-action"
                disabled={!!busy}
                title="초안 버리기"
                onClick={discard}
              >
                <Undo2 size={13} />
                <span className="max-md:sr-only">초안 버리기</span>
              </button>
            )}
            {canCreate && !blocked && (
              <button
                className="ide-action"
                disabled={!draft.sql.trim() || !!busy}
                title="다른 이름으로 저장"
                onClick={() => show("save")}
              >
                <SaveAll size={13} />
                <span className="max-md:sr-only">다른 이름으로 저장</span>
              </button>
            )}
            {(!info.canEdit || locked || failure) && !blocked && (
              <button
                className="ide-action"
                title="스크래치패드로 복사"
                onClick={copy}
              >
                <Copy size={13} />
                <span className="max-md:sr-only">스크래치패드로 복사</span>
              </button>
            )}
          </>
        ) : (
          <span className="mr-auto min-w-0 truncate text-[11px] text-muted-foreground">
            임시 쿼리 · 새로고침하면 지워집니다.
          </span>
        )}
        {(info ? info.canEdit : canCreate) && (
          <button
            className="ide-action font-medium text-primary"
            title="저장 (Ctrl+S)"
            onClick={save}
            disabled={!canSave}
          >
            <Save size={14} />
            <span className="max-sm:sr-only">
              {file ? "버전 저장" : "워크시트 저장"}
            </span>
          </button>
        )}
      </div>
      {failure ? (
        <div
          role="alert"
          className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-destructive/5 px-3 py-1.5 text-xs text-destructive"
        >
          {issueMessage(failure.status)}
          {failure.retryable ? (
            <button className="ide-action" onClick={retry}>
              같은 요청 다시 시도
            </button>
          ) : (
            <button className="ide-action" onClick={refresh}>
              서버 내용 다시 열기
            </button>
          )}
        </div>
      ) : (
        file &&
        isStale(file) && (
          <p
            role="alert"
            className="shrink-0 border-b bg-amber-500/10 px-3 py-1.5 text-xs text-amber-900 dark:text-amber-300"
          >
            v{file.base}에 작성한 내 초안입니다. 최신 v{file.info.head}을
            확인하려면 사본을 저장한 다음 초안을 버리세요.
          </p>
        )
      )}
      <div className="min-h-0 flex-1">
        {!blocked && (
          <SqlWorkspace
            draft={draft}
            source={tab.source}
            hideBrowser={hidden}
            onInsert={hideNarrow}
            sidebar={sidebar}
            readOnly={locked}
            open={create}
            change={(update) => change(id, update)}
          />
        )}
      </div>
      {dialog === "save" && (
        <WorksheetSaveDialog
          draft={draft}
          initialName={file ? tab.label.slice(0, 197) + " 사본" : ""}
          close={() => show(null)}
          onSaved={(saved) => {
            show(null);
            created(saved);
          }}
        />
      )}
      {dialog === "history" && file && (
        <WorksheetHistory
          file={file}
          close={() => show(null)}
          restore={(version, document) =>
            start({ kind: "restore", version, document })
          }
        />
      )}
    </section>
  );
}

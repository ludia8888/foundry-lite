import { useEffect, useState } from "react";
import { Link } from "react-router";
import {
  GitPullRequest,
  GitCommitHorizontal,
  CalendarClock,
  CheckCheck,
  Code2,
  Command,
  Copy,
  FastForward,
  FilePlus2,
  Files,
  Hammer,
  History,
  Loader2,
  Network,
  Save,
  Search,
} from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { RepoHeader, BranchMenu } from "./RepositoryNavigation";
import type { CodeRepositoryState } from "../use-code-repository";
import type { CodeTabs } from "../use-code-tabs";
import { isDirty, sourceLink, type CodePanel } from "../code-model";

export function CodeToolbar({
  code,
  tabs,
  canRun,
  toggleFiles,
  revealFiles,
}: {
  code: CodeRepositoryState;
  tabs: CodeTabs;
  canRun: boolean;
  toggleFiles: () => void;
  revealFiles: () => void;
}) {
  const [palette, setPalette] = useState(false);
  const [q, setQ] = useState("");
  const { file, draft } = tabs.current;
  const busy = code.submit.isRunning;
  const { repo } = code;
  const { branch, currentPull } = repo;
  const canCheck =
    !!branch &&
    branch.status === "open" &&
    !repo.pinned &&
    !!repo.details?.changed.length &&
    !busy &&
    !isDirty(tabs.current);
  const canPropose =
    branch && repo.canEdit && !currentPull && !!repo.details?.changed.length;
  const canSave = canRun && (!file || isDirty(tabs.current));
  function copyFileLink() {
    if (!file) return;
    void navigator.clipboard
      .writeText(branch ? location.href : location.origin + sourceLink(file))
      .then(
        () => toast.success("저장된 SQL 링크를 복사했습니다."),
        () => toast.error("클립보드에 접근할 수 없습니다."),
      );
  }
  const show = (panel: CodePanel) => () => code.setPanel(panel);
  const commands = [
    {
      name: "파일 찾기",
      icon: Search,
      key: "⌘ P",
      run: () => {
        revealFiles();
        requestAnimationFrame(() =>
          document.getElementById("sql-files-search")?.focus(),
        );
      },
    },
    {
      name: "새 SQL 파일",
      icon: FilePlus2,
      run: () => tabs.create(),
      disabled: busy || tabs.readonly,
    },
    {
      name: "사본 만들기",
      icon: Files,
      run: () => tabs.create(draft),
      disabled: busy || tabs.readonly,
    },
    {
      name: branch ? "커밋" : "저장",
      icon: Save,
      key: "⌘ S",
      run: () => void code.persist(false),
      disabled: !canSave,
    },
    {
      name: "미리보기",
      icon: FastForward,
      key: "⌘ Enter",
      run: code.previewDraft,
      disabled: busy || code.preview.isRunning,
    },
    {
      name: "빌드",
      icon: Hammer,
      run: () => void code.persist(true),
      disabled: !canRun || !!branch,
    },
    { name: "변경 내용", icon: Code2, run: show("changes") },
    { name: "입력 및 검사", icon: CheckCheck, run: show("inputs") },
    { name: "빌드 이력", icon: History, run: show("history") },
    {
      name: "입력 변경 감지 및 실행",
      icon: CalendarClock,
      run: show("scheduler"),
      disabled: !!branch,
    },
    {
      name: "저장된 코드 링크 복사",
      icon: Copy,
      run: copyFileLink,
      disabled: !file,
    },
  ];
  const matches = commands.filter((c) =>
    c.name.toLowerCase().includes(q.toLowerCase()),
  );
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (repo.action) return;
      if (event.key === "F1") {
        event.preventDefault();
        setPalette(!palette);
        setQ("");
        return;
      }
      if (!(event.metaKey || event.ctrlKey) || palette || tabs.discard) return;
      const key = event.key.toLowerCase();
      const command = commands.find((c) => c.key?.toLowerCase() === "⌘ " + key);
      if (!command) return;
      event.preventDefault();
      if (!command.disabled && !event.repeat) command.run();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  function choose(c: (typeof commands)[number]) {
    if (c.disabled) return;
    setPalette(false);
    c.run();
  }
  const output = file?.history.find(
    (h) => h.runId === file.runId,
  )?.outputVersionId;
  const lineage = new URLSearchParams({
    ref: draft.outputDatasetRef,
    tab: "logic",
  });
  if (output) lineage.set("version", output);
  return (
    <>
      <header className="flex shrink-0 flex-col bg-card">
        <RepoHeader repo={repo}>
          {file && (
            <>
              {!branch && (
                <Link
                  title="데이터 계보 열기"
                  className="ide-action text-muted-foreground"
                  to={"/lineage?" + lineage}
                >
                  <Network size={14} />
                  <span className="hidden lg:inline">데이터 계보</span>
                </Link>
              )}
              <button
                className="ide-icon"
                title="저장된 코드 링크 복사"
                onClick={copyFileLink}
              >
                <Copy size={14} />
              </button>
            </>
          )}
          <button
            title="명령 팔레트 (F1)"
            className="ide-action text-muted-foreground"
            onClick={() => {
              setPalette(true);
              setQ("");
            }}
          >
            <Command size={14} /> F1
          </button>
        </RepoHeader>
        <div className="flex h-[34px] items-center gap-1 overflow-x-auto border-b bg-muted/35 px-2">
          <button
            className="ide-icon"
            title="파일 탐색기 접기 또는 펼치기"
            onClick={toggleFiles}
          >
            <Files size={15} />
          </button>
          <BranchMenu repo={repo} disabled={busy} />
          {branch && (
            <button
              className="ide-icon"
              title="커밋 이력"
              onClick={() => repo.go("commits")}
            >
              <GitCommitHorizontal size={15} />
            </button>
          )}
          {branch && !repo.pinned && !!repo.details?.changed.length && (
            <button
              className="ide-action"
              title="커밋한 변경으로 브랜치 빌드 및 영향 분석"
              disabled={busy}
              onClick={() => repo.openBuild(branch)}
            >
              <Hammer size={14} />
              브랜치 빌드
            </button>
          )}
          {currentPull && (
            <button
              className="ide-action"
              onClick={() => repo.showPull(currentPull)}
            >
              <GitPullRequest size={13} />
              검토 보기
            </button>
          )}
          {canPropose && (
            <button
              className="ide-action"
              disabled={busy}
              onClick={() => repo.prompt({ kind: "propose", branch })}
            >
              <GitPullRequest size={13} />
              검토 요청
            </button>
          )}
          <button
            className="ide-icon"
            disabled={busy || tabs.readonly}
            title="현재 코드로 사본 만들기"
            onClick={() => tabs.create(draft)}
          >
            <FilePlus2 size={14} />
          </button>
          <div className="ml-auto flex shrink-0 items-center divide-x">
            <button
              className="ide-action font-medium"
              title="저장하지 않고 샘플 실행 (⌘/Ctrl + Enter)"
              disabled={!draft.sql.trim() || busy || code.preview.isRunning}
              onClick={code.previewDraft}
            >
              {code.preview.isRunning ? (
                <Loader2 className="animate-spin" size={14} />
              ) : (
                <FastForward size={14} fill="currentColor" />
              )}
              미리보기
            </button>
            <button
              className="ide-action font-medium"
              title={
                branch
                  ? "현재 브랜치에 커밋 (⌘/Ctrl + S)"
                  : "SQL 정의만 저장 (⌘/Ctrl + S)"
              }
              disabled={!canSave}
              onClick={() => void code.persist(false)}
            >
              <Save size={14} />
              {branch ? "커밋" : "저장"}
            </button>
            {branch ? (
              <button
                className="ide-action font-semibold text-[#166a4b] dark:text-green-400"
                disabled={!canCheck}
                title={
                  isDirty(tabs.current)
                    ? "변경을 커밋한 후 검사하세요."
                    : "커밋한 SQL 검사"
                }
                onClick={() => repo.check(branch)}
              >
                <CheckCheck size={14} />
                검사 실행
              </button>
            ) : (
              <button
                className="ide-action font-semibold text-[#166a4b] dark:text-green-400"
                title="현재 SQL을 저장하고 최신 입력으로 빌드"
                disabled={!canRun}
                onClick={() => void code.persist(true)}
              >
                {busy ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Hammer size={14} />
                )}
                빌드
              </button>
            )}
            <button
              className="ide-action font-medium"
              onClick={show("changes")}
            >
              <Code2 size={14} />
              변경 내용
            </button>
          </div>
        </div>
      </header>
      <Dialog open={palette} onOpenChange={setPalette}>
        <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-[480px]">
          <DialogTitle className="sr-only">명령 팔레트</DialogTitle>
          <DialogDescription className="sr-only">
            파일과 미리보기, 빌드 명령
          </DialogDescription>
          <label className="flex h-11 items-center gap-2 border-b px-3">
            <Search size={16} />
            <input
              autoFocus
              aria-label="명령 검색"
              className="min-w-0 flex-1 text-sm outline-none"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="명령 검색…"
              onKeyDown={(e) => {
                if (e.key === "Enter" && matches[0]) choose(matches[0]);
              }}
            />
          </label>
          <div className="max-h-[50vh] overflow-auto p-1">
            {matches.map((c) => (
              <button
                key={c.name}
                className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-[13px] hover:bg-muted focus:bg-muted disabled:opacity-40"
                onClick={() => choose(c)}
                disabled={c.disabled}
              >
                <c.icon size={14} />
                {c.name}
                <span className="ml-auto text-xs text-muted-foreground">
                  {c.key}
                </span>
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!tabs.discard}
        onOpenChange={(open) => {
          if (!open) tabs.setDiscard(null);
        }}
      >
        <DialogContent>
          <DialogTitle>수정한 파일을 닫을까요?</DialogTitle>
          <DialogDescription>
            {tabs.discard?.draft.apiName}.sql에서 저장하지 않은 변경 내용은
            사라집니다.
          </DialogDescription>
          <DialogFooter>
            <button
              className="ide-action"
              onClick={() => tabs.setDiscard(null)}
            >
              계속 편집
            </button>
            <button
              className="rounded bg-destructive px-3 py-1.5 text-sm text-white"
              onClick={() => {
                if (tabs.discard) tabs.close(tabs.discard, true);
              }}
            >
              저장하지 않고 닫기
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

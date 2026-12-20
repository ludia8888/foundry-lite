import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { ErrorState } from "@/components/shared/ErrorState";
import {
  ResizablePanelGroup,
  ResizablePanel,
  ResizableHandle,
} from "@/components/ui/resizable";
import {
  useReviewWorkspace,
  type ReviewWorkspace,
} from "./use-review-workspace";
import { ReviewDialog } from "./components/ReviewDialog";
import { RepoHeader } from "./components/RepositoryNavigation";
import { Branches, PullList, CommitList } from "./components/RepositoryLists";
import { ImpactWorkspace } from "./components/ImpactWorkspace";
import { PullReview } from "./components/PullReview";
import { ReviewChecks } from "./components/ReviewChecks";
import "./reviews.css";
import { draftProblems } from "./code-model";
import { useCodeTabs } from "./use-code-tabs";
import { useCodeRepository } from "./use-code-repository";
import { CodeToolbar } from "./components/CodeToolbar";
import { CodeStatusBar } from "./components/CodeStatusBar";
import { TransformTree } from "./components/TransformTree";
import { SqlEditor } from "./components/SqlEditor";
import { CodeInspector } from "./components/CodeInspector";
import "./code.css";

export default function CodeRepositoriesPage() {
  const repo = useReviewWorkspace();
  const { page } = repo;
  const error =
    repo.workspace.error ??
    (page === "code" && repo.branchId ? repo.branchQuery.error : null);
  const editorReady = page === "code" && (!repo.branchId || repo.details);
  return (
    <div className="code-workspace flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-card">
      {!editorReady && <RepoHeader repo={repo} />}
      {error && <ErrorState error={error} onRetry={() => void repo.reload()} />}
      {repo.error != null && !repo.action && (
        <div className="flex max-h-36 items-start overflow-auto border-b p-2">
          <ErrorState className="flex-1" error={repo.error} />
          <button className="cr-btn" onClick={repo.clearError}>
            닫기
          </button>
        </div>
      )}
      {repo.data?.isLimited && (
        <p className="border-b bg-muted px-3 py-1">
          종류별로 최근 200개 항목을 표시합니다.
        </p>
      )}
      {editorReady ? (
        <Editor key={repo.scope} repo={repo} />
      ) : page === "code" ? (
        !error && <p className="p-4">코드 불러오는 중…</p>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto bg-muted/55">
          {page === "checks" ? (
            <ReviewChecks repo={repo} />
          ) : page === "impact" ? (
            <ImpactWorkspace key={repo.scope} repo={repo} />
          ) : page === "commits" ? (
            <CommitList repo={repo} />
          ) : page === "pulls" ? (
            <PullList repo={repo} />
          ) : page === "review" ? (
            <PullReview repo={repo} />
          ) : (
            <Branches repo={repo} />
          )}
        </div>
      )}
      {repo.action && <ReviewDialog action={repo.action} repo={repo} />}
    </div>
  );
}
function Editor({ repo }: { repo: ReviewWorkspace }) {
  const tabs = useCodeTabs(repo);
  const code = useCodeRepository(tabs, repo);
  const [files, setFiles] = useState(() => window.innerWidth >= 680);
  const [expanded, setExpanded] = useState(false);
  const [cursor, setCursor] = useState("Ln 1, Col 1");
  const canRun =
    !draftProblems(tabs.current.draft).length &&
    !tabs.readonly &&
    !code.stale &&
    !tabs.current.file?.runId &&
    !tabs.opening &&
    !code.submit.isRunning &&
    !tabs.openError;
  useEffect(() => {
    if (!code.panel) setExpanded(false);
  }, [code.panel]);
  useEffect(() => {
    setCursor("Ln 1, Col 1");
  }, [tabs.current.id]);
  return (
    <div className="code-workspace flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-card">
      <CodeToolbar
        tabs={tabs}
        code={code}
        canRun={canRun}
        toggleFiles={() => setFiles(!files)}
        revealFiles={() => setFiles(true)}
      />
      {code.stale && (
        <div
          role="alert"
          className="flex items-center gap-3 border-b bg-amber-100 px-3 py-1 text-amber-950"
        >
          현재 파일과 브랜치의 최신 버전이 다릅니다. 편집 내용을 유지한 채 최신
          파일을 열어 비교하세요.
          <button
            className="cr-link"
            onClick={() =>
              void tabs.open(tabs.current.draft.apiName, undefined, true)
            }
          >
            최신 파일 열기
          </button>
        </div>
      )}
      {tabs.opening && (
        <div role="status" className="flex gap-2 bg-muted px-3 py-1">
          <Loader2 size={13} className="animate-spin" />
          {tabs.opening}.sql 불러오는 중…
        </div>
      )}
      {tabs.openError != null && (
        <div className="flex max-h-32 items-start gap-3 overflow-auto border-b p-2">
          <ErrorState className="flex-1" error={tabs.openError} />
          <button
            className="ide-action border"
            onClick={() => tabs.select(tabs.current)}
          >
            닫기
          </button>
        </div>
      )}
      <div className="min-h-0 min-w-0 flex-1">
        <ResizablePanelGroup orientation="vertical">
          {!(expanded && code.panel) && (
            <ResizablePanel id="editor" minSize="28%" defaultSize="55%">
              <ResizablePanelGroup orientation="horizontal">
                {files && (
                  <>
                    <ResizablePanel
                      id="files"
                      minSize="145px"
                      defaultSize="18%"
                      maxSize="45%"
                    >
                      <TransformTree tabs={tabs} code={code} />
                    </ResizablePanel>
                    <ResizableHandle className="hover:bg-primary" />
                  </>
                )}
                <ResizablePanel id="code" minSize="55%">
                  <SqlEditor tabs={tabs} code={code} onCursor={setCursor} />
                </ResizablePanel>
              </ResizablePanelGroup>
            </ResizablePanel>
          )}
          {code.panel && (
            <>
              {!expanded && <ResizableHandle className="hover:bg-primary" />}
              <ResizablePanel id="helpers" minSize="23%" defaultSize="45%">
                <CodeInspector code={code} tabs={tabs} canRun={canRun} />
              </ResizablePanel>
            </>
          )}
        </ResizablePanelGroup>
      </div>
      <CodeStatusBar
        code={code}
        tabs={tabs}
        expanded={expanded}
        toggle={() => setExpanded(!expanded)}
        cursor={cursor}
      />
    </div>
  );
}

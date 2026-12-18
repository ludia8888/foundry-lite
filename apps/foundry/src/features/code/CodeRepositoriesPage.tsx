import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { ErrorState } from "@/components/shared/ErrorState";
import {
  ResizablePanelGroup,
  ResizablePanel,
  ResizableHandle,
} from "@/components/ui/resizable";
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
  const tabs = useCodeTabs();
  const code = useCodeRepository(tabs);
  const [files, setFiles] = useState(() => window.innerWidth >= 680);
  const [expanded, setExpanded] = useState(false);
  const [cursor, setCursor] = useState("Ln 1, Col 1");
  const canRun =
    !draftProblems(tabs.current.draft).length &&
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

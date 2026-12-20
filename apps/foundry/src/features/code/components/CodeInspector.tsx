import {
  ArrowUpRight,
  CircleCheck,
  FileCode2,
  TriangleAlert,
} from "lucide-react";
import { Link } from "react-router";
import { cn } from "@/lib/utils";
import {
  datasetPreviewHref,
  draftProblems,
  inputPlaceholder,
  isDirty,
  unreferencedInputs,
} from "../code-model";
import type { CodeRepositoryState } from "../use-code-repository";
import type { CodeTabs } from "../use-code-tabs";
import { lineChanges } from "../line-changes";
import { ExecutionPanel, TransformSchedulerEvidence } from "./ExecutionPanel";
import { PreviewPanel } from "./PreviewPanel";

interface Props {
  code: CodeRepositoryState;
  tabs: CodeTabs;
  canRun: boolean;
}
export function CodeInspector({ code, tabs, canRun }: Props) {
  if (code.panel === "preview")
    return <PreviewPanel key={tabs.current.id} code={code} tabs={tabs} />;
  if (code.panel === "build")
    return <ExecutionPanel code={code} tabs={tabs} canRun={canRun} />;
  return (
    <div className="h-full overflow-auto bg-card">
      {code.panel === "scheduler" && (
        <div className="max-w-4xl p-3">
          <TransformSchedulerEvidence code={code} />
        </div>
      )}
      {code.panel === "changes" && <Changes tabs={tabs} code={code} />}
      {code.panel === "history" && <HistoryList tabs={tabs} code={code} />}
      {code.panel === "inputs" && <Inputs tabs={tabs} code={code} />}
      {code.panel === "issues" && <Issues tabs={tabs} code={code} />}
    </div>
  );
}
function Issues({ tabs, code }: Omit<Props, "canRun">) {
  const { draft } = tabs.current;
  const issues = [
    ...draftProblems(draft),
    ...unreferencedInputs(draft.sql, draft.inputs).map(
      (r) => r + " 입력을 쿼리에서 사용하지 않았습니다.",
    ),
  ];
  if (code.previewOwner === tabs.current.id && code.preview.error)
    issues.push(code.preview.error.message);
  if (code.submit.error) issues.push(code.submit.error.message);
  return (
    <div className="divide-y">
      {issues.length > 0 ? (
        issues.map((issue, i) => (
          <div key={i} className="flex gap-2 px-3 py-2">
            <TriangleAlert size={15} className="text-amber-600" />
            {issue}
          </div>
        ))
      ) : (
        <p className="flex items-center gap-2 p-3">
          <CircleCheck size={16} className="text-success" />
          입력 설정에 문제가 없습니다. 실행 오류는 미리보기에서 확인할 수
          있습니다.
        </p>
      )}
    </div>
  );
}
function Inputs({ tabs, code }: Omit<Props, "canRun">) {
  const { draft, pinned, file } = tabs.current;
  const latest =
    file?.history.find((h) => h.runId === file.runId) ?? file?.history[0];
  return (
    <div className="divide-y">
      <div className="flex items-center gap-3 bg-muted/30 p-2">
        <strong>입력 {Object.keys(draft.inputs).length}개</strong>
        <span className="text-muted-foreground">
          왼쪽 데이터셋을 선택해 추가하세요.
        </span>
      </div>
      {Object.entries(draft.inputs).map(([alias, ref]) => (
        <div key={alias} className="flex flex-wrap items-center gap-3 p-2">
          <Link
            to={datasetPreviewHref(ref, pinned[ref])}
            className="flex gap-1 text-primary hover:underline"
          >
            {ref} <ArrowUpRight size={13} />
          </Link>
          <span className="text-muted-foreground">{alias}</span>
          <button
            title="입력 참조 복사"
            className="ide-action font-mono"
            onClick={() =>
              void navigator.clipboard.writeText(inputPlaceholder(ref))
            }
          >
            {inputPlaceholder(ref)}
          </button>
          <button
            className="ide-action ml-auto border"
            disabled={code.submit.isRunning}
            onClick={() =>
              tabs.patch(tabs.current.id, {
                pinned:
                  !pinned[ref] && latest?.inputVersions[ref]
                    ? { ...pinned, [ref]: latest.inputVersions[ref] }
                    : Object.fromEntries(
                        Object.entries(pinned).filter(([key]) => key !== ref),
                      ),
              })
            }
            hidden={!pinned[ref] && !latest?.inputVersions[ref]}
          >
            {pinned[ref]
              ? "미리보기에 최신 버전 사용"
              : "미리보기에 빌드 당시 버전 사용"}
          </button>
        </div>
      ))}
      <p className="p-2">
        출력 <strong>{draft.outputDatasetRef}</strong> · {draft.mode} · 검사{" "}
        {draft.checks.length}개
      </p>
      {draft.checks.map((c, i) => (
        <pre className="p-2 text-[11px]" key={i}>
          {JSON.stringify(c)}
        </pre>
      ))}
      <p className="p-2 text-muted-foreground">
        입력 고정은 미리보기에 적용됩니다. 빌드 시점에는 최신 입력을 읽습니다.
      </p>
    </div>
  );
}
function HistoryList({ tabs, code }: Omit<Props, "canRun">) {
  const { file } = tabs.current;
  if (!file?.history.length)
    return (
      <p className="p-3 text-muted-foreground">
        이 SQL 파일의 빌드 기록이 없습니다.
      </p>
    );
  return (
    <table className="ide-table">
      <thead>
        <tr>
          <th></th>
          <th>빌드 시각</th>
          <th>상태</th>
          <th>SQL 버전</th>
          <th>입력</th>
          <th>출력</th>
        </tr>
      </thead>
      <tbody>
        {file.history.map((h, i) => (
          <tr
            key={h.runId}
            className={file.runId === h.runId ? "bg-primary/5" : ""}
          >
            <td>{i + 1}</td>
            <td>{new Date(h.createdAt).toLocaleString("ko-KR")}</td>
            <td
              className={
                h.status === "SUCCESS" ? "text-success" : "text-destructive"
              }
            >
              {h.status}
            </td>
            <td>
              <button
                className="ide-action font-mono text-primary"
                title={h.revision}
                aria-label={"빌드 SQL 열기 " + (i + 1)}
                disabled={code.submit.isRunning}
                onClick={() => void tabs.open(file.apiName, h.runId)}
              >
                <FileCode2 size={14} />
                {h.revision.slice(0, 10)}
                {h.revision === file.currentRevision ? " · 현재" : ""}
              </button>
            </td>
            <td title={Object.values(h.inputVersions).join(", ")}>
              {Object.keys(h.inputVersions).join(", ")}
            </td>
            <td>
              {h.outputVersionId && (
                <Link
                  className="flex items-center gap-1 text-primary hover:underline"
                  to={datasetPreviewHref(h.outputDatasetRef, h.outputVersionId)}
                >
                  {h.outputDatasetRef}
                  <ArrowUpRight size={12} />
                </Link>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
function Changes({ tabs, code }: Omit<Props, "canRun">) {
  const tab = tabs.current;
  const original = tab.file?.runId
    ? tabs.tabs.find(
        (t) => t.file?.apiName === tab.file?.apiName && !t.file?.runId,
      )?.draft
    : tab.saved;
  if (!original)
    return (
      <div className="p-3">
        비교할 현재 버전을 열어주세요.{" "}
        <button
          className="ide-action border"
          onClick={() => void tabs.open(tab.draft.apiName)}
        >
          현재 버전 열기
        </button>
      </div>
    );
  const differences = lineChanges(original.sql, tab.draft.sql);
  const added = differences.filter((d) => !d.left).length;
  const removed = differences.filter((d) => !d.right).length;
  return (
    <>
      <div className="sticky top-0 z-10 flex items-center gap-2 border-b bg-card p-2">
        <strong>{tab.draft.apiName}.sql</strong>
        <span className="text-muted-foreground">
          {tab.file?.runId ? "현재 탭 → 과거 빌드" : "처음 열었을 때 → 편집 중"}
        </span>
        <span className="text-green-700">+{added}</span>
        <span className="text-red-700">−{removed}</span>
        {isDirty(tab) && !tabs.readonly && !tab.file?.runId && (
          <button
            className="ide-action ml-auto border"
            disabled={code.submit.isRunning}
            onClick={() => tabs.patch(tab.id, { draft: tab.saved })}
          >
            변경 되돌리기
          </button>
        )}
      </div>
      {(["apiName", "inputs", "outputDatasetRef"] as const).map((k) =>
        JSON.stringify(original[k]) !== JSON.stringify(tab.draft[k]) ? (
          <div className="border-b px-3 py-1 font-mono" key={k}>
            {k} <del>{JSON.stringify(original[k])}</del> →{" "}
            {JSON.stringify(tab.draft[k])}
          </div>
        ) : null,
      )}
      <div className="w-max min-w-full font-mono leading-5">
        {differences.map((d, i) => (
          <div
            key={i}
            className={cn(
              "flex items-center gap-2",
              !d.left ? "bg-emerald-500/15" : !d.right ? "bg-red-500/15" : "",
            )}
          >
            <span className="w-10 text-right text-muted-foreground">
              {d.left}
            </span>
            <span className="w-10 text-right text-muted-foreground">
              {d.right}
            </span>
            <span className="w-3 text-center">
              {!d.left ? "+" : !d.right ? "−" : ""}
            </span>
            <pre className="pr-3">{d.text}</pre>
          </div>
        ))}
      </div>
    </>
  );
}

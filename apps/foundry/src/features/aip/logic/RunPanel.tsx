import { diagnostic } from "./diagnostics";
import { useState } from "react";
import { Link } from "react-router";
import {
  Bug,
  Check,
  ChevronDown,
  CircleCheck,
  CircleX,
  History,
  LoaderCircle,
  Play,
  Save,
  Square,
  Timer,
} from "lucide-react";
import type { AipLogicSummary } from "@foundry-lite/sdk";
import {
  Busy,
  CodeView,
  Copy,
  IconButton,
  Issue,
  timeLabel,
} from "../studio/common";
import type { SideProps } from "./LogicPage";
import { InputForm } from "./InputForm";
import { VarPill } from "./Fields";
import { textOf, visible } from "./values";

export function duration(ms?: number | null) {
  if (ms == null) return "–";
  return ms >= 1000
    ? (ms / 1000).toFixed(2) + "s"
    : ms.toFixed(ms < 100 ? 1 : 0) + "ms";
}
export function RunStatus({ row }: { row: AipLogicSummary }) {
  if (row.status === "running")
    return (
      <span className="aip-row">
        <LoaderCircle size={14} className="animate-spin" />
        Running
      </span>
    );
  if (row.status === "cancelled")
    return (
      <span className="aip-row aip-dim">
        <Square size={14} />
        Cancelled
      </span>
    );
  if (row.status === "failed" || row.passed === false)
    return (
      <span className="aip-row lg-error">
        <CircleX size={14} />
        {row.passed === false ? "Test failed" : "Failed"}
      </span>
    );
  return (
    <span className="aip-row">
      <CircleCheck className="lg-ok" size={14} />
      {row.passed ? "Passed" : "Successfully ran"}
    </span>
  );
}
export function HistoryRows({
  rows,
  runs,
  select,
}: { rows: AipLogicSummary[] } & Pick<SideProps, "runs" | "select">) {
  return (
    <div>
      {rows.map((r) => (
        <button
          className="lg-history-row"
          type="button"
          key={r.id}
          disabled={runs.pending || runs.stopping}
          aria-current={r.id === runs.result?.id}
          onClick={() => {
            select("run");
            void runs.inspect(r.id);
          }}
        >
          <div>
            <div className="aip-row">
              <strong>
                {r.testIndex == null ? "Run" : "Test " + (r.testIndex + 1)}
              </strong>
              <time>{timeLabel(r.createdAt)}</time>
            </div>
            <RunStatus row={r} />
          </div>
          <div>
            <small>
              {r.isPreview
                ? "Preview"
                : r.version
                  ? "v" + r.version
                  : "Draft " + r.sourceRevision}
            </small>
            <small>{duration(r.elapsedMs)}</small>
          </div>
        </button>
      ))}
    </div>
  );
}
function Output({ editor, runs, showDebug }: SideProps) {
  const r = runs.result;
  if (!r) return null;
  return (
    <div className="lg-stack lg-results">
      <div className="aip-row">
        <strong>Result</strong>
        <span className="lg-flex" />
        {r.canDebug && (
          <IconButton label="Open debugger" icon={Bug} onClick={showDebug} />
        )}
      </div>
      <RunStatus row={r} />
      <div className="aip-row wrap">
        <time>{timeLabel(r.createdAt)}</time>
        <small>
          {r.isPreview
            ? "Preview"
            : r.version
              ? "Published v" + r.version
              : "Draft " + r.sourceRevision}
        </small>
      </div>
      {runs.obsolete && (
        <div className="lg-warning">편집기와 다른 버전의 실행 결과입니다.</div>
      )}
      {r.reason && (
        <div role="alert" className="lg-warning">
          {diagnostic(r.reason)}
          {r.canDebug && (
            <small>
              {
                r.trace
                  ?.slice()
                  .reverse()
                  .find((s) => s.status === "failed")?.path
              }{" "}
              · {r.reason}
            </small>
          )}
          {!runs.obsolete && (
            <button
              type="button"
              className="aip-btn"
              disabled={runs.stopping || runs.pending}
              onClick={() =>
                void runs.start(
                  r.testIndex === null ? {} : { test: r.testIndex },
                )
              }
            >
              Retry
            </button>
          )}
        </div>
      )}
      {r.status === "completed" &&
        (r.proposals.length ? (
          <div className="lg-proposals">
            <strong>Proposed ontology edits</strong>
            <p>
              원본에 적용되지 않았습니다. 게시한 함수의 제안은 별도 승인을
              요청할 수 있습니다.
            </p>
            {r.proposals.map((p, i) => (
              <section key={p.path}>
                <strong>{p.actionType}</strong>
                <span>
                  {p.objectType} · {p.objectId} · v{p.expectedObjectVersion}
                </span>
                <CodeView value={p.parameters} />
                {p.review ? (
                  <Link className="aip-link" to="/approvals">
                    <Check size={13} />
                    검토 요청됨
                  </Link>
                ) : p.canRequestReview ? (
                  <button
                    type="button"
                    className="aip-btn"
                    disabled={runs.stopping || !!runs.obsolete}
                    onClick={() => void runs.control(r, i)}
                  >
                    Request review
                  </button>
                ) : (
                  <small>Preview only</small>
                )}
              </section>
            ))}
          </div>
        ) : (
          <div className="lg-answer">
            <Copy label="Copy result" text={textOf(r.output)} />
            <div>{textOf(r.output) || '""'}</div>
          </div>
        ))}
      {r.elapsedMs != null && (
        <div className="aip-row wrap">
          <Timer size={13} />
          <small>In {duration(r.elapsedMs)}</small>
          {!!r.usage.modelCalls && (
            <small>
              {r.usage.inputTokens?.toLocaleString()} in ·{" "}
              {r.usage.outputTokens?.toLocaleString()} out
            </small>
          )}
        </div>
      )}
      {r.canDebug && !!editor.definition.blocks.length && r.truncated && (
        <small>상세 기록 일부가 크기 제한을 초과했습니다.</small>
      )}
    </div>
  );
}
export function RunPanel(props: SideProps & { saveTest: () => void }) {
  const { editor, runs, select, saveTest } = props;
  const { inputs, output, blocks } = editor.definition;
  const [shown, toggle] = useState(false);
  const selected = visible(blocks, inputs)
    .slice(inputs.length)
    .find((v) => v.name === output);
  const busy = runs.pending || runs.stopping;
  const cancel =
    runs.mine ?? (runs.result?.status === "running" ? runs.result : null);
  return (
    <>
      <div className="lg-scroll">
        <div className="lg-panel-header">
          <strong>Run</strong>
          <p>
            {editor.file.isPublished
              ? "게시된 버전으로 실행합니다."
              : "입력과 함수 결과를 확인하세요. 여기에서는 제안한 변경이 원본에 적용되지 않습니다."}
          </p>
        </div>
        <div className="lg-part lg-stack">
          <div className="aip-row">
            <strong>Function inputs</strong>
            <span className="lg-flex" />
            <button
              className="aip-link"
              disabled={busy}
              onClick={() => {
                runs.setInputs({});
                runs.clear();
              }}
            >
              Clear
            </button>
          </div>
          <InputForm
            fields={inputs}
            values={runs.inputs}
            disabled={busy}
            change={(v) => {
              runs.setInputs(v);
              runs.clear();
            }}
          />
        </div>
        <div className="lg-part aip-row wrap">
          <strong>Function output</strong>
          <span className="lg-flex" />
          {selected ? (
            <VarPill item={selected} />
          ) : (
            <small>
              {editor.file.canReviewSource ? "Not set" : "Published result"}
            </small>
          )}
        </div>
        {runs.pending && !runs.result && <Busy>실행 중…</Busy>}
        <Output {...props} />
        <Issue error={runs.recent.error} onRetry={runs.recent.reload} />
      </div>
      <div className="lg-run-bottom">
        {editor.dirty && (
          <small>Preview · 저장 전 변경 사항을 포함합니다.</small>
        )}
        <div className="aip-row">
          {cancel ? (
            <button
              className="aip-btn lg-stop"
              disabled={runs.stopping}
              onClick={() => void runs.control(cancel)}
            >
              <Square size={13} />
              Cancel run
            </button>
          ) : (
            <button
              className="aip-btn primary"
              title="Run · Ctrl Shift D"
              aria-label="Run function"
              disabled={busy || editor.saving || !!editor.problems.length}
              onClick={() => void runs.start()}
            >
              {busy ? (
                <LoaderCircle size={14} className="animate-spin" />
              ) : (
                <Play size={13} fill="currentColor" />
              )}
              Run <kbd>Ctrl ⇧ D</kbd>
            </button>
          )}
          {editor.editable && (
            <IconButton
              label="Save inputs as a test"
              icon={Save}
              disabled={busy || !blocks.length}
              onClick={saveTest}
            />
          )}
        </div>
      </div>
      <div className="lg-recent">
        <button
          className="aip-row"
          aria-expanded={shown}
          onClick={() => toggle((v) => !v)}
        >
          <History size={16} />
          <span>
            <strong>Recent runs</strong>
            <small>
              {runs.runs.filter((r) => r.status === "completed").length}{" "}
              completed runs
            </small>
          </span>
          <span className="lg-flex" />
          <ChevronDown size={14} />
        </button>
        {shown && (
          <div>
            <HistoryRows
              rows={runs.runs.slice(0, 6)}
              runs={runs}
              select={select}
            />
            <button
              type="button"
              className="aip-link"
              onClick={() => select("history")}
            >
              View all runs
            </button>
          </div>
        )}
      </div>
    </>
  );
}

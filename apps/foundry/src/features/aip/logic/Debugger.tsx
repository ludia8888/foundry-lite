import { diagnostic } from "./diagnostics";
import { useState } from "react";
import { Link } from "react-router";
import {
  Check,
  ChevronDown,
  ChevronsRight,
  CircleX,
  Clock3,
} from "lucide-react";
import type { AipLogicRun, AipLogicStep } from "@foundry-lite/sdk";
import { CodeView, IconButton } from "../studio/common";
import type { SideProps } from "./LogicPage";
import { textOf, titles } from "./values";
import { icons } from "./Palette";
import { duration, RunStatus } from "./RunPanel";

function StepDetail({
  step: s,
  result,
  inspect,
  initial,
}: {
  step: AipLogicStep;
  result: AipLogicRun;
  inspect: (path: string) => void;
  initial: boolean;
}) {
  const [more, toggle] = useState(initial);
  const Icon = icons[s.kind];
  const model = result.modelTraces?.find((t) => t.runId === s.modelRunId);
  return (
    <section className="lg-trace">
      <header>
        <Icon size={15} className="lg-kind" data-kind={s.kind} />
        <button
          type="button"
          aria-expanded={more}
          onClick={() => toggle((v) => !v)}
        >
          <strong>{s.path}</strong>
          <small>{titles[s.kind]}</small>
        </button>
        <button
          type="button"
          className="aip-link"
          onClick={() => inspect(s.path)}
        >
          Show block
        </button>
        {s.status === "failed" ? (
          <CircleX size={14} className="lg-error" />
        ) : (
          <Check size={14} className="lg-ok" />
        )}
        <IconButton
          label={"Toggle " + s.path}
          icon={ChevronDown}
          onClick={() => toggle((v) => !v)}
        />
      </header>
      {more && (
        <div className="lg-stack">
          {s.code && <div className="lg-warning">{diagnostic(s.code)}</div>}
          {s.selected && (
            <div className="aip-row">
              {s.operation}
              <span className="lg-tag">
                {s.selected === "then" ? "Then" : "Else"}
              </span>
            </div>
          )}
          {s.iterations != null && <span>{s.iterations} iterations</span>}
          {s.systemPrompt && (
            <>
              <strong>Prompt</strong>
              <small>System prompt</small>
              <div className="lg-readonly">{s.systemPrompt}</div>
            </>
          )}
          {s.tools?.length ? (
            <>
              <small>Configured tools</small>
              <div className="aip-row wrap">
                {s.tools.map((t) => (
                  <span className="lg-tag" key={t.name}>
                    {t.name} · {t.objectType}
                  </span>
                ))}
              </div>
            </>
          ) : null}
          {!!s.arguments?.length && (
            <>
              <small>{s.kind === "llm" ? "Task prompt" : "Inputs"}</small>
              <div className="lg-readonly">
                {textOf(
                  s.arguments.length === 1 ? s.arguments[0] : s.arguments,
                )}
              </div>
            </>
          )}
          {s.parameters && Object.keys(s.parameters).length > 0 && (
            <>
              <small>Parameters</small>
              <CodeView value={s.parameters} />
            </>
          )}
          {s.tool && (
            <>
              <strong>LLM tool use</strong>
              <CodeView value={s.tool} />
            </>
          )}
          {s.callee && (
            <>
              <strong>Function version</strong>
              <CodeView value={s.callee} />
            </>
          )}
          {s.function && <CodeView value={s.function} />}
          {s.output !== undefined && (
            <>
              <strong>{s.kind === "llm" ? "LLM output" : "Output"}</strong>
              <div className="lg-readonly">{textOf(s.output) || "–"}</div>
            </>
          )}
          {s.truncated && (
            <small>이 단계의 값은 크기 제한을 초과했습니다.</small>
          )}
          {model && (
            <details>
              <summary>
                <ChevronDown size={12} />
                {s.modelAlias} · {model.modelRevision}
              </summary>
              {model.models?.map((m) => (
                <div className="lg-metric" key={m.attempt}>
                  <span>
                    {m.provider} · {m.status}
                  </span>
                  <small>
                    {duration(m.latencyMs)} · {m.inputTokens} in /{" "}
                    {m.outputTokens} out
                  </small>
                </div>
              ))}
              {model.events?.map((evt) => (
                <div key={evt.sequence} className="lg-metric">
                  <span>{evt.type}</span>
                  <time>{new Date(evt.at).toLocaleTimeString()}</time>
                </div>
              ))}
            </details>
          )}
          <small className="aip-row">
            <Clock3 size={12} />
            In {duration(s.elapsedMs)}
          </small>
        </div>
      )}
    </section>
  );
}
export function Debugger({
  result: r,
  close,
  inspect,
}: Pick<SideProps, "editor"> & {
  result: AipLogicRun;
  close: () => void;
  inspect: (path: string) => void;
}) {
  const first =
    r.trace
      ?.slice()
      .reverse()
      .find((s) => s.status === "failed") ??
    r.trace?.find((s) => s.kind === "llm") ??
    r.trace?.[0];
  return (
    <aside className="lg-debug" aria-label="Debugger" key={r.id}>
      <div className="lg-panel-header">
        <div className="aip-row">
          <strong>Debugger</strong>
          <span className="lg-flex" />
          <IconButton
            label="Close debugger"
            icon={ChevronsRight}
            onClick={close}
          />
        </div>
        <p>실제로 실행한 단계와 입력, 결과를 확인하세요.</p>
      </div>
      <div className="lg-scroll lg-stack">
        {r.trace?.map((step, i) => (
          <StepDetail
            key={step.path + i}
            step={step}
            result={r}
            inspect={inspect}
            initial={step === first}
          />
        ))}
        {!!r.sources?.length && (
          <div className="lg-sources">
            <strong>Sources · {r.sources.length}</strong>
            {r.sources.map((s) => (
              <details key={s.contextId}>
                <summary>
                  <ChevronDown size={13} />
                  {s.object?.objectId ?? s.ref}
                  <span className="lg-tag">v{s.version}</span>
                </summary>
                {s.object ? (
                  <>
                    <CodeView value={s.object.properties} />
                    <Link
                      className="aip-link"
                      target="_blank"
                      to={
                        "/objects?objectType=" +
                        encodeURIComponent(s.object.objectType) +
                        "&objectId=" +
                        encodeURIComponent(s.object.objectId)
                      }
                    >
                      Open object
                    </Link>
                  </>
                ) : (
                  <p>{s.excerpt}</p>
                )}
                <small>{s.contextId}</small>
              </details>
            ))}
          </div>
        )}
        <div className="lg-trace-total lg-stack">
          <strong>Result</strong>
          <RunStatus row={r} />
          {r.output != null && (
            <div className="lg-readonly">{textOf(r.output)}</div>
          )}
          <small>
            {r.blockCount} blocks · {duration(r.elapsedMs)}
          </small>
        </div>
      </div>
    </aside>
  );
}

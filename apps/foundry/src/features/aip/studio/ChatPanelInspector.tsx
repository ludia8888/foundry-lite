import { useState } from "react";
import type {
  AipInputs,
  AipModelChoice,
  AipSessionView,
  AipStudioFile,
} from "@foundry-lite/sdk";
import {
  ArrowDown,
  Bot,
  Box,
  Cpu,
  FileText,
  Lightbulb,
  RotateCcw,
  Wrench,
  X,
} from "lucide-react";
import { CodeView, IconButton, timeLabel } from "./common";
import { Source } from "./Messages";
import { SelectionInputs, slots, type SelectionState } from "./SelectionInputs";

type Props = {
  step?: number;
  tab: "info" | "state";
  file: AipStudioFile;
  view?: AipSessionView;
  model?: AipModelChoice;
  onClose: () => void;
  values: AipInputs;
  bound: AipInputs;
  selections: SelectionState;
  isLocked: boolean;
  set: (name: string, value: AipInputs[string] | undefined) => void;
  reset: () => void;
};

export function ChatPanelInspector(props: Props) {
  const { file, view, values, tab, model, reset, isLocked, onClose } = props;
  const [section, select] = useState(props.step ? "Steps" : "Overview");
  const d = file.canReviewSource ? file.definition : undefined;
  return (
    <aside className="bot-info">
      <header className="aip-row">
        <Bot size={22} />
        <strong>{tab === "state" ? "Application state" : file.name}</strong>
        <span className="aip-end" />
        {tab === "state" && !isLocked && (
          <IconButton
            icon={RotateCcw}
            label="Reset input values"
            onClick={reset}
          />
        )}
        <IconButton icon={X} label="Close details" onClick={onClose} />
      </header>
      {tab === "state" ? (
        <>
          <div className="bot-group">
            <p>
              {isLocked
                ? "대화 시작 시점의 값입니다. 새 대화에서 바꿀 수 있습니다."
                : "이 대화에서만 쓸 값을 입력하세요."}
            </p>
            {!file.definition.inputs?.length && !slots(file).length && (
              <p>정의한 입력값이 없습니다.</p>
            )}
            {file.definition.inputs?.map((p) => {
              const locked = isLocked || props.bound[p.name] !== undefined;
              return (
                <label key={p.name}>
                  <span>
                    {p.name}{" "}
                    <small>
                      {p.type}
                      {p.required === false ? " · Optional" : ""}
                    </small>
                  </span>
                  {p.type === "boolean" ? (
                    <select
                      disabled={locked}
                      value={String(values[p.name] ?? "")}
                      onChange={(e) =>
                        props.set(
                          p.name,
                          e.target.value
                            ? e.target.value === "true"
                            : undefined,
                        )
                      }
                    >
                      {p.required === false && (
                        <option value="">선택 안 함</option>
                      )}
                      <option value="true">true</option>
                      <option value="false">false</option>
                    </select>
                  ) : (
                    <input
                      aria-label={p.name}
                      disabled={locked}
                      required={p.required !== false}
                      value={String(values[p.name] ?? "")}
                      type={p.type === "string" ? "text" : "number"}
                      maxLength={8000}
                      step={p.type === "integer" ? 1 : "any"}
                      onChange={(e) =>
                        props.set(
                          p.name,
                          e.target.value === ""
                            ? undefined
                            : p.type === "string"
                              ? e.target.value
                              : e.target.valueAsNumber,
                        )
                      }
                    />
                  )}
                  {p.description && <small>{p.description}</small>}
                </label>
              );
            })}
            <SelectionInputs
              file={file}
              view={view}
              state={props.selections}
              locked={isLocked}
            />
            {!isLocked && (
              <button className="aip-btn primary" onClick={onClose}>
                Done
              </button>
            )}
          </div>
          {view && d && (
            <div className="bot-group">
              <strong>Computed variables</strong>
              <CodeView value={view.events[0]?.data.variables} />
            </div>
          )}
        </>
      ) : (
        d && (
          <>
            <nav className="aip-tabs">
              {["Overview", "Tools", "Steps"].map((s) => (
                <button
                  key={s}
                  onClick={() => select(s)}
                  aria-pressed={s === section}
                >
                  {s === "Steps" && <Lightbulb size={13} />}
                  {s}
                </button>
              ))}
            </nav>
            {section === "Overview" && (
              <>
                <div className="bot-group">
                  <strong>Model</strong>
                  <div className="aip-row">
                    <Cpu size={15} />
                    {model?.model ?? d.modelAlias}
                  </div>
                </div>
                <div className="bot-group">
                  <strong>Prompting strategy</strong>
                  <p>
                    {d.tools?.length
                      ? "Native tool calling"
                      : "Single completion"}
                  </p>
                </div>
                <div className="bot-group">
                  <strong>Current application state</strong>
                  {!Object.keys(values).length ? (
                    <p>입력값이 없습니다.</p>
                  ) : (
                    <CodeView value={values} />
                  )}
                </div>
                <div className="bot-group">
                  <strong>Retrieval context</strong>
                  {d.variables?.map((v) => (
                    <div className="aip-row" key={v.name}>
                      <Box size={13} />
                      {v.name} · {v.objectType ?? v.kind}
                    </div>
                  ))}
                  {d.searchDocuments && (
                    <div className="aip-row">
                      <FileText size={13} />
                      Document search
                    </div>
                  )}
                  {!d.variables?.length && !d.searchDocuments && (
                    <p>연결된 자료가 없습니다.</p>
                  )}
                </div>
              </>
            )}
            {section === "Tools" && (
              <div className="bot-group">
                {!d.tools?.length && <p>사용할 수 있는 도구가 없습니다.</p>}
                {d.tools?.map((t) => (
                  <div key={t.name}>
                    <strong className="aip-row">
                      <Wrench size={14} />
                      {t.name}
                    </strong>
                    <small>
                      {t.kind} · {t.objectType} {t.actionType}
                    </small>
                    <p>{t.description}</p>
                  </div>
                ))}
              </div>
            )}
            {section === "Steps" && <ChatSteps view={view} step={props.step} />}
          </>
        )
      )}
    </aside>
  );
}

function ChatSteps({ view, step }: { view?: AipSessionView; step?: number }) {
  const replies =
    view?.events.filter(
      (e) => e.type === "assistantMessage" || e.type === "runFailed",
    ) ?? [];
  const [seq, set] = useState<number | undefined>(step);
  const at = replies.find((e) => e.sequence === seq) ?? replies.at(-1);
  if (!at || !view)
    return (
      <div className="bot-group">
        <p>
          대화 후 실제로 조회한 자료, 도구 사용과 처리 시간을 확인할 수
          있습니다.
        </p>
      </div>
    );
  const before = view.events
    .slice(0, at.sequence - 1)
    .reverse()
    .find((e) => e.type === "userMessage");
  return (
    <div className="bot-steps">
      {replies.length > 1 && (
        <select
          value={at.sequence}
          aria-label="Response"
          onChange={(e) => set(Number(e.target.value))}
        >
          {replies.map((r) => (
            <option key={r.sequence} value={r.sequence}>
              #{r.sequence} · {timeLabel(r.createdAt)}
            </option>
          ))}
        </select>
      )}
      <section>
        <strong>User query</strong>
        <p>{before?.data.message}</p>
        {!!Object.keys(view.events[0]?.data.inputs ?? {}).length && (
          <details>
            <summary>Application state</summary>
            <CodeView value={view.events[0]?.data.inputs} />
          </details>
        )}
      </section>
      {!!at.data.sources?.length && (
        <>
          <ArrowDown size={16} />
          <section>
            <strong>Retrieved context · {at.data.sources.length}</strong>
            {at.data.sources.map((source, i) => (
              <Source
                item={source}
                key={i}
                cited={at.data.references?.includes(source.contextId)}
              />
            ))}
          </section>
        </>
      )}
      {at.data.tool && (
        <>
          <ArrowDown size={16} />
          <section>
            <strong>{at.data.tool.name}</strong>
            <CodeView value={at.data.tool} />
          </section>
        </>
      )}
      {at.data.trace?.models?.map((m) => (
        <div key={m.attempt}>
          <ArrowDown size={16} />
          <section>
            <strong>Model call · {m.attempt}</strong>
            <p>
              {m.status} · {m.latencyMs} ms
            </p>
            <small>
              Input {m.inputTokens} · Output {m.outputTokens} tokens
            </small>
          </section>
        </div>
      ))}
      <ArrowDown size={16} />
      <section>
        <strong>Chatbot output</strong>
        <p>{at.data.message ?? at.data.reason}</p>
      </section>
    </div>
  );
}

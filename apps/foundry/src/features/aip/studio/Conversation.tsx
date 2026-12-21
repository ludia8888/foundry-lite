import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronsRight,
  CircleStop,
  History,
  LockKeyhole,
  Play,
  RefreshCcw,
  RotateCcw,
  SendHorizontal,
  Sparkles,
} from "lucide-react";
import type { AipInputs, AipSessionView } from "@foundry-lite/sdk";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import { Link } from "react-router";
import { managerHome } from "@/lib/aip-paths";
import { Busy, CodeView, IconButton, Issue, timeLabel } from "./common";
import { Messages, Source } from "./Messages";
import {
  hasFirstMessage,
  useConversation,
  type ConversationProps,
  type Chat,
} from "./use-conversation";

function valuesFor(props: ConversationProps) {
  const values: AipInputs = {};
  for (const p of props.file.definition.inputs ?? [])
    if (p.type === "boolean" && p.required !== false) values[p.name] = false;
  return values;
}

function StartForm({ props, chat }: { props: ConversationProps; chat: Chat }) {
  const { file, origin, onSave, dirty, unavailable } = props;
  const [values, update] = useState<AipInputs>(() => valuesFor(props));
  const inputs = file.definition.inputs ?? [];
  function set(name: string, value: AipInputs[string] | undefined) {
    const next = { ...values };
    if (value === undefined) delete next[name];
    else next[name] = value;
    update(next);
  }
  return (
    <form
      className="aip-start aip-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!dirty && !unavailable) void chat.start(values);
      }}
    >
      {origin === "preview" ? (
        <p>
          미리보기에서는 원본을 수정하지 않습니다. 변경한 설정을 시험하려면 저장
          후 새 대화를 시작하세요.
        </p>
      ) : (
        <p className="aip-row">
          <LockKeyhole size={13} />
          Private · v{file.version}
        </p>
      )}
      {file.definition.welcomeMessage && (
        <div className="aip-welcome">{file.definition.welcomeMessage}</div>
      )}
      {inputs.length > 0 && <strong>Inputs ({inputs.length})</strong>}
      {inputs.map((p) => (
        <div key={p.name} className="aip-form-field">
          <div className="aip-row">
            <label htmlFor={"start-" + p.name}>
              {p.name} {p.required === false && <small>Optional</small>}
            </label>
            <button
              type="button"
              className="aip-link aip-end"
              onClick={() =>
                set(
                  p.name,
                  p.type === "boolean" && p.required !== false
                    ? false
                    : undefined,
                )
              }
            >
              Clear
            </button>
          </div>
          {p.type === "boolean" ? (
            <button
              type="button"
              id={"start-" + p.name}
              className="aip-switch"
              role="switch"
              aria-checked={values[p.name] === true}
              onClick={() => set(p.name, !values[p.name])}
            >
              <i />
              {p.name}
            </button>
          ) : (
            <input
              id={"start-" + p.name}
              required={p.required !== false}
              maxLength={8000}
              autoComplete="off"
              type={p.type === "string" ? "text" : "number"}
              step={p.type === "integer" ? 1 : "any"}
              value={String(values[p.name] ?? "")}
              placeholder={p.type}
              onChange={(e) =>
                set(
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
        </div>
      ))}
      {dirty ? (
        <button
          type="button"
          className="aip-btn primary"
          disabled={chat.busy}
          onClick={() => void onSave?.()}
        >
          Save changes
        </button>
      ) : (
        <button
          type="submit"
          className="aip-btn primary"
          disabled={chat.busy || unavailable}
        >
          <Play size={14} />
          Start session
        </button>
      )}
      {unavailable && !dirty && <p>편집기의 Problems를 확인하세요.</p>}
    </form>
  );
}

function Composer({
  chat,
  view,
  props,
}: {
  chat: Chat;
  view: AipSessionView;
  props: ConversationProps;
}) {
  const [text, set] = useState("");
  const { status, revision } = view.session;
  const initial = hasFirstMessage(props.file) && revision === 1;
  const canSend = status === "open" && !chat.busy && !initial;
  function send() {
    if (!text.trim() || !canSend) return;
    const message = text.trim();
    set("");
    void chat.change({ operation: "message", message }).then((ok) => {
      if (ok === false) set(message);
    });
  }
  return (
    <div className="aip-composer">
      {chat.busy && (
        <Busy>
          {chat.running ? "모델이 답변을 작성하고 있습니다" : "처리 중"} ·{" "}
          {chat.waiting}s
        </Busy>
      )}
      {status === "completed" && (
        <p>지정한 출력 형식으로 답변이 완료되었습니다.</p>
      )}
      {initial && !chat.busy && (
        <button
          className="aip-btn"
          onClick={() => void chat.change({ operation: "initial" })}
        >
          <Play size={14} />
          Run initial message
        </button>
      )}
      {status === "failed" && (
        <button
          className="aip-btn"
          disabled={chat.busy}
          onClick={() => void chat.change({ operation: "retry" })}
        >
          <RefreshCcw size={13} />
          Retry
        </button>
      )}
      {canSend &&
        revision <= 3 &&
        props.file.definition.suggestions?.map((s, i) => (
          <button
            type="button"
            className="aip-suggestion"
            key={i}
            onClick={() =>
              void chat.change({ operation: "message", message: s })
            }
          >
            {s}
          </button>
        ))}
      {!initial && !["completed", "cancelled"].includes(status) && (
        <div className="aip-compose-row">
          <textarea
            aria-label="Message"
            placeholder={props.file.definition.placeholder || "메시지 보내기…"}
            disabled={!canSend}
            maxLength={8000}
            rows={2}
            value={text}
            onChange={(e) => set(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.nativeEvent.isComposing &&
                !e.shiftKey
              ) {
                e.preventDefault();
                send();
              }
            }}
          />
          <button
            type="button"
            className="aip-btn primary"
            aria-label="Send message"
            onClick={send}
            disabled={!text.trim() || !canSend}
          >
            <SendHorizontal size={15} />
          </button>
        </div>
      )}
      <div className="aip-row wrap">
        <span className="aip-dim">{view.model.alias}</span>
        {["open", "failed", "running"].includes(status) && (
          <button
            className="aip-quiet aip-end"
            disabled={chat.pending === "cancel" || (chat.busy && !chat.running)}
            onClick={() => void chat.change({ operation: "cancel" })}
          >
            <CircleStop size={14} />
            Cancel session
          </button>
        )}
      </div>
    </div>
  );
}

export function Debug({ view }: { view: AipSessionView }) {
  const start = view.events[0]?.data;
  return (
    <div className="aip-debug">
      <h4>Pre-run</h4>
      <details>
        <summary>
          Inputs <ChevronDown size={14} />
        </summary>
        <CodeView value={start?.inputs} />
      </details>
      {Object.entries(start?.variables ?? {}).map(([k, value]) => (
        <details key={k}>
          <summary>
            Computed · {k}
            <ChevronDown size={14} />
          </summary>
          {Array.isArray(value) ? (
            <div className="aip-evidence">
              {value.length} objects{" "}
              {start?.sources
                ?.filter((s) => value.includes(s.contextId))
                .map((s) => (
                  <Source key={s.contextId} item={s} />
                ))}
            </div>
          ) : (
            <CodeView value={value} />
          )}
        </details>
      ))}
      <h4>Agent start</h4>
      {view.events.slice(1).map((e) => (
        <details key={e.sequence}>
          <summary>
            {e.sequence} · {e.type} <ChevronDown size={14} />
          </summary>
          <p>{timeLabel(e.createdAt)}</p>
          {e.data.message && <p>{e.data.message}</p>}
          {e.data.tool && <CodeView value={e.data.tool} />}
          <CodeView
            value={{
              ...e.summary,
              runId: e.runId,
              reason: e.data.reason,
              trace: e.data.trace,
            }}
          />
        </details>
      ))}
    </div>
  );
}

export function Conversation(props: ConversationProps) {
  const chat = useConversation(props);
  const { view } = chat;
  const { file, origin, dirty } = props;
  const [debug, setDebug] = useState(false);
  const client = useFoundryLiteClient();
  const bottom = useRef<HTMLDivElement>(null);
  const [isTest, setTest] = useState(false);
  useEffect(() => {
    let valid = true;
    client.aip.models
      .list()
      .then((r) => {
        if (valid)
          setTest(!!r.models.find((m) => m.alias === file.model.alias)?.isTest);
      })
      .catch(() => {});
    return () => {
      valid = false;
    };
  }, [client, file.model.alias]);
  useEffect(() => {
    if (bottom.current) bottom.current.scrollTop = bottom.current.scrollHeight;
  }, [view?.session.revision, debug]);
  return (
    <section
      className="aip-conversation"
      aria-label={origin === "preview" ? "Agent preview" : "Agent conversation"}
    >
      <div className="aip-panel-head">
        {origin !== "preview" && <Sparkles size={16} />}
        <span>{origin === "preview" ? "Preview" : file.name}</span>
        <div className="aip-row aip-end">
          {view && origin !== "preview" && (
            <Link
              className="aip-icon"
              to={
                managerHome +
                "/" +
                file.resource.sourceRef +
                "/sessions/" +
                view.session.id
              }
              title="Inspect session"
              aria-label="Inspect session"
            >
              <History size={15} />
            </Link>
          )}
          <IconButton
            icon={RotateCcw}
            label="New session"
            disabled={chat.busy}
            onClick={() => {
              setDebug(false);
              chat.reset();
            }}
          />
          {props.onHide && (
            <IconButton
              icon={ChevronsRight}
              label="Hide preview"
              onClick={props.onHide}
            />
          )}
        </div>
      </div>
      {isTest && (
        <div className="aip-warn">
          TEST · 실제 추론 없이 입력을 되돌려 주는 시험용 모델입니다.
        </div>
      )}
      {view && (
        <div className="aip-row aip-chat-tabs">
          <div className="aip-toggle">
            <button aria-pressed={!debug} onClick={() => setDebug(false)}>
              {origin === "preview" ? "Preview" : "Chat"}
            </button>
            <button aria-pressed={debug} onClick={() => setDebug(true)}>
              Debug
            </button>
          </div>
          <span className="aip-dim aip-end">
            {view.session.status} ·{" "}
            {view.session.version
              ? "v" + view.session.version
              : "r" + view.session.sourceRevision}
          </span>
        </div>
      )}
      {dirty && view && (
        <div className="aip-warn">저장 전 설정으로 시작한 대화입니다.</div>
      )}
      <Issue error={chat.error} onClose={() => chat.report(null)} />
      {view ? (
        <>
          {debug ? (
            <Debug view={view} />
          ) : (
            <div className="aip-messages" ref={bottom} role="log">
              {file.definition.welcomeMessage && (
                <p>{file.definition.welcomeMessage}</p>
              )}
              {view.events.length === 1 && !chat.busy && (
                <p className="aip-dim">
                  대화를 시작하려면 메시지를 입력하세요.
                </p>
              )}
              <Messages view={view} chat={chat} />
            </div>
          )}
          <Composer props={props} view={view} chat={chat} />
        </>
      ) : (
        <>
          <StartForm props={props} chat={chat} />
          {chat.busy && <Busy>입력값 확인 중</Busy>}
        </>
      )}
    </section>
  );
}

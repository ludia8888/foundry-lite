import { type ReactNode, useEffect, useRef, useState } from "react";
import type {
  AipInputs,
  AipSelections,
  AipModelChoice,
  AipParameter,
} from "@foundry-lite/sdk";
import {
  Bot,
  CircleStop,
  Info,
  Play,
  Quote,
  RefreshCcw,
  RotateCcw,
  SendHorizontal,
  Variable,
  UserRound,
} from "lucide-react";
import { Busy, IconButton, Issue } from "./common";
import { Messages } from "./Messages";
import { slots, groups, type SelectionState } from "./SelectionInputs";
import {
  hasFirstMessage,
  useConversation,
  type ConversationProps,
} from "./use-conversation";
import { ChatPanelInspector } from "./ChatPanelInspector";

export type PanelProps = ConversationProps & {
  isViewer?: boolean;
  model?: AipModelChoice;
  hint?: string;
  controls?: (busy: boolean) => ReactNode;
  welcomeText?: string;
  welcome?: ReactNode;
  onPending?: (busy: boolean) => void;
  boundInputs?: AipInputs;
  boundSelections?: AipSelections;
  onTextChange?: (value: string) => void;
  externalMessage?: { value: string; sequence: number };
  onSession?: (id: string) => void;
};

function baseValues(params: AipParameter[], bound: AipInputs | undefined) {
  const value: AipInputs = { ...bound };
  for (const p of params)
    if (
      p.type === "boolean" &&
      p.required !== false &&
      value[p.name] === undefined
    )
      value[p.name] = false;
  return value;
}

export function ChatPanel(props: PanelProps) {
  const { file, isViewer, model, hint, unavailable, boundInputs } = props;
  const chat = useConversation(props);
  const { view, busy } = chat;
  const { onPending } = props;
  useEffect(() => {
    onPending?.(busy);
  }, [onPending, busy]);
  const d = file.definition;
  const fields = d.inputs ?? [];
  const [values, update] = useState<AipInputs>(() =>
    baseValues(fields, boundInputs),
  );
  const slotsForFile = slots(file);
  const hasVariables = !!(fields.length || slotsForFile.length);
  const needsValues =
    fields.some((p) => boundInputs?.[p.name] === undefined) ||
    slotsForFile.some((s) => !props.boundSelections?.[s.name]);
  const [ids, setIds] = useState<Record<string, string>>({});
  const selections: SelectionState = {
    bound: props.boundSelections,
    text: ids,
    set: (name, value) => setIds((old) => ({ ...old, [name]: value })),
  };
  const [message, setMessage] = useState("");
  function write(text: string) {
    setMessage(text);
    props.onTextChange?.(text);
  }
  const [draft, lock] = useState("");
  const [tab, select] = useState<"info" | "state" | null>(
    needsValues ? "state" : null,
  );
  const [step, inspect] = useState<number>();
  const bottom = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const snapshot = JSON.stringify([
    file.revision,
    file.version,
    d,
    boundInputs,
    props.boundSelections,
  ]);
  const changed = !!view && !!draft && snapshot !== draft;
  const status = view?.session.status ?? "open";
  const initial =
    hasFirstMessage(file) && (!view || view.session.revision === 1);
  const canSend = !busy && !unavailable && !changed && status === "open";
  const parameters = baseValues(fields, boundInputs);
  for (const field of fields)
    if (
      values[field.name] !== undefined &&
      boundInputs?.[field.name] === undefined
    )
      parameters[field.name] = values[field.name];
  const missing = fields.find(
    (p) =>
      p.required !== false &&
      (parameters[p.name] === undefined ||
        String(parameters[p.name]).trim() === ""),
  );
  const guide = d.suggestions?.filter((v) => v.trim()) ?? [];
  const visible =
    !!chat.sending ||
    (!!view && view.events.some((e) => e.type === "userMessage"));
  useEffect(() => {
    if (bottom.current) bottom.current.scrollIntoView({ block: "end" });
  }, [view?.session.revision, chat.sending]);
  const notify = useRef(props.onSession);
  notify.current = props.onSession;
  useEffect(() => {
    if (view) notify.current?.(view.session.id);
  }, [view?.session.id]);
  function reset() {
    chat.reset();
    inspect(undefined);
    write("");
    lock("");
    if (needsValues) select("state");
  }
  function field(name: string, value: AipInputs[string] | undefined) {
    const next = { ...values };
    if (value === undefined) delete next[name];
    else next[name] = value;
    update(next);
  }
  async function send(text = message) {
    if (!canSend || (!initial && !text.trim())) return;
    if (missing && !view) {
      select("state");
      chat.report(missing.name + " 값을 먼저 입력하세요.");
      return;
    }
    const sent = text.trim();
    lock(snapshot);
    write("");
    const ok = view
      ? await chat.change(
          initial
            ? { operation: "initial" }
            : { operation: "message", message: sent },
        )
      : await chat.start(
          parameters,
          initial ? undefined : sent,
          groups(slotsForFile, selections),
        );
    if (ok === false && !initial) write(sent);
    if (ok) box.current?.focus();
  }
  const lastExternal = useRef(props.externalMessage);
  useEffect(() => {
    const next = props.externalMessage;
    // Only fresh changes from a separate control can initiate a send. Restoring a page
    // or mirroring the text typed into this chat is not a Workshop event.
    if (!next || lastExternal.current === next) return;
    lastExternal.current = next;
    const text = next.value.trim();
    if (!text || !canSend || initial || missing || text.length > 8000) {
      setMessage(text.slice(0, 8000));
      return;
    }
    void send(text);
  }, [props.externalMessage, canSend, initial, missing, send]);
  const viewer = isViewer || !file.canReviewSource;
  const showPanel = tab === "state" || (!viewer && tab === "info");
  const state = view?.events[0]?.data.inputs ?? parameters;
  function clearInputs() {
    update(baseValues(fields, boundInputs));
    setIds({});
  }
  return (
    <div
      className={"bot-panel" + (showPanel ? " with-info" : "")}
      aria-label={props.origin === "preview" ? "Agent preview" : "Chatbot"}
    >
      <div className="bot-surface">
        <div className="aip-row bot-top">
          {props.controls?.(busy)}
          <IconButton
            icon={RotateCcw}
            label="New conversation"
            disabled={busy}
            onClick={reset}
          />
          {visible && <strong>{file.name}</strong>}
          {props.previewDefinition && (
            <span className="aip-tag">Unsaved preview</span>
          )}
          <span className="aip-end" />
          {model?.isTest && (
            <span className="bot-test">TEST · 입력을 그대로 표시</span>
          )}
          {!viewer && (
            <IconButton
              icon={Info}
              label="Chatbot information"
              aria-pressed={tab === "info"}
              onClick={() => {
                inspect(undefined);
                select(tab === "info" ? null : "info");
              }}
            />
          )}
          {(!viewer || hasVariables) && (
            <IconButton
              icon={Variable}
              label="Application variables"
              aria-pressed={tab === "state"}
              onClick={() => select(tab === "state" ? null : "state")}
            />
          )}
        </div>
        {changed && (
          <div className="aip-warn">
            대화 시작 후 설정이 바뀌었습니다.{" "}
            <button className="aip-link" disabled={busy} onClick={reset}>
              새 설정으로 시작
            </button>
          </div>
        )}
        <Issue error={chat.error} onClose={() => chat.report(null)} />
        <div className={"bot-scroll" + (!visible ? " not-started" : "")}>
          {!visible && props.welcome}
          {!visible && !props.welcome && (
            <div className="bot-hello">
              <Bot size={35} strokeWidth={1.5} />
              <h2>{file.name}</h2>
              <p>{props.welcomeText || d.welcomeMessage || file.description}</p>
            </div>
          )}
          {visible && (
            <div className="aip-messages">
              {view && (
                <Messages
                  view={view}
                  chat={chat}
                  onSteps={
                    viewer
                      ? undefined
                      : (seq) => {
                          inspect(seq);
                          select("info");
                        }
                  }
                />
              )}
              {chat.sending && (
                <article className="aip-msg user" data-sending="true">
                  <div>
                    <UserRound size={14} />
                    <strong>You</strong>
                    <time>보내는 중…</time>
                  </div>
                  <p>{chat.sending}</p>
                </article>
              )}
              <div ref={bottom} />
            </div>
          )}
          {!visible && !initial && guide.length > 0 && (
            <div className="bot-starters">
              <p>Ask me about…</p>
              {guide.map((prompt, index) => (
                <button
                  key={index}
                  className="bot-wide"
                  disabled={!canSend}
                  onClick={() => void send(prompt)}
                >
                  <Quote size={14} />
                  {prompt}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="bot-answer">
          {hint && <p>{hint}</p>}
          {missing && !visible && (
            <button className="aip-link" onClick={() => select("state")}>
              {missing.name} 입력하기
            </button>
          )}
          {busy && (
            <div className="aip-row">
              <Busy>응답을 기다리고 있습니다 · {chat.waiting}s</Busy>
              {chat.running && (
                <button
                  className="aip-btn aip-end"
                  disabled={chat.pending === "cancel"}
                  onClick={() => void chat.change({ operation: "cancel" })}
                >
                  <CircleStop size={13} />
                  Cancel
                </button>
              )}
            </div>
          )}
          {status === "failed" && (
            <button
              className="aip-btn"
              disabled={busy || changed}
              onClick={() => void chat.change({ operation: "retry" })}
            >
              <RefreshCcw size={14} />
              Retry
            </button>
          )}
          {["cancelled", "completed"].includes(status) && (
            <button className="aip-btn" onClick={reset}>
              Start a new conversation
            </button>
          )}
          {status === "open" &&
            (initial ? (
              <button
                className="aip-btn primary"
                disabled={!canSend}
                onClick={() => void send()}
              >
                <Play size={14} />
                Run initial message
              </button>
            ) : (
              <div className="aip-compose-row">
                <textarea
                  ref={box}
                  rows={2}
                  maxLength={8000}
                  aria-label="Message"
                  placeholder={d.placeholder || "Ask a question…"}
                  value={message}
                  disabled={!canSend}
                  onChange={(e) => write(e.target.value)}
                  onKeyDown={(e) => {
                    if (
                      e.key === "Enter" &&
                      !e.shiftKey &&
                      !e.nativeEvent.isComposing
                    ) {
                      e.preventDefault();
                      void send();
                    }
                  }}
                />
                <IconButton
                  icon={SendHorizontal}
                  label="Send message"
                  disabled={!canSend || !message.trim()}
                  onClick={() => void send()}
                />
              </div>
            ))}
        </div>
      </div>
      {showPanel && (
        <ChatPanelInspector
          key={tab + ":" + step}
          step={step}
          tab={tab!}
          file={file}
          view={view}
          model={model}
          onClose={() => select(null)}
          values={state}
          set={field}
          isLocked={!!view || busy}
          bound={boundInputs ?? {}}
          selections={selections}
          reset={clearInputs}
        />
      )}
    </div>
  );
}

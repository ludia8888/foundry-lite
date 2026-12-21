import { useRef, useState, type KeyboardEvent } from "react";
import {
  Blocks,
  Bold,
  Check,
  ChevronRight,
  CircleHelp,
  CodeXml,
  Eye,
  Italic,
  Link2,
  List,
  Minus,
  Pencil,
} from "lucide-react";
import Markdown from "react-markdown";
import type { Editor } from "./use-draft";
import { IconButton, Modal } from "./common";
import { FieldIcon } from "./AgentFields";

export function SafeMarkdown({ value }: { value: string }) {
  return (
    <div className="aip-markdown">
      <Markdown
        skipHtml
        components={{
          img: ({ alt }) => <span>{alt}</span>,
          a: ({ href, children }) =>
            href && /^https?:\/\//.test(href) ? (
              <a target="_blank" rel="noopener noreferrer nofollow" href={href}>
                {children}
              </a>
            ) : (
              <span>{children}</span>
            ),
        }}
      >
        {value}
      </Markdown>
    </div>
  );
}

type Slot = "systemPrompt" | "initialMessage";
type Menu = {
  start: number;
  end: number;
  top: number;
  section: "inputs" | "variables";
  index: number;
};
const names = {
  systemPrompt: "System prompt",
  initialMessage: "Initial user message",
};
function caretPosition(el: HTMLTextAreaElement) {
  const mirror = document.createElement("div");
  const css = getComputedStyle(el);
  Object.assign(mirror.style, {
    position: "fixed",
    visibility: "hidden",
    left: "0",
    top: "0",
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
    font: css.font,
    lineHeight: css.lineHeight,
    padding: css.padding,
    width: el.clientWidth + "px",
  });
  mirror.textContent = el.value.slice(0, el.selectionStart);
  const end = mirror.appendChild(document.createElement("span"));
  end.textContent = "/";
  document.body.appendChild(mirror);
  const offset = end.offsetTop - el.scrollTop;
  mirror.remove();
  return Math.max(4, Math.min(el.clientHeight - 196, offset + 25));
}

export function PromptEditor({
  editor,
  compact = false,
}: {
  editor: Editor;
  compact?: boolean;
}) {
  const { d, configure } = editor;
  const [slot, set] = useState<Slot>("systemPrompt");
  const [show, setShow] = useState(false);
  const [menu, open] = useState<Menu | null>(null);
  const [help, toggle] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const highlight = useRef<HTMLDivElement>(null);
  const text = d[slot] ?? "";
  const variables = [...(d.inputs ?? []), ...(d.variables ?? [])];
  const options = menu ? (d[menu.section] ?? []) : [];
  function change(next: string) {
    configure({ [slot]: next });
  }
  function insert(
    before: string,
    after = "",
    range?: { start: number; end: number },
  ) {
    const el = area.current;
    if (!el) return;
    const a = range?.start ?? el.selectionStart;
    const b = range?.end ?? el.selectionEnd;
    const replace = text.slice(0, a) + before + (range ? "" : text.slice(a, b));
    change(replace + after + text.slice(b));
    open(null);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(replace.length, replace.length);
    });
  }
  function slash(el: HTMLTextAreaElement, typed: boolean) {
    const end = el.selectionStart;
    open({
      start: typed ? end - 1 : end,
      end,
      top: caretPosition(el),
      section: d.inputs?.length ? "inputs" : "variables",
      index: 0,
    });
  }
  function pick(name: string) {
    if (menu) insert("{{" + name + "}}", "", menu);
  }
  function keydown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Escape") {
      open(null);
      return;
    }
    if (menu) {
      if (
        ["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Enter"].includes(
          e.key,
        )
      ) {
        e.preventDefault();
        if (e.key === "Enter") {
          if (options[menu.index]) pick(options[menu.index].name);
          return;
        }
        if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
          open({
            ...menu,
            index: 0,
            section: menu.section === "inputs" ? "variables" : "inputs",
          });
          return;
        }
        open({
          ...menu,
          index:
            (menu.index + (e.key === "ArrowDown" ? 1 : -1) + options.length) %
            Math.max(1, options.length),
        });
      } else open(null);
    } else if ((e.ctrlKey || e.metaKey) && ["b", "i"].includes(e.key)) {
      e.preventDefault();
      const fmt = e.key === "b" ? "**" : "_";
      insert(fmt, fmt);
    }
  }
  return (
    <div className="aip-prompt">
      {!compact && (
        <>
          <div className="aip-tabs">
            {(["systemPrompt", "initialMessage"] as const).map((k) => (
              <button
                key={k}
                aria-pressed={slot === k}
                onClick={() => {
                  set(k);
                  open(null);
                }}
              >
                {names[k]}
                {k === "initialMessage" && d.initialMessage && (
                  <span className="aip-dot" />
                )}
              </button>
            ))}
            <button
              className="aip-end aip-prompt-info"
              aria-label="Prompt help"
              onClick={() => toggle(true)}
            >
              <CircleHelp size={13} />
              <span>System prompt vs Initial user message</span>
            </button>
          </div>
          <div className="aip-format">
            <button disabled={show} onClick={() => insert("- ")}>
              <List size={15} />
              Bulleted list
            </button>
            <i />
            <IconButton
              icon={Bold}
              label="Bold"
              disabled={show}
              onClick={() => insert("**", "**")}
            />
            <IconButton
              icon={Italic}
              label="Italic"
              disabled={show}
              onClick={() => insert("_", "_")}
            />
            <IconButton
              icon={CodeXml}
              label="Inline code"
              disabled={show}
              onClick={() =>
                insert(String.fromCharCode(96), String.fromCharCode(96))
              }
            />
            <IconButton
              icon={Link2}
              label="Link"
              disabled={show}
              onClick={() => insert("[", "](https://)")}
            />
            <IconButton
              icon={Minus}
              label="Horizontal rule"
              disabled={show}
              onClick={() => insert("\n\n---\n\n")}
            />
            <i />
            <IconButton
              icon={Blocks}
              label="Insert reference"
              disabled={show}
              onClick={() => {
                const el = area.current;
                if (el) {
                  el.focus();
                  slash(el, false);
                }
              }}
            />
            <IconButton
              icon={show ? Pencil : Eye}
              label={show ? "Edit Markdown" : "Preview Markdown"}
              aria-pressed={show}
              className="aip-end"
              onClick={() => setShow(!show)}
            />
          </div>
        </>
      )}
      {show ? (
        <SafeMarkdown
          value={text.replace(
            /\{\{\s*(\w+)\s*\}\}/g,
            (_, s) => String.fromCharCode(96) + s + String.fromCharCode(96),
          )}
        />
      ) : (
        <div className="aip-writing">
          <div ref={highlight} aria-hidden="true" className="aip-highlight">
            {text.split(/(\{\{\s*\w+\s*\}\})/g).map((part, i) =>
              i % 2 ? (
                <mark
                  key={i}
                  className={
                    variables.some((v) => v.name === part.slice(2, -2).trim())
                      ? ""
                      : "unknown"
                  }
                >
                  {part}
                </mark>
              ) : (
                part
              ),
            )}
            {"\n"}
          </div>
          <textarea
            key={slot}
            ref={area}
            autoCapitalize="off"
            spellCheck={false}
            aria-label={names[slot]}
            value={text}
            maxLength={slot === "systemPrompt" ? 24000 : 8000}
            placeholder={
              (slot === "systemPrompt"
                ? compact
                  ? "챗봇의 역할과 답변 기준을 적어 주세요."
                  : "에이전트의 역할과 지켜야 할 규칙을 입력하세요."
                : "대화를 시작할 때 보낼 첫 질문을 입력하세요.") +
              "\n\n/ 를 입력해 입력값이나 변수를 추가할 수 있습니다."
            }
            onScroll={(e) => {
              if (highlight.current)
                highlight.current.scrollTop = e.currentTarget.scrollTop;
              open(null);
            }}
            onChange={(e) => {
              change(e.target.value);
              if (e.target.value[e.target.selectionStart - 1] === "/")
                slash(e.target, true);
              else open(null);
            }}
            onKeyDown={keydown}
            onClick={() => open(null)}
            onBlur={(e) => {
              if (
                !e.currentTarget.parentElement?.contains(
                  e.relatedTarget as Node,
                )
              )
                open(null);
            }}
          />
          {menu && (
            <div
              className="aip-slash"
              style={{ top: menu.top }}
              onMouseDown={(e) => e.preventDefault()}
            >
              <div>
                {(["inputs", "variables"] as const).map((group) => (
                  <button
                    key={group}
                    aria-pressed={menu.section === group}
                    onMouseEnter={() =>
                      open({ ...menu, index: 0, section: group })
                    }
                    onClick={() => open({ ...menu, index: 0, section: group })}
                  >
                    {group === "inputs" ? "Inputs" : "Variables"}
                    <ChevronRight size={14} />
                  </button>
                ))}
              </div>
              <div>
                {options.map((v, i) => (
                  <button
                    key={v.name}
                    aria-pressed={i === menu.index}
                    onMouseEnter={() => open({ ...menu, index: i })}
                    onClick={() => pick(v.name)}
                  >
                    <FieldIcon item={v} />
                    {v.name}
                  </button>
                ))}
                {!options.length && <p>왼쪽 설정에서 항목을 추가하세요.</p>}
              </div>
            </div>
          )}
        </div>
      )}
      <div className="aip-prompt-meta">
        <span>/ Insert reference</span>
        <span>{text.length.toLocaleString()} characters</span>
      </div>
      {help && (
        <Modal title="Prompt guide" onClose={() => toggle(false)}>
          <p>
            <strong>System prompt</strong>에는 대화 전체에 적용할 역할과 답변
            원칙을 적습니다.
          </p>
          <p>
            <strong>Initial user message</strong>에는 세션이 시작되자마자 수행할
            업무를 적습니다. 비워 두면 사용자의 첫 질문을 기다립니다.
          </p>
          <p>
            입력과 변수는 /로 연결하세요. 실제로 전달되는 값과 근거는 Debug에서
            확인할 수 있습니다.
          </p>
          <div>
            <button className="aip-btn" onClick={() => toggle(false)}>
              <Check size={14} />
              확인
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

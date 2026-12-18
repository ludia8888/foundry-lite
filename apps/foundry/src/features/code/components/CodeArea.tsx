import { useRef, useState, type KeyboardEvent, type Ref } from "react";
import { tokenizeSql } from "../code-model";
const TOKEN_CLASS: Record<string, string> = {
  keyword: "text-[#1F6FEB]",
  string: "text-[#0A7B4E]",
  comment: "text-muted-foreground",
  input: "text-[#8250DF] font-medium",
  number: "text-[#B5451A]",
  plain: "text-foreground",
};

export function CodeArea({
  sql,
  onChange,
  readOnly,
  onCursor,
  inputRef,
  onKeyDown,
  ariaLabel = "SQL 편집기",
  inputId = "code-sql-input",
}: {
  sql: string;
  onChange: (s: string) => void;
  readOnly: boolean;
  onCursor: (s: string) => void;
  onKeyDown?: (e: KeyboardEvent<HTMLTextAreaElement>) => void;
  inputRef?: Ref<HTMLTextAreaElement>;
  ariaLabel?: string;
  inputId?: string;
}) {
  const highlight = useRef<HTMLPreElement>(null);
  const gutter = useRef<HTMLDivElement>(null);
  const [line, setLine] = useState(0);
  function position(node: HTMLTextAreaElement) {
    const prefix = node.value.slice(0, node.selectionStart);
    const row = prefix.split("\n").length;
    setLine(row - 1);
    onCursor(
      "Ln " + row + ", Col " + (prefix.length - prefix.lastIndexOf("\n")),
    );
  }
  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    onKeyDown?.(e);
    if (readOnly || e.defaultPrevented) return;
    const node = e.currentTarget;
    if (
      e.key === "Tab" &&
      !e.shiftKey &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey
    ) {
      e.preventDefault();
      node.setRangeText("  ", node.selectionStart, node.selectionEnd, "end");
      onChange(node.value);
      position(node);
    }
  }
  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      <div
        ref={gutter}
        className="ide-code w-12 shrink-0 overflow-hidden border-r py-2 pr-2 text-right text-muted-foreground/70 select-none"
        aria-hidden
      >
        {sql.split("\n").map((_, i) => (
          <div
            key={i}
            className={line === i ? "font-semibold text-foreground" : ""}
          >
            {i + 1}
          </div>
        ))}
      </div>
      <div className="relative min-w-0 flex-1">
        <pre
          aria-hidden
          ref={highlight}
          className="ide-code pointer-events-none absolute inset-0 overflow-hidden px-3 py-2 whitespace-pre"
        >
          <span
            className="absolute right-0 left-0 h-5 bg-[#a6c6dd]/15"
            style={{ top: 8 + 20 * line }}
          />
          {tokenizeSql(sql).map((token, i) => (
            <span key={i} className={TOKEN_CLASS[token.kind]}>
              {token.text}
            </span>
          ))}
          {"\n"}
        </pre>
        <textarea
          ref={inputRef}
          aria-label={ariaLabel}
          id={inputId}
          wrap="off"
          value={sql}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          readOnly={readOnly}
          className="ide-code absolute inset-0 size-full resize-none overflow-auto border-0 bg-transparent px-3 py-2 whitespace-pre text-transparent caret-foreground outline-none"
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKey}
          onSelect={(e) => position(e.currentTarget)}
          onScroll={(e) => {
            const { scrollTop, scrollLeft, clientWidth, clientHeight } =
              e.currentTarget;
            if (gutter.current) gutter.current.scrollTop = scrollTop;
            if (highlight.current) {
              const el = highlight.current;
              el.style.width = clientWidth + "px";
              el.style.height = clientHeight + "px";
              el.scrollTop = scrollTop;
              el.scrollLeft = scrollLeft;
            }
          }}
        />
      </div>
    </div>
  );
}

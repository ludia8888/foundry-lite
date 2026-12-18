import {
  Circle,
  FileCode2,
  Plus,
  Settings2,
  X,
  History,
  LockKeyhole,
} from "lucide-react";
import { useRef, useState, useEffect, type KeyboardEvent } from "react";
import { cn } from "@/lib/utils";
import {
  addInput,
  datasetRef,
  draftProblems,
  inputRefs,
  isDirty,
  tokenizeSql,
  unreferencedInputs,
} from "../code-model";
import type { CodeTabs } from "../use-code-tabs";
import type { CodeRepositoryState } from "../use-code-repository";
const TOKEN_CLASS: Record<string, string> = {
  keyword: "text-[#1F6FEB]",
  string: "text-[#0A7B4E]",
  comment: "text-muted-foreground",
  input: "text-[#8250DF] font-medium",
  number: "text-[#B5451A]",
  plain: "text-foreground",
};

export function SqlEditor({
  tabs,
  code,
  onCursor,
}: {
  tabs: CodeTabs;
  code: CodeRepositoryState;
  onCursor: (v: string) => void;
}) {
  const { current, edit } = tabs;
  const { draft, file } = current;
  const tabBar = useRef<HTMLDivElement>(null);
  const disabled = code.submit.isRunning;
  const readonly = !!file?.runId || tabs.readonly;
  const [settings, setSettings] = useState(!file);
  useEffect(() => {
    tabBar.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [current.id]);
  const unused = unreferencedInputs(draft.sql, draft.inputs);
  const missing = [...inputRefs(draft.sql)].filter(
    (ref) => !Object.values(draft.inputs).includes(ref),
  );
  const connectable = missing.filter((ref) =>
    code.datasets.some((d) => datasetRef(d) === ref),
  );
  const issue = draftProblems(draft)[0];
  return (
    <div className="relative flex h-full min-h-0 min-w-0 flex-col bg-card">
      <div className="flex h-8 shrink-0 border-b bg-[#e8eef3] dark:bg-muted">
        <div
          className="flex min-w-0 flex-1 overflow-x-auto [scrollbar-width:none]"
          ref={tabBar}
          role="tablist"
          aria-label="열린 SQL 파일"
        >
          {tabs.tabs.map((t) => (
            <div
              key={t.id}
              className={cn(
                "flex shrink-0 items-center gap-1 border-t-2 border-r border-t-transparent pr-1 text-muted-foreground",
                current.id === t.id &&
                  "border-t-[#2b79bb] bg-card text-foreground",
              )}
            >
              <button
                disabled={disabled}
                role="tab"
                aria-selected={t.id === current.id}
                onClick={() => tabs.select(t)}
                className="flex h-full min-w-0 items-center gap-1.5 pl-2.5"
              >
                {t.file?.runId ? (
                  <History size={13} />
                ) : (
                  <FileCode2 size={13} className="text-[#147479]" />
                )}
                <span className="max-w-[205px] truncate">
                  {t.draft.apiName || "untitled"}.sql
                </span>
                {t.file?.runId && (
                  <span className="font-mono text-[10px]">
                    {t.file.revision.slice(0, 7)}
                  </span>
                )}
                {isDirty(t) && (
                  <Circle aria-label="수정됨" size={7} fill="currentColor" />
                )}
              </button>
              <button
                type="button"
                className="ide-icon"
                title={t.draft.apiName + " 탭 닫기"}
                disabled={disabled}
                onClick={() => tabs.close(t)}
              >
                <X size={12} />
              </button>
            </div>
          ))}
        </div>
        <button
          className="ide-icon mx-0.5"
          title="새 파일"
          disabled={disabled || tabs.readonly}
          onClick={() => tabs.create()}
        >
          <Plus size={15} />
        </button>
        <button
          className="ide-icon mr-1"
          aria-pressed={settings}
          title="입출력 설정"
          onClick={() => setSettings(!settings)}
        >
          <Settings2 size={15} />
        </button>
      </div>
      {readonly && (
        <div className="flex shrink-0 items-center gap-2 border-b bg-sky-50 px-2 py-1 text-sky-900 dark:bg-sky-950 dark:text-sky-200">
          <LockKeyhole size={13} />
          {file?.runId
            ? "과거 빌드 · 읽기 전용"
            : code.repo.pinned
              ? "고정한 커밋 · 읽기 전용"
              : "읽기 전용"}
          {code.repo.pinned ? (
            <button
              className="ml-auto font-medium underline"
              onClick={() =>
                code.repo.editBranch(code.repo.branchId, file?.apiName)
              }
            >
              최신 코드 열기
            </button>
          ) : (
            !tabs.readonly && (
              <button
                className="ml-auto font-medium underline"
                disabled={disabled}
                onClick={() => tabs.create(draft)}
              >
                사본에서 편집
              </button>
            )
          )}
        </div>
      )}
      {settings && (
        <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b bg-muted/25 px-3 py-1.5">
          <label className="flex min-w-32 flex-1 items-center gap-2">
            <span className="shrink-0 text-[11px] text-muted-foreground">
              API 이름
            </span>
            <input
              className="h-[25px] min-w-0 flex-1 rounded-[2px] border bg-card px-1.5 font-mono text-[12px] outline-none focus:border-primary"
              value={draft.apiName}
              readOnly={!!code.repo.branch && !!file}
              title={
                code.repo.branch && file
                  ? "새 이름을 쓰려면 사본을 만드세요."
                  : undefined
              }
              onChange={(e) => edit({ apiName: e.target.value })}
              disabled={disabled || readonly}
            />
          </label>
          <label className="flex min-w-52 flex-[1.25] items-center gap-2">
            <span className="shrink-0 text-[11px] text-muted-foreground">
              출력 데이터셋 ref
            </span>
            <input
              className="h-[25px] min-w-0 flex-1 rounded-[2px] border bg-card px-1.5 font-mono text-[12px] outline-none focus:border-primary"
              value={draft.outputDatasetRef}
              onChange={(e) => edit({ outputDatasetRef: e.target.value })}
              disabled={disabled || readonly}
            />
          </label>
          <div className="flex w-full items-center gap-1 overflow-x-auto text-[11px]">
            <button
              className="shrink-0 pr-1 text-muted-foreground hover:underline"
              onClick={() => code.setPanel("inputs")}
            >
              입력 {Object.keys(draft.inputs).length}
            </button>
            {Object.entries(draft.inputs).map(([alias, ref]) => (
              <span
                key={alias}
                className={cn(
                  "flex shrink-0 items-center gap-1 rounded-sm bg-[#deebf3] px-1.5 py-0.5 font-mono text-[#245577]",
                  unused.includes(ref) && "bg-amber-100 text-amber-900",
                )}
                title={alias + " → " + ref}
              >
                {ref}
                {!readonly && (
                  <button
                    disabled={disabled}
                    title={ref + " 입력 제거"}
                    onClick={() => {
                      const inputs = { ...draft.inputs };
                      delete inputs[alias];
                      edit({ inputs });
                    }}
                  >
                    <X size={11} />
                  </button>
                )}
              </span>
            ))}
            <span className="ml-auto shrink-0 text-muted-foreground">
              {draft.mode} · 검사 {draft.checks.length}
            </span>
          </div>
        </div>
      )}
      {!settings && (
        <button
          className="flex h-6 shrink-0 items-center gap-2 truncate border-b px-3 text-[11px] text-muted-foreground hover:bg-muted"
          onClick={() => setSettings(true)}
        >
          <span className="truncate">
            {Object.values(draft.inputs).join(", ")} → {draft.outputDatasetRef}
          </span>
          <Settings2 size={12} />
        </button>
      )}
      {!readonly && issue && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-y border-amber-200 bg-amber-50 px-3 py-1 text-amber-950">
          <span>{issue}</span>
          {!!connectable.length && (
            <button
              className="font-medium underline"
              disabled={disabled}
              onClick={() =>
                edit({ inputs: connectable.reduce(addInput, draft.inputs) })
              }
            >
              누락된 입력 {connectable.length}개 연결
            </button>
          )}
          <button
            className="ml-auto underline"
            onClick={() => code.setPanel("issues")}
          >
            문제 보기
          </button>
        </div>
      )}
      <CodeArea
        key={current.id}
        sql={draft.sql}
        onChange={(sql) => edit({ sql })}
        readOnly={readonly || disabled}
        onCursor={onCursor}
      />
    </div>
  );
}

function CodeArea({
  sql,
  onChange,
  readOnly,
  onCursor,
}: {
  sql: string;
  onChange: (s: string) => void;
  readOnly: boolean;
  onCursor: (s: string) => void;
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
    if (readOnly) return;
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
          aria-label="SQL 편집기"
          id="code-sql-input"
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

import { useRef, useState, type KeyboardEvent, type RefObject } from "react";
import type { Dataset, SqlObjectTable } from "@foundry-lite/sdk";
import {
  Play,
  RotateCw,
  ChevronsRight,
  Settings2,
  X,
  ListFilter,
  Pin,
} from "lucide-react";
import { CodeArea } from "@/features/code/components/CodeArea";
import { cn } from "@/lib/utils";
import { suggestionsFor, type SqlDraft } from "./sql-model";
import type { SqlRun } from "./use-sql-run";
import { objectSuggestions, quoted } from "./object-sql-model";
import {
  ConsoleHistory,
  ConsoleTools,
  type ConsolePreview,
} from "./ConsoleHistory";
import { ObjectSqlSuggestions } from "./ObjectSqlSuggestions";

type Props = {
  editor: RefObject<HTMLTextAreaElement | null>;
  draft: SqlDraft;
  change: (update: Partial<SqlDraft>) => void;
  run: SqlRun;
  datasets: Dataset[];
  selectedObject?: SqlObjectTable;
  switchMode?: () => void;
  refreshObjects?: () => void;
  columns: Array<{ name: string; type: string }>;
  insert: (text: string, start?: number) => void;
  maxRows: number;
  readOnly: boolean;
  preview?: ConsolePreview;
};

export function QueryEditor({
  editor,
  draft,
  change,
  run,
  datasets,
  selectedObject,
  switchMode,
  refreshObjects,
  columns,
  insert,
  maxRows,
  readOnly,
  preview,
}: Props) {
  const [recent, setRecent] = useState(false);
  const automatic = useRef<number | null>(null);
  const history = !!preview && recent;
  const [settings, setSettings] = useState(false);
  const [line, setLine] = useState("Ln 1, Col 1");
  const [completion, setCompletion] = useState<ReturnType<
    typeof suggestionsFor
  > | null>(null);
  const [choice, setChoice] = useState(0);
  const choices = useRef<HTMLDivElement>(null);
  const candidate = completion?.items[choice];
  const table =
    preview && candidate
      ? run.objects?.tables.find(
          (t) =>
            quoted(t.rid) === candidate.text ||
            (candidate.detail === "객체" &&
              quoted(t.apiName) === candidate.text),
        )
      : undefined;
  function show(recent: boolean) {
    setCompletion(null);
    setSettings(false);
    setRecent(recent);
  }
  function suggestObject(sql: string) {
    const cursor = editor.current?.selectionStart;
    automatic.current = null;
    if (
      !preview ||
      !run.objects ||
      cursor == null ||
      !/\b(?:FROM|JOIN)\s+(?:(?:\x60main\x60|main)\s*\.\s*)?\x60[\p{L}\p{N}_ .-]{0,160}$/iu.test(
        sql.slice(0, cursor),
      )
    ) {
      setCompletion(null);
      return;
    }
    const next = objectSuggestions(
      sql,
      cursor,
      run.objects.tables,
      selectedObject,
    );
    automatic.current = cursor;
    setChoice(0);
    setCompletion(next);
  }
  const pins = Object.entries(draft.versions);
  function execute(all = false) {
    const input = editor.current;
    if (!input) return;
    setCompletion(null);
    void run.run({ start: input.selectionStart, end: input.selectionEnd }, all);
  }
  function complete() {
    if (readOnly) return;
    const input = editor.current;
    if (!input) return;
    setChoice(0);
    input.focus();
    setCompletion(
      draft.mode === "object"
        ? objectSuggestions(
            draft.sql,
            input.selectionStart,
            run.objects?.tables ?? [],
            selectedObject,
          )
        : suggestionsFor(draft.sql, input.selectionStart, datasets, columns),
    );
  }
  function apply(i: number) {
    const item = completion?.items[i];
    const input = editor.current;
    if (
      item &&
      input &&
      draft.mode === "object" &&
      item.text.endsWith("\x60") &&
      input.value[input.selectionEnd] === "\x60"
    ) {
      input.setSelectionRange(input.selectionStart, input.selectionEnd + 1);
    }
    if (item) insert(item.text, completion?.start);
    setCompletion(null);
  }
  function onKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing) return;
    const mod = event.ctrlKey || event.metaKey;
    if (mod && event.key === "Enter") {
      event.preventDefault();
      execute(event.shiftKey);
      return;
    }
    if (mod && event.code === "Space") {
      event.preventDefault();
      complete();
      return;
    }
    if (!completion) return;
    if (event.key === "Escape") {
      event.preventDefault();
      setCompletion(null);
      return;
    }
    if (
      (event.key === "Enter" || event.key === "Tab") &&
      completion.items.length
    ) {
      event.preventDefault();
      apply(choice);
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const next = Math.max(
        0,
        Math.min(
          completion.items.length - 1,
          choice + (event.key === "ArrowDown" ? 1 : -1),
        ),
      );
      setChoice(next);
      choices.current?.children[next]?.scrollIntoView({ block: "nearest" });
    } else setCompletion(null);
  }
  return (
    <div className="relative flex h-full min-h-0 flex-col bg-card">
      <div className="flex h-9 shrink-0 items-center gap-1 overflow-x-auto border-b px-2 whitespace-nowrap">
        {preview && (
          <ConsoleTools
            preview={preview}
            showing={history}
            setShowing={show}
            busy={!!run.progress}
          />
        )}
        {!history && (
          <>
            <span
              className={cn(
                "mr-auto flex items-center gap-1 text-[11px] text-muted-foreground",
                preview && "hidden",
              )}
            >
              {switchMode ? (
                <select
                  aria-label="SQL 조회 모드"
                  className="max-w-28 rounded-sm border bg-card px-1.5 py-1 font-medium text-foreground"
                  title="선택한 모드를 새 탭에서 열기"
                  value={draft.mode ?? "data"}
                  onChange={switchMode}
                >
                  <option value="data">데이터 조회</option>
                  <option value="object">객체 조회</option>
                </select>
              ) : (
                <span className="max-sm:hidden">스크래치패드 ·</span>
              )}
              {draft.mode === "object" ? (
                <button
                  title="객체 목록과 온톨로지 버전 새로고침"
                  onClick={refreshObjects}
                  className="hover:text-primary"
                >
                  {run.objects
                    ? "활성 버전 " + run.objects.ontologyVersionId.slice(-8)
                    : "객체 목록 확인"}
                </button>
              ) : draft.sampleRows === null ? (
                "전체 입력"
              ) : (
                "입력별 " + draft.sampleRows.toLocaleString() + "행"
              )}
              {maxRows > 0 && draft.limit > maxRows && (
                <span className="text-amber-700">
                  내 권한 최대 {maxRows.toLocaleString()}행
                </span>
              )}
              {pins.length > 0 && (
                <span className="inline-flex items-center gap-1 text-primary">
                  <Pin size={11} />
                  {pins.length}
                </span>
              )}
            </span>
            {preview && (
              <button
                className="ide-icon max-sm:hidden"
                title="객체 목록과 온톨로지 버전 새로고침"
                onClick={refreshObjects}
              >
                <RotateCw size={13} />
              </button>
            )}
            <button
              className="ide-icon"
              disabled={readOnly}
              title="표와 열 자동 완성 (Ctrl+Space)"
              onMouseDown={(e) => e.preventDefault()}
              onClick={complete}
            >
              <ListFilter size={14} />
            </button>
            <button
              className="ide-icon"
              aria-expanded={settings}
              title="실행 설정"
              onClick={() => setSettings(!settings)}
            >
              <Settings2 size={14} />
            </button>
            <div className="inline-flex shrink-0 items-stretch overflow-hidden rounded-sm bg-[#2169be] text-white">
              <button
                title="현재 문장 또는 선택 영역 실행 (Ctrl+Enter)"
                disabled={!maxRows || !!run.progress}
                className="flex h-[26px] items-center gap-1.5 px-2.5 font-medium hover:bg-black/10"
                onClick={() => execute()}
              >
                <Play size={12} fill="currentColor" />
                실행
              </button>
              <button
                title="전체 문장 순서대로 실행 (Ctrl+Shift+Enter)"
                disabled={!maxRows || !!run.progress}
                className="border-l border-white/30 px-1.5 hover:bg-black/10"
                onClick={() => execute(true)}
              >
                <ChevronsRight size={15} />
              </button>
            </div>
          </>
        )}
      </div>
      {preview && history ? (
        <ConsoleHistory
          preview={preview}
          busy={!!run.progress}
          setShowing={show}
        />
      ) : (
        <>
          {settings && (
            <div className="flex max-h-[44%] shrink-0 flex-wrap items-center gap-3 overflow-auto border-b bg-muted/30 px-3 py-1.5">
              {(draft.mode === "object"
                ? (["limit"] as const)
                : (["sampleRows", "limit"] as const)
              ).map((key) => (
                <label key={key}>
                  {key === "limit" ? "결과 행 상한" : "표당 최대 입력"}{" "}
                  <select
                    disabled={readOnly}
                    className="rounded-sm border bg-card px-1 py-0.5"
                    value={draft[key] ?? "all"}
                    onChange={(e) =>
                      change({
                        [key]:
                          e.target.value === "all"
                            ? null
                            : Number(e.target.value),
                      })
                    }
                  >
                    {key === "sampleRows" && (
                      <option value="all">전체 입력</option>
                    )}
                    {Array.from(
                      new Set([
                        10,
                        50,
                        100,
                        500,
                        1000,
                        ...(key === "limit" && maxRows > 1000
                          ? [2500, 5000, 10000]
                          : []),
                        ...(draft[key] !== null ? [draft[key]] : []),
                      ]),
                    )
                      .sort((a, b) => a - b)
                      .map((n) => (
                        <option
                          value={n}
                          key={n}
                          disabled={key === "limit" && n > maxRows}
                        >
                          {n.toLocaleString()}
                          {key === "sampleRows" ? "행 표본" : "행"}
                        </option>
                      ))}
                  </select>
                </label>
              ))}
              {pins.map(([ref, id]) => (
                <button
                  disabled={readOnly}
                  key={ref}
                  className="ide-action bg-primary/10 text-primary"
                  title={id + " 고정 해제"}
                  onClick={() => {
                    const copy = { ...draft.versions };
                    delete copy[ref];
                    change({ versions: copy });
                  }}
                >
                  <Pin size={12} />
                  {ref} · {id.slice(-8)}
                  <X size={12} />
                </button>
              ))}
            </div>
          )}
          <CodeArea
            inputId="sql-query-input"
            ariaLabel="SQL 쿼리 편집기"
            inputRef={editor}
            sql={draft.sql}
            onCursor={(s) => {
              setLine(s);
              const input = editor.current;
              if (
                !input ||
                input.selectionStart !== input.selectionEnd ||
                input.selectionStart !== automatic.current
              )
                setCompletion(null);
            }}
            onKeyDown={onKey}
            onChange={(sql) => {
              suggestObject(sql);
              change({ sql });
            }}
            readOnly={readOnly}
          />
          {completion && (
            <div
              className={cn(
                "absolute top-11 right-3 z-10 flex max-h-[68%] w-[min(320px,94%)] flex-col rounded-sm border bg-card shadow-lg",
                table && "w-[min(520px,94%)]",
              )}
              onMouseDown={(e) => e.preventDefault()}
            >
              <div className="flex items-center border-b px-2 py-1 font-medium">
                표와 열 자동 완성
                <button
                  className="ide-icon ml-auto"
                  title="자동 완성 닫기"
                  onClick={() => setCompletion(null)}
                >
                  <X size={12} />
                </button>
              </div>
              <div className="flex min-h-0 overflow-hidden">
                <div
                  role="listbox"
                  ref={choices}
                  className={cn(
                    "min-w-0 flex-1 overflow-auto p-1",
                    table && "min-h-[128px]",
                  )}
                  aria-label="자동 완성 후보"
                >
                  {completion.items.map((item, i) => (
                    <button
                      type="button"
                      role="option"
                      aria-selected={choice === i}
                      key={i}
                      className={cn(
                        "flex w-full items-center justify-between gap-2 rounded-sm px-2 py-1 hover:bg-muted",
                        i === choice && "bg-primary/10",
                      )}
                      onMouseEnter={() => setChoice(i)}
                      onClick={() => apply(i)}
                    >
                      <span className="truncate font-mono">{item.label}</span>
                      <span className="text-muted-foreground">
                        {item.detail}
                      </span>
                    </button>
                  ))}
                  {!completion.items.length && (
                    <p className="p-2 text-muted-foreground">
                      일치하는 표나 열이 없습니다.
                    </p>
                  )}
                </div>
                {table && <ObjectSqlSuggestions table={table} />}
              </div>
            </div>
          )}
          <div className="flex h-6 shrink-0 items-center gap-3 overflow-hidden border-t bg-muted/20 px-2 text-[11px] whitespace-nowrap text-muted-foreground">
            <span className="truncate">
              {preview && run.objects ? (
                <span title={run.objects.ontologyVersionId}>
                  활성 온톨로지 {run.objects.ontologyApiName} ·{" "}
                </span>
              ) : null}
              SELECT 전용 · Ctrl+Enter 실행 · Ctrl+Space 자동 완성
            </span>
            <span className="ml-auto">{line}</span>
          </div>
        </>
      )}
    </div>
  );
}

import {
  Search,
  X,
  ArrowRight,
  ListFilter,
  Grid2X2,
  TextCursorInput,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { ResourceKindIcon } from "./ResourceTable";
import { RESOURCE_KIND_LABELS } from "../lib/ontology-view";
import {
  highlighted,
  searchCatalog,
  type CatalogEntry,
  type MatchedEntry,
} from "../lib/catalog-search";

function Highlight({ value, text }: { value: string; text: string }) {
  return (
    <>
      {highlighted(value, text).map((part, i) =>
        part.matched ? (
          <mark className="rounded-sm bg-amber-200 text-slate-900" key={i}>
            {part.value}
          </mark>
        ) : (
          part.value
        ),
      )}
    </>
  );
}

type Props = {
  entries: CatalogEntry[];
  filter: string;
  onFilter: (value: string) => void;
  openEntry: (entry: CatalogEntry) => void;
};

export function CatalogSearch({ entries, filter, onFilter, openEntry }: Props) {
  const [open, toggle] = useState(false);
  const [text, edit] = useState("");
  const [active, select] = useState(0);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const matches = useMemo(
    () => (open ? searchCatalog(entries, text) : []),
    [open, entries, text],
  );
  const results = matches.slice(0, 100);
  const index = Math.min(active, Math.max(0, results.length - 1));
  const entry = results[index]?.entry;
  function start() {
    edit(filter);
    select(0);
    toggle(true);
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        e.altKey ||
        e.shiftKey ||
        e.repeat ||
        !(e.metaKey || e.ctrlKey) ||
        e.key.toLowerCase() !== "k"
      )
        return;
      if (!open && document.querySelector("[role=dialog]")) return;
      e.preventDefault();
      if (open) toggle(false);
      else {
        edit(filter);
        select(0);
        toggle(true);
      }
    }
    document.addEventListener("keydown", key, true);
    return () => document.removeEventListener("keydown", key, true);
  }, [filter, open]);
  useEffect(
    () =>
      list.current
        ?.querySelector('[aria-selected="true"]')
        ?.scrollIntoView({ block: "nearest" }),
    [index, open],
  );
  function choose(item: CatalogEntry) {
    toggle(false);
    openEntry(item);
  }
  return (
    <>
      <div className="flex h-7 min-w-0 max-w-full items-center rounded-sm border bg-muted/70 text-xs text-muted-foreground hover:border-primary focus-within:border-primary sm:w-72 max-sm:min-w-8">
        <button
          ref={trigger}
          type="button"
          className="flex h-full min-w-0 flex-1 items-center gap-2 px-2"
          aria-label="온톨로지 검색"
          onClick={start}
        >
          <Search size={14} className="shrink-0" />
          <span className="truncate max-md:sr-only">
            {filter || "이름, 속성, RID 검색…"}
          </span>
          <kbd className="ml-auto hidden text-[10px] md:inline">⌘ K</kbd>
        </button>
        {filter && (
          <button
            type="button"
            aria-label="목록 필터 지우기"
            className="pr-1.5"
            onClick={() => onFilter("")}
          >
            <X size={13} />
          </button>
        )}
      </div>
      <Dialog open={open} onOpenChange={toggle}>
        <DialogContent
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            trigger.current?.focus();
          }}
          className="gap-0 overflow-hidden p-0 sm:max-w-3xl"
        >
          <DialogTitle className="sr-only">온톨로지 검색</DialogTitle>
          <DialogDescription className="sr-only">
            이름이나 속성으로 검색하고 방향키로 미리 본 뒤 Enter로 엽니다.
          </DialogDescription>
          <label className="flex items-center gap-2 border-b py-3 pr-12 pl-4">
            <Search size={16} className="text-muted-foreground" />
            <input
              autoFocus
              role="combobox"
              aria-expanded
              aria-controls="ontology-search-results"
              aria-activedescendant={
                entry ? "ontology-search-item-" + index : undefined
              }
              aria-label="온톨로지 리소스 찾기"
              value={text}
              maxLength={300}
              placeholder="객체, 속성, 링크, 액션, 인터페이스, 함수 검색…"
              className="min-w-0 flex-1 bg-transparent text-sm outline-none"
              onChange={(e) => {
                edit(e.target.value);
                select(0);
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "Enter" && entry) {
                  e.preventDefault();
                  choose(entry);
                } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  select(
                    Math.max(
                      0,
                      Math.min(
                        results.length - 1,
                        index + (e.key === "ArrowUp" ? -1 : 1),
                      ),
                    ),
                  );
                }
              }}
            />
          </label>
          <div className="grid h-[min(52vh,420px)] grid-cols-1 divide-x sm:grid-cols-[1.35fr_1fr]">
            <div
              role="listbox"
              id="ontology-search-results"
              aria-label="온톨로지 검색 결과"
              ref={list}
              className="min-w-0 overflow-auto p-1.5"
            >
              {results.map(({ entry: item, matched }, i) => {
                return (
                  <button
                    key={item.key}
                    id={"ontology-search-item-" + i}
                    role="option"
                    tabIndex={-1}
                    aria-selected={index === i}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-sm px-2 py-2 text-left text-sm hover:bg-muted",
                      index === i && "bg-primary/10 text-primary",
                    )}
                    onMouseMove={() => select(i)}
                    onClick={() => choose(item)}
                  >
                    <ResultLabel entry={item} matched={matched} text={text} />
                  </button>
                );
              })}
              {!results.length && (
                <p className="p-5 text-xs text-muted-foreground">
                  일치하는 리소스가 없습니다.
                </p>
              )}
            </div>
            <section
              aria-label="선택 리소스 미리보기"
              className="hidden min-w-0 space-y-3 overflow-auto bg-muted/25 p-4 sm:block"
            >
              {entry && (
                <>
                  {entry.kind === "group" ? (
                    <Grid2X2 className="size-9 text-teal-600" />
                  ) : (
                    <ResourceKindIcon kind={entry.kind} className="size-9" />
                  )}
                  <h3 className="text-base font-semibold break-words">
                    {entry.name}
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    {entry.summary}
                  </p>
                  <dl className="space-y-2 text-xs">
                    {entry.fields.slice(1).map(([field, value]) => (
                      <div key={field}>
                        <dt className="mb-0.5 text-muted-foreground">
                          {field}
                        </dt>
                        <dd className="break-all">
                          <Highlight value={value} text={text} />
                        </dd>
                      </div>
                    ))}
                  </dl>
                </>
              )}
            </section>
          </div>
          <footer className="flex flex-wrap items-center gap-3 border-t px-3 py-2 text-xs">
            <span className="mr-auto text-muted-foreground" role="status">
              {matches.length}개 결과
              {matches.length > 100 ? " · 상위 100개" : ""}
            </span>
            <button
              type="button"
              className="inline-flex items-center gap-1.5 hover:text-primary disabled:opacity-50"
              disabled={!text.trim()}
              onClick={() => {
                onFilter(text.trim());
                toggle(false);
              }}
            >
              <ListFilter size={13} />
              모든 결과 보기
            </button>
            <button
              type="button"
              className="inline-flex items-center gap-2 rounded-sm bg-primary px-3 py-1.5 text-primary-foreground disabled:opacity-50"
              disabled={!entry}
              onClick={() => entry && choose(entry)}
            >
              열기
              <ArrowRight size={12} />
            </button>
          </footer>
        </DialogContent>
      </Dialog>
    </>
  );
}

function ResultLabel({
  entry: item,
  matched,
  text,
}: Pick<MatchedEntry, "entry" | "matched"> & { text: string }) {
  const info = matched.find(([field]) => field !== "이름");
  return (
    <>
      {" "}
      {item.property ? (
        <TextCursorInput className="size-6 shrink-0 rounded bg-sky-100 p-1 text-sky-800" />
      ) : item.kind === "group" ? (
        <Grid2X2 className="size-4 text-teal-600" />
      ) : (
        <ResourceKindIcon kind={item.kind} />
      )}
      <div className="min-w-0">
        <div className="truncate font-medium">
          <Highlight value={item.name} text={text} />
        </div>
        <p className="truncate text-[11px] text-muted-foreground">
          {item.property
            ? item.apiName + " 속성"
            : item.kind === "group"
              ? "그룹"
              : RESOURCE_KIND_LABELS[item.kind]}{" "}
          · {info ? info[0] + " " : ""}
          <Highlight
            value={
              info?.[1] ??
              item.property ??
              (item.kind === "group" ? item.summary : item.apiName)
            }
            text={text}
          />
        </p>
      </div>
    </>
  );
}

export function SearchResults({
  matches,
  text,
  onOpen,
}: {
  matches: MatchedEntry[];
  text: string;
  onOpen: (target: CatalogEntry) => void;
}) {
  const [page, setPage] = useState(0);
  const count = Math.ceil(matches.length / 60);
  const index = Math.max(0, Math.min(page, count - 1));
  const visible = matches.slice(index * 60, (index + 1) * 60);
  return (
    <section aria-label="전체 검색 결과" className="rounded border bg-card">
      <header className="flex flex-wrap items-center gap-3 border-b p-3 text-xs">
        <span className="font-semibold">검색 결과</span>
        <span className="min-w-0 flex-1 truncate text-muted-foreground">
          {text}
        </span>
        <span>{matches.length.toLocaleString("ko-KR")}개</span>
        {count > 1 && (
          <>
            <button
              disabled={!index}
              onClick={() => setPage(index - 1)}
              className="text-primary disabled:text-muted-foreground"
            >
              이전
            </button>
            <span>
              {index + 1} / {count}
            </span>
            <button
              disabled={index >= count - 1}
              onClick={() => setPage(index + 1)}
              className="text-primary disabled:text-muted-foreground"
            >
              다음
            </button>
          </>
        )}
      </header>
      <ul className="divide-y">
        {visible.map(({ entry, matched }) => (
          <li key={entry.key}>
            <button
              type="button"
              className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-[13px] hover:bg-muted focus-visible:bg-muted"
              onClick={() => onOpen(entry)}
            >
              <ResultLabel entry={entry} matched={matched} text={text} />
              <ArrowRight className="ml-auto size-3.5 shrink-0 text-muted-foreground" />
            </button>
          </li>
        ))}
      </ul>
      {!matches.length && (
        <p className="p-6 text-xs text-muted-foreground">
          일치하는 리소스가 없습니다.
        </p>
      )}
    </section>
  );
}

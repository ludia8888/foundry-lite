import { idempotencyKey, type QuicksearchRequest } from "@foundry-lite/sdk";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import {
  ArrowLeft,
  CornerDownLeft,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { useScreenQuery } from "@/lib/use-screen-query";
import { cn } from "@/lib/utils";

import {
  applicationMatches,
  categories,
  groupItems,
  initialFacets,
  quickItems,
  refine,
  tabs,
  toSearchItem,
  type SearchItem,
  type SearchTab,
} from "./quicksearch-model";
import { CategoryHeading, ResultRow, SearchFacets } from "./QuicksearchRows";
import { useRecentVisits } from "./recent-visits";
import { notifyFavorites } from "./use-shell-resources";

interface CommandPaletteProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
}

export function CommandPalette({ isOpen, onOpenChange }: CommandPaletteProps) {
  useEffect(() => {
    function keyboard(event: KeyboardEvent) {
      const key = event.key.toLowerCase();
      if (
        (!event.metaKey && !event.ctrlKey) ||
        event.altKey ||
        event.shiftKey ||
        event.repeat ||
        event.defaultPrevented ||
        event.isComposing
      )
        return;
      if (key !== "k" && key !== "j") return;
      if (key === "k" && document.querySelector("[data-workshop-runtime]"))
        return;
      event.preventDefault();
      onOpenChange(!isOpen);
    }
    const open = () => onOpenChange(true);
    window.addEventListener("foundry-open-quicksearch", open);
    document.addEventListener("keydown", keyboard);
    return () => {
      document.removeEventListener("keydown", keyboard);
      window.removeEventListener("foundry-open-quicksearch", open);
    };
  }, [isOpen, onOpenChange]);
  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      {isOpen && <Quicksearch onClose={() => onOpenChange(false)} />}
    </Dialog>
  );
}

function useSearchData(
  text: string,
  full: boolean,
  onlyTrashed: boolean,
  onlyFavorites: boolean,
) {
  const client = useFoundryLiteClient();
  const [debounced, setDebounced] = useState(text);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(text), 170);
    return () => window.clearTimeout(timer);
  }, [text]);
  const ready = text === debounced;
  const payload: QuicksearchRequest = {
    query: text,
    mode: full ? "full" : "jump",
    limit: full ? 200 : 24,
    onlyTrashed,
    onlyFavorites,
  };
  const search = useScreenQuery(
    ["quicksearch", payload],
    () => client.resources.items.quicksearch(payload),
    { enabled: ready },
  );
  const appResults =
    onlyTrashed || onlyFavorites ? [] : applicationMatches(text, full);
  const items = [
    ...appResults,
    ...(search.data?.items ?? []).map(toSearchItem),
  ];
  return { items, search, pending: !ready || search.isLoading };
}

function Quicksearch({ onClose }: { onClose: () => void }) {
  const client = useFoundryLiteClient();
  const navigate = useNavigate();
  const recent = useRecentVisits();
  const [text, setText] = useState("");
  const query = text.trim();
  const [tab, setTab] = useState<SearchTab | null>(null);
  const [filters, setFilters] = useState(initialFacets);
  const [focused, setFocused] = useState(-1);
  const [saving, setSaving] = useState<string | null>(null);
  const [showFilters, setShowFilters] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const full = tab !== null;
  const { items, search, pending } = useSearchData(
    query,
    full,
    filters.onlyTrashed,
    filters.onlyFavorites,
  );
  const filtered = refine(items, filters);
  const groups = groupItems(filtered);
  const visibleTabs = tabs.filter((t) => groups[t].length);
  const rows = !tab
    ? quickItems(filtered, recent, query)
    : tab === "top"
      ? visibleTabs.flatMap((t) => groups[t].slice(0, 5))
      : groups[tab];
  const chosen = rows[focused];
  const facetSource =
    tab && tab !== "top"
      ? items.filter((item) => item.category === tab)
      : items;
  const hasLimits = search.data?.isLimited ?? false;
  const activeId = chosen?.id;

  useEffect(() => {
    list.current
      ?.querySelector("[data-active-result=yes]")
      ?.scrollIntoView({ block: "nearest" });
  }, [activeId]);

  function selectTab(next: SearchTab | null) {
    setTab(next);
    setFocused(-1);
    setFilters({
      ...initialFacets,
      onlyFavorites: filters.onlyFavorites,
      onlyTrashed: filters.onlyTrashed,
    });
    if (!next) setFilters(initialFacets);
    list.current?.scrollTo({ top: 0 });
    input.current?.focus();
  }
  function open(item: SearchItem) {
    onClose();
    navigate(item.route);
  }
  async function favorite(item: SearchItem) {
    if (!item.rid || saving) return;
    setSaving(item.rid);
    try {
      const key = {
        idempotencyKey: idempotencyKey("quick-favorite", item.rid),
      };
      if (item.isFavorite)
        await client.resources.favorites.delete(item.rid, key);
      else await client.resources.favorites.set(item.rid, key);
      notifyFavorites();
      await search.reload();
    } catch {
      toast.error("즐겨찾기를 변경하지 못했습니다.");
    } finally {
      setSaving(null);
    }
  }
  function row(item: SearchItem) {
    return (
      <ResultRow
        key={item.id}
        item={item}
        query={query}
        compact={!full}
        selected={item.id === activeId}
        onOpen={() => open(item)}
        onFocus={() => setFocused(rows.findIndex((r) => r.id === item.id))}
        onFavorite={() => void favorite(item)}
        isSaving={!!saving}
      />
    );
  }
  return (
    <DialogContent
      showCloseButton={false}
      className={cn(
        "flex max-h-[88dvh] w-[min(94vw,960px)] flex-col gap-0 overflow-hidden rounded-md border-[#454d56] bg-[#242b33] p-0 text-[#edf2f7] shadow-2xl [color-scheme:dark]",
        full
          ? "h-[min(80dvh,700px)] sm:max-w-[960px]"
          : "top-[15vh] translate-y-0 sm:max-w-[800px]",
      )}
    >
      <DialogTitle className="sr-only">Quicksearch</DialogTitle>
      <DialogDescription className="sr-only">
        제목으로 바로 이동하거나 Enter로 전체 결과를 엽니다.
      </DialogDescription>
      <div className="flex h-12 shrink-0 items-center gap-2.5 border-b border-[#404852] bg-[#1d232a] px-3">
        {full ? (
          <button
            type="button"
            aria-label="빠른 검색으로"
            className="rounded p-1 hover:bg-white/10"
            onClick={() => selectTab(null)}
          >
            <ArrowLeft size={18} />
          </button>
        ) : (
          <Search size={18} />
        )}
        <input
          ref={input}
          autoFocus
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls="quicksearch-results"
          aria-label="리소스 및 화면 검색"
          maxLength={256}
          className="h-full min-w-0 flex-1 bg-transparent text-sm text-white placeholder:text-slate-400 focus:outline-none"
          placeholder={
            full
              ? "앱, 객체, 컬럼, 설명, 파일에서 검색"
              : "앱, 객체, 데이터셋, 파일로 바로 이동"
          }
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setFocused(-1);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              const n = rows.length;
              if (!n) return;
              setFocused((index) =>
                event.key === "ArrowDown"
                  ? (index + 1) % n
                  : index <= 0
                    ? n - 1
                    : index - 1,
              );
            } else if (event.key === "Enter") {
              event.preventDefault();
              if (chosen) open(chosen);
              else if (!full) selectTab("top");
              else if (rows.length && !pending) open(rows[0]);
            }
          }}
        />
        {!!text && (
          <button
            className="rounded p-1 text-xs text-slate-300 hover:bg-white/10"
            onClick={() => {
              setText("");
              setFocused(-1);
              input.current?.focus();
            }}
          >
            지우기
          </button>
        )}
        <button
          type="button"
          aria-label="검색 닫기"
          className="rounded p-1 hover:bg-white/10"
          onClick={onClose}
        >
          <X size={17} />
        </button>
      </div>
      {!full && (
        <button
          type="button"
          onClick={() => selectTab("top")}
          className={cn(
            "flex h-9 shrink-0 items-center gap-2 truncate border-b border-[#414951] px-3 text-[13px] text-[#a9d3fc] hover:bg-[#334453]",
            focused === -1 && "bg-[#2a4159] shadow-[inset_0_0_0_1px_#589be4]",
          )}
        >
          <Search size={14} className="shrink-0" />
          <span className="truncate">
            {query ? "‘" + query + "’ 전체 결과 보기" : "모든 검색 결과 보기"}
          </span>
          <CornerDownLeft size={14} className="ml-auto shrink-0" />
        </button>
      )}
      <div className="flex min-h-10 shrink-0 items-center gap-1.5 overflow-x-auto border-b border-[#404852] bg-[#222932] px-3 py-1.5">
        {!full && (
          <span className="mr-1 shrink-0 text-[11px] font-semibold text-slate-400">
            바로 이동
          </span>
        )}
        {(["top", ...tabs] as const).map((t) => (
          <button
            type="button"
            key={t}
            aria-pressed={tab === t}
            onClick={() => selectTab(t)}
            className="flex shrink-0 items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-xs font-medium hover:bg-white/20 aria-pressed:bg-[#e3ebf4] aria-pressed:text-[#1e2832]"
          >
            {t === "top" ? "전체" : categories[t].label}
            {full && !pending && t !== "top" && (
              <span className="text-[10px] font-semibold opacity-80">
                {groups[t].length}
              </span>
            )}
          </button>
        ))}
        {full && (
          <button
            aria-label="검색 필터"
            onClick={() => setShowFilters(!showFilters)}
            className="ml-auto p-1 md:hidden"
          >
            <SlidersHorizontal size={14} />
          </button>
        )}
        {pending && (
          <span className="ml-auto shrink-0 text-[11px] text-slate-400">
            조회 중…
          </span>
        )}
      </div>
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        {full && (
          <aside
            className={cn(
              "max-h-52 shrink-0 overflow-y-auto border-r border-[#414852] bg-[#1d232a] md:block md:max-h-none md:w-48",
              !showFilters && "hidden",
            )}
          >
            <SearchFacets
              items={facetSource}
              filters={filters}
              onChange={(next) => {
                setFilters(next);
                setFocused(-1);
              }}
            />
          </aside>
        )}
        <div
          id="quicksearch-results"
          ref={list}
          className="min-h-0 min-w-0 flex-1 overflow-auto"
        >
          {search.error && (
            <div role="alert" className="flex gap-2 bg-[#523a39] p-3 text-xs">
              서버 검색을 완료하지 못했습니다. {search.error.requestId}
              <button
                className="underline"
                onClick={() => void search.reload()}
              >
                재시도
              </button>
            </div>
          )}
          {full && hasLimits && (
            <p className="bg-[#343c45] p-2 text-xs text-slate-200">
              일부 결과만 표시합니다. 더 구체적인 검색어로 좁혀 보세요.
            </p>
          )}
          {!rows.length && !pending && !search.error && (
            <p className="p-8 text-center text-sm text-slate-300">
              검색 결과가 없습니다. 다른 검색어나 필터를 사용해 보세요.
            </p>
          )}
          {tab === "top" ? (
            <div className="grid gap-2 p-2 lg:grid-cols-2">
              {visibleTabs.map((t) => (
                <section
                  key={t}
                  className="min-w-0 overflow-hidden rounded border border-[#414852]"
                >
                  <CategoryHeading
                    tab={t}
                    count={groups[t].length}
                    onSelect={() => selectTab(t)}
                  />
                  {groups[t].slice(0, 5).map(row)}
                  {groups[t].length > 5 && (
                    <button
                      className="w-full bg-[#20262d] py-2 text-xs text-[#94c8ff]"
                      onClick={() => selectTab(t)}
                    >
                      {categories[t].label} 전체 보기
                    </button>
                  )}
                </section>
              ))}
            </div>
          ) : (
            rows.map(row)
          )}
        </div>
      </div>
      <div className="flex h-8 shrink-0 items-center gap-3 border-t border-[#414852] bg-[#1d232a] px-3 text-[11px] text-[#b2bdc8]">
        <span>↑ ↓ 이동</span>
        <span>↵ {chosen || full ? "선택" : "전체 보기"}</span>
        <span>Esc 닫기</span>
        <span className="ml-auto hidden sm:inline">
          {full
            ? "접근할 수 있는 항목만 검색합니다"
            : "최근 방문과 즐겨찾기 우선"}
        </span>
      </div>
    </DialogContent>
  );
}

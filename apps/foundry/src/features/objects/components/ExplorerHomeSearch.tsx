import type { OntologyCatalogObject } from "@foundry-lite/sdk";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { useId, useMemo, useState } from "react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { matchExplorerTypes, type TypeGroup } from "../lib/explorer-home";

export type Scope = { id: string; custom: string[] };
type ScopeProps = {
  objects: OntologyCatalogObject[];
  groups: TypeGroup[];
  scope: Scope;
  name: string;
  choose: (scope: Scope) => void;
};
function SearchScope({ objects, groups, scope, name, choose }: ScopeProps) {
  const [open, show] = useState(false);
  const [list, select] = useState<string[]>([]);
  const [filter, search] = useState("");
  const shown = objects.filter((t) =>
    [t.apiName, t.displayName].some((v) =>
      v.toLowerCase().includes(filter.trim().toLowerCase()),
    ),
  );
  function apply(next: Scope) {
    choose(next);
    show(false);
  }
  return (
    <Popover
      open={open}
      onOpenChange={(value) => {
        show(value);
        if (value) {
          select(scope.custom);
          search("");
        }
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={"검색 범위 " + name}
          className="inline-flex max-w-[42%] items-center gap-2 border-r bg-slate-100 px-3 text-xs hover:bg-slate-200"
        >
          <span className="truncate">{name}</span>
          <ChevronDown className="size-3 shrink-0" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="max-h-[76dvh] w-80 max-w-[88vw] space-y-2 overflow-y-auto p-3 text-xs"
      >
        <h3 className="font-semibold">검색 범위 선택</h3>
        <div className="max-h-40 overflow-auto">
          {groups.map((g) => (
            <button
              key={g.id}
              type="button"
              aria-pressed={scope.id === g.id}
              disabled={!g.types.length}
              className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left hover:bg-muted aria-pressed:bg-blue-50 disabled:opacity-50"
              onClick={() => apply({ id: g.id, custom: [] })}
            >
              <span className="min-w-0 flex-1 truncate">
                {g.id === "all"
                  ? "전체"
                  : g.project
                    ? g.project + " / " + g.name
                    : g.name}
              </span>
              <span>{g.types.length}</span>
              {scope.id === g.id ? <Check size={12} /> : null}
            </button>
          ))}
        </div>
        <div className="border-t pt-2 font-medium">
          객체 타입 직접 선택 ({list.length})
        </div>
        <input
          className="w-full rounded border p-2"
          placeholder="타입 이름 검색"
          aria-label="검색 범위 내 타입 찾기"
          value={filter}
          onChange={(e) => search(e.target.value)}
        />
        <div className="max-h-44 overflow-auto">
          {shown.map((t) => (
            <label
              key={t.apiName}
              className="flex items-center gap-2 rounded px-2 py-1.5 hover:bg-muted"
            >
              <input
                type="checkbox"
                checked={list.includes(t.apiName)}
                onChange={(e) =>
                  select(
                    e.target.checked
                      ? [...list, t.apiName]
                      : list.filter((x) => x !== t.apiName),
                  )
                }
              />
              <span className="truncate">{t.displayName}</span>
            </label>
          ))}
          {!shown.length && (
            <div className="p-2 text-muted-foreground">
              일치하는 타입이 없습니다.
            </div>
          )}
        </div>
        <button
          type="button"
          className="w-full rounded bg-primary px-3 py-2 text-primary-foreground disabled:opacity-50"
          disabled={!list.length}
          onClick={() => apply({ id: "custom", custom: list })}
        >
          선택한 타입에서 검색
        </button>
      </PopoverContent>
    </Popover>
  );
}

type SearchProps = ScopeProps & {
  visible: OntologyCatalogObject[];
  query: string;
  submit: (query: string) => void;
  preview: (name: string) => void;
};
export function HomeSearch({
  visible,
  query,
  submit,
  preview,
  ...scope
}: SearchProps) {
  const [value, write] = useState(query);
  const [index, highlight] = useState(0);
  const [isOpen, show] = useState(false);
  const id = useId();
  const text = value.trim();
  const hits = useMemo(
    () => (text ? matchExplorerTypes(visible, text).slice(0, 6) : []),
    [visible, text],
  );
  const active = Math.min(index, hits.length);
  const opened = isOpen && !!text;
  function pick(i: number) {
    show(false);
    if (i === 0) submit(text);
    else if (hits[i - 1]) preview(hits[i - 1].object.apiName);
  }
  return (
    <div className="relative flex h-11 min-w-0 rounded border border-slate-300 bg-white shadow-xs focus-within:ring-1 focus-within:ring-primary">
      <SearchScope {...scope} />
      <div className="flex min-w-0 flex-1 items-center gap-2 px-2.5">
        <Search className="size-4 shrink-0 text-muted-foreground" />
        <input
          role="combobox"
          aria-label="객체와 속성 검색"
          aria-expanded={opened}
          aria-autocomplete="list"
          aria-controls={opened ? id : undefined}
          aria-activedescendant={opened ? id + active : undefined}
          className="min-w-0 flex-1 bg-transparent text-[13px] outline-none"
          value={value}
          placeholder="객체와 속성, 저장한 목록 검색…"
          maxLength={256}
          onChange={(e) => {
            write(e.target.value);
            highlight(0);
            show(true);
            if (!e.target.value.trim()) submit("");
          }}
          onFocus={() => show(true)}
          onBlur={() => show(false)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Escape") show(false);
            if (e.key === "Enter") {
              e.preventDefault();
              pick(opened ? active : 0);
            }
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              show(true);
              highlight(
                (active + (e.key === "ArrowDown" ? 1 : hits.length)) %
                  (hits.length + 1),
              );
            }
          }}
        />
        {(value || query) && (
          <button
            aria-label="검색 지우기"
            type="button"
            onClick={() => {
              write("");
              submit("");
              show(false);
            }}
          >
            <X size={15} />
          </button>
        )}
      </div>
      <button
        type="button"
        disabled={!text}
        onClick={() => pick(0)}
        className="border-l px-3 text-xs font-medium text-primary hover:bg-accent disabled:text-muted-foreground"
      >
        검색
      </button>
      {opened ? (
        <div
          role="listbox"
          id={id}
          className="absolute top-full right-0 left-0 z-20 mt-1 max-h-72 overflow-auto rounded-sm border bg-white py-1 text-xs shadow-lg"
        >
          {[null, ...hits].map((t, i) => (
            <button
              key={t?.object.apiName ?? ""}
              role="option"
              type="button"
              id={id + i}
              aria-selected={active === i}
              className="flex w-full items-center gap-2 px-3 py-2.5 text-left hover:bg-slate-50 aria-selected:bg-blue-50"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(i)}
            >
              <span className="min-w-0 flex-1 truncate">
                {t ? t.object.displayName : "‘" + text + "’ 검색"}
              </span>
              <span className="max-w-[55%] truncate text-muted-foreground">
                {t
                  ? t.matched.length
                    ? "속성 · " + t.matched.join(", ")
                    : "객체 타입 미리보기"
                  : "모든 결과 ↵"}
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

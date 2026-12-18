import { ChevronRight, Clock, Star } from "lucide-react";
import type { QuicksearchCategory } from "@foundry-lite/sdk";
import { cn } from "@/lib/utils";

import {
  categories,
  kindNames,
  type Refinements,
  type SearchItem,
} from "./quicksearch-model";

function Highlight({ text, query }: { text: string; query: string }) {
  const i = query ? text.toLowerCase().indexOf(query.toLowerCase()) : -1;
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <mark className="rounded-[2px] bg-[#cc9b32]/25 text-[#ffce6a]">
        {text.slice(i, i + query.length)}
      </mark>
      {text.slice(i + query.length)}
    </>
  );
}

export function ResultRow({
  item,
  query,
  compact,
  selected,
  onOpen,
  onFocus,
  onFavorite,
  isSaving,
}: {
  item: SearchItem;
  query: string;
  compact: boolean;
  selected: boolean;
  onOpen: () => void;
  onFocus: () => void;
  onFavorite: () => void;
  isSaving: boolean;
}) {
  const category = categories[item.category];
  const detail = [
    item.projectName,
    item.kind === "object" ? item.ref + " · " + item.objectId : undefined,
    item.matchedColumns?.length
      ? "컬럼 " + item.matchedColumns.join(", ")
      : undefined,
    item.description,
  ]
    .filter(Boolean)
    .join(" / ");
  const path =
    item.title !== item.ref &&
    item.kind !== "application" &&
    item.kind !== "project"
      ? item.ref
      : "";
  const when = item.updatedAt ? item.updatedAt.slice(0, 10) : "";
  return (
    <div
      className={cn(
        "group flex min-w-0 items-center gap-1 border-b border-[#3a414b]/60 px-2",
        selected
          ? "bg-[#304b65] shadow-[inset_3px_0_#6db5ff]"
          : "hover:bg-[#303943]",
      )}
      data-active-result={selected ? "yes" : "no"}
    >
      <button
        type="button"
        aria-label={item.title + " 열기"}
        className={cn(
          "flex min-w-0 flex-1 items-center gap-2.5 rounded-sm px-1 text-left focus-visible:outline-2 focus-visible:outline-[#8abbff]",
          compact ? "py-2" : "py-3",
        )}
        onFocus={onFocus}
        onClick={onOpen}
      >
        <item.icon
          size={16}
          className={cn("shrink-0", iconColors[item.category])}
        />
        <span
          className={cn("min-w-0 flex-1", compact && "flex items-center gap-2")}
        >
          <span className="flex min-w-0 items-center gap-1.5">
            <span
              className={cn(
                "truncate text-[13px] font-semibold",
                compact ? "text-white" : "text-[#92c7ff]",
              )}
            >
              <Highlight text={item.title} query={query} />
            </span>
            {item.isRecent && (
              <Clock size={12} className="shrink-0 text-slate-400" />
            )}
            {!compact && when && (
              <span className="shrink-0 text-[10px] text-slate-400">
                {when}
              </span>
            )}
          </span>
          <span
            className={cn(
              "block truncate text-[11.5px] text-[#bac5cf]",
              !compact && "mt-0.5",
            )}
          >
            <Highlight
              text={
                compact
                  ? item.projectName ||
                    path ||
                    kindNames[item.kind] ||
                    item.kind
                  : detail || path || kindNames[item.kind] || item.kind
              }
              query={query}
            />
          </span>
          {!compact && !!item.tags?.length && (
            <span className="mt-1 flex gap-1">
              {item.tags.slice(0, 4).map((tag, i) => (
                <span
                  key={i}
                  className="rounded-sm bg-[#3c4650] px-1.5 text-[10px] text-slate-200"
                >
                  <Highlight text={tag} query={query} />
                </span>
              ))}
            </span>
          )}
        </span>
        <span className="shrink-0 rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-[#d8e2ec]">
          {compact ? category.label : (kindNames[item.kind] ?? item.kind)}
        </span>
      </button>
      {item.rid && !item.isTrashed && (
        <button
          type="button"
          disabled={isSaving}
          onClick={onFavorite}
          aria-label={
            item.title + " 즐겨찾기 " + (item.isFavorite ? "해제" : "추가")
          }
          className="shrink-0 rounded p-1 hover:bg-white/10"
        >
          <Star
            size={14}
            className={
              item.isFavorite
                ? "fill-amber-300 text-amber-300"
                : "text-slate-400"
            }
          />
        </button>
      )}
    </div>
  );
}
const iconColors: Record<QuicksearchCategory, string> = {
  apps: "text-[#6cafef]",
  objects: "text-[#ae9df8]",
  files: "text-[#f3ba56]",
  datasets: "text-[#66cbb8]",
};

export function CategoryHeading({
  tab,
  count,
  onSelect,
}: {
  tab: QuicksearchCategory;
  count: number;
  onSelect: () => void;
}) {
  const UiIcon = categories[tab].icon;
  return (
    <button
      type="button"
      onClick={onSelect}
      className="flex w-full items-center gap-2 bg-[#1d232a] px-3 py-2 text-[12px] font-semibold hover:bg-[#323a44]"
    >
      <UiIcon size={14} className={iconColors[tab]} />
      {categories[tab].label}
      <span className="text-slate-400">{count}</span>
      <ChevronRight size={14} className="ml-auto text-slate-400" />
    </button>
  );
}

function FieldFilter({
  label,
  value,
  choices,
  onChange,
}: {
  label: string;
  value: string;
  choices: Map<string, string>;
  onChange: (value: string) => void;
}) {
  if (!value && !choices.size) return null;
  return (
    <label className="block space-y-1.5">
      <span className="block text-[11px] font-medium text-[#afbac5]">
        {label}
      </span>
      <select
        aria-label={label}
        className="w-full rounded border border-[#424d59] bg-[#252c34] px-2 py-1.5 text-xs text-[#eef3f8]"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">전체</option>
        {value && !choices.has(value) && (
          <option value={value}>선택한 {label}</option>
        )}
        {[...choices].map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}

export function SearchFacets({
  items,
  filters,
  onChange,
}: {
  items: SearchItem[];
  filters: Refinements;
  onChange: (filters: Refinements) => void;
}) {
  const kinds = new Map(
    items.map((item) => [item.kind, kindNames[item.kind] ?? item.kind]),
  );
  const projects = new Map(
    items.flatMap((item) =>
      item.projectId
        ? [[item.projectId, item.projectName ?? item.projectId] as const]
        : [],
    ),
  );
  const owners = new Map(
    items.flatMap((item) =>
      item.creator ? [[item.creator, item.creator] as const] : [],
    ),
  );
  const tags = new Map(
    items.flatMap((item) => item.tags?.map((tag) => [tag, tag] as const) ?? []),
  );
  return (
    <div className="space-y-4 p-3 text-xs text-slate-200">
      <div className="flex items-center justify-between">
        <strong>필터</strong>
        <button
          type="button"
          className="text-[#91c2fa] hover:underline"
          onClick={() =>
            onChange({
              kind: "",
              owner: "",
              tag: "",
              project: "",
              onlyFavorites: false,
              onlyTrashed: false,
            })
          }
        >
          초기화
        </button>
      </div>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={filters.onlyFavorites}
          onChange={(e) =>
            onChange({
              ...filters,
              onlyFavorites: e.target.checked,
              onlyTrashed: false,
            })
          }
        />
        <Star size={12} className="text-amber-300" />
        즐겨찾기만
      </label>
      <FieldFilter
        label="유형"
        value={filters.kind}
        choices={kinds}
        onChange={(kind) => onChange({ ...filters, kind })}
      />
      <FieldFilter
        label="프로젝트"
        value={filters.project}
        choices={projects}
        onChange={(project) => onChange({ ...filters, project })}
      />
      <FieldFilter
        label="작성자"
        value={filters.owner}
        choices={owners}
        onChange={(owner) => onChange({ ...filters, owner })}
      />
      <FieldFilter
        label="태그"
        value={filters.tag}
        choices={tags}
        onChange={(tag) => onChange({ ...filters, tag })}
      />
      <label className="flex items-center gap-2 border-t border-slate-600 pt-3">
        <input
          type="checkbox"
          checked={filters.onlyTrashed}
          onChange={(e) =>
            onChange({
              kind: "",
              owner: "",
              tag: "",
              project: "",
              onlyFavorites: false,
              onlyTrashed: e.target.checked,
            })
          }
        />
        휴지통에서 찾기
      </label>
    </div>
  );
}

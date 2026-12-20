import { useMemo, useState } from "react";
import { Link } from "react-router";
import {
  Briefcase,
  ChevronDown,
  Database,
  Files,
  FolderClosed,
  ListFilter,
  Pin,
  Plus,
  RefreshCw,
  Search,
  Star,
  Users,
  UserRound,
  X,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { NewResourceMenu } from "./NewResourceMenu";
import {
  display,
  type FileItem,
  matches,
  projectOf,
  ResourceTable,
  typeOf,
} from "./ResourceTable";
import {
  isPersonal,
  isPinned,
  tagsOf,
  type FilesScope,
  type ResourceBrowserState,
} from "./use-resource-browser";

const TABS: [FilesScope, string, LucideIcon][] = [
  ["all", "전체 파일", Files],
  ["projects", "프로젝트", Briefcase],
  ["your", "내 파일", UserRound],
  ["shared", "공유받은 파일", Users],
  ["data", "데이터 카탈로그", Database],
];
export function FilesTabs({ scope }: { scope: FilesScope }) {
  return (
    <nav
      aria-label="파일 탐색"
      className="flex h-9 shrink-0 items-stretch gap-1 overflow-x-auto border-b bg-white px-2"
    >
      {TABS.map(([id, label, Icon]) => (
        <Link
          key={id}
          aria-current={scope === id ? "page" : undefined}
          className={cn(
            "inline-flex shrink-0 items-center gap-1.5 border-b-2 border-transparent px-3 text-[12px] text-slate-700 hover:bg-slate-50",
            scope === id &&
              "border-blue-600 bg-blue-50/50 font-semibold text-blue-700",
          )}
          to={id === "all" ? "/projects" : "/projects?scope=" + id}
        >
          <Icon className="size-3.5" />
          {label}
        </Link>
      ))}
    </nav>
  );
}

const QUICK: [string, string, LucideIcon, string][] = [
  ["projects", "프로젝트", Briefcase, "팀이 함께 쓰는 작업 공간을 찾습니다."],
  [
    "folders",
    "폴더",
    FolderClosed,
    "접근 가능한 프로젝트의 폴더를 모아 봅니다.",
  ],
  ["pinned", "고정 항목", Pin, "팀이 중요 표시한 파일과 폴더를 찾습니다."],
];
function QuickFilters({
  active,
  toggle,
}: {
  active: string;
  toggle: (key: string) => void;
}) {
  const [open, setOpen] = useState(true);
  return (
    <section className="shrink-0 space-y-1.5">
      <div className="flex items-center justify-between text-[11px]">
        <h2 className="font-semibold text-slate-600">빠른 필터</h2>
        <button
          className="text-primary hover:underline"
          type="button"
          onClick={() => setOpen(!open)}
        >
          {open ? "숨기기" : "표시"}
        </button>
      </div>
      {open && (
        <div className="grid grid-cols-3 gap-2">
          {QUICK.map(([id, label, Icon, info]) => (
            <button
              key={id}
              type="button"
              aria-pressed={active === id}
              className={cn(
                "flex items-start gap-1.5 rounded-[3px] border bg-white p-2.5 text-left text-xs shadow-xs hover:border-slate-400",
                active === id && "border-blue-500 bg-blue-50",
              )}
              onClick={() => toggle(active === id ? "" : id)}
            >
              <Icon
                className={cn(
                  "mt-px size-3.5 shrink-0",
                  id === "folders"
                    ? "fill-amber-200 text-amber-700"
                    : id === "pinned"
                      ? "text-violet-600"
                      : "text-slate-600",
                )}
              />
              <div className="min-w-0 flex-1">
                <b className="block font-semibold">{label}</b>
                <p className="mt-1 hidden text-[11px] text-muted-foreground md:block">
                  {info}
                </p>
              </div>
              <span className="hidden text-[11px] text-primary sm:inline">
                {active === id ? "해제" : "적용"}
              </span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

function counts(values: string[]) {
  const map = new Map<string, number>();
  for (const value of values) map.set(value, (map.get(value) ?? 0) + 1);
  return [...map.entries()].sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
  );
}
function Facets({
  label,
  entries,
  active,
  set,
  names,
}: {
  label: string;
  entries: [string, number][];
  active: string[];
  set: (keys: string[]) => void;
  names?: Map<string, string>;
}) {
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(false);
  const shown = entries.filter(([key]) =>
    (names?.get(key) ?? key).toLowerCase().includes(query.trim().toLowerCase()),
  );
  if (!entries.length) return null;
  return (
    <details open className="border-t px-1 py-2 text-[11.5px]">
      <summary className="mb-1.5 flex cursor-pointer list-none items-center justify-between font-semibold">
        {label}
        <ChevronDown className="size-3" />
      </summary>
      {entries.length > 4 && (
        <input
          aria-label={label + " 필터 검색"}
          value={query}
          className="mb-1 h-6 w-full rounded-sm border bg-white px-1.5 text-[11px]"
          placeholder={label + " 검색…"}
          onChange={(e) => setQuery(e.target.value)}
        />
      )}
      {shown.slice(0, all ? undefined : 6).map(([id, n]) => (
        <label
          key={id}
          className="flex cursor-pointer items-center gap-1.5 rounded-sm py-[5px] hover:bg-muted"
        >
          <input
            type="checkbox"
            checked={active.includes(id)}
            onChange={(e) =>
              set(
                e.target.checked
                  ? [...active, id]
                  : active.filter((x) => x !== id),
              )
            }
          />
          <span className="truncate">{names?.get(id) ?? id}</span>
          <span className="ml-auto tabular-nums text-muted-foreground">
            {n}
          </span>
        </label>
      ))}
      {shown.length > 6 && (
        <button
          type="button"
          onClick={() => setAll(!all)}
          className="text-primary"
        >
          {all ? "접기" : "모두 보기 (" + shown.length + ")"}
        </button>
      )}
    </details>
  );
}

function scopeItems(browser: ResourceBrowserState, scope: FilesScope) {
  const { snapshot, user } = browser;
  const items: FileItem[] = [];
  const projects = snapshot.projects.filter((p) => {
    if (scope === "your") return isPersonal(p, user);
    if (scope === "shared")
      return p.createdByUserId !== user && p.role !== "discoverer";
    return true;
  });
  const allowed = new Set(projects.map((p) => p.id));
  if (scope !== "data")
    items.push(
      ...projects.map((project) => ({ type: "project" as const, project })),
    );
  if (scope === "projects") return items;
  if (scope !== "data")
    for (const folder of snapshot.folders)
      if (folder.status === "active" && allowed.has(folder.projectId))
        items.push({ type: "folder", folder });
  for (const row of browser.allRows) {
    if (row.isTrashed || !row.projectId || !allowed.has(row.projectId))
      continue;
    if (
      scope === "data" &&
      row.kind !== "dataset" &&
      row.kind !== "dataset_link" &&
      row.kind !== "source" &&
      row.kind !== "ontology"
    )
      continue;
    items.push({ type: "resource", row });
  }
  if (scope === "all" || scope === "data")
    for (const row of browser.workspace.rows)
      items.push({ type: "resource", row });
  return items;
}

interface LandingProps {
  browser: ResourceBrowserState;
  scope: FilesScope;
  onCreate: () => void;
  onPersonal: () => void;
  onSelect: (item: FileItem) => void;
  onOpen: (item: FileItem) => void;
  selected: string | null;
}
export function FilesLanding({
  browser,
  scope,
  onCreate,
  onPersonal,
  selected,
  onSelect,
  onOpen,
}: LandingProps) {
  const [keyword, search] = useState("");
  const [quick, setQuick] = useState("");
  const [kinds, changeKinds] = useState<string[]>([]);
  const [projects, changeProjects] = useState<string[]>([]);
  const [tags, changeTags] = useState<string[]>([]);
  const [onlyFavorites, favorites] = useState(false);
  const [filters, toggle] = useState(() => window.innerWidth >= 800);
  const active =
    kinds.length +
    projects.length +
    tags.length +
    Number(onlyFavorites) +
    Number(!!quick);
  const entries = scopeItems(browser, scope);
  const names = new Map(browser.projects.map((p) => [p.id, p.displayName]));
  const scoped = entries.filter(
    (item) =>
      matches(item, keyword) &&
      (!quick ||
        (quick === "projects" && item.type === "project") ||
        (quick === "folders" && item.type === "folder") ||
        (quick === "pinned" && isPinned(display(item)))),
  );
  const visible = scoped.filter(
    (item) =>
      (!kinds.length || kinds.includes(typeOf(item))) &&
      (!projects.length || projects.includes(projectOf(item) ?? "")) &&
      (!tags.length || tagsOf(display(item)).some((t) => tags.includes(t))) &&
      (!onlyFavorites || (item.type === "resource" && item.row.isFavorite)),
  );
  const types = useMemo(
    () => [
      ...new Set(
        browser.workspace.rows.flatMap((r) =>
          r.kind === "object_type" && r.ontologyApiName
            ? [r.ontologyApiName]
            : [],
        ),
      ),
    ],
    [browser.workspace.rows],
  );
  const clear = () => {
    changeKinds([]);
    changeProjects([]);
    changeTags([]);
    setQuick("");
    favorites(false);
  };
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2.5 bg-[#f5f7f9] p-3 pt-2">
      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
        <Files className="size-4 text-slate-500" />
        <h1 className="text-[13px] font-semibold">
          {TABS.find((t) => t[0] === scope)?.[1]}
        </h1>
        <span className="text-[11px] tabular-nums text-muted-foreground">
          {visible.length}개
        </span>
        <div className="flex-1" />
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label="새로고침"
          className="h-7 px-2"
          onClick={() => void browser.reloadAll()}
        >
          <RefreshCw
            className={cn(
              "size-3.5",
              (browser.query.isRefreshing || browser.workspace.busy) &&
                "animate-spin",
            )}
          />
        </Button>
        {scope === "all" && (
          <NewResourceMenu
            objectTypeApiNames={types}
            onCreated={() => void browser.reloadAll()}
            onCreateProject={onCreate}
          />
        )}
        <Button
          type="button"
          size="sm"
          className="h-7 gap-1 rounded-[3px] bg-emerald-700 px-2.5 text-xs text-white hover:bg-emerald-800"
          onClick={onCreate}
        >
          <Plus className="size-3.5" />새 프로젝트
        </Button>
      </div>
      {scope === "all" && <QuickFilters active={quick} toggle={setQuick} />}
      <div className="flex shrink-0 items-center gap-2">
        <label className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-full border bg-white px-3 shadow-xs focus-within:border-primary">
          <Search className="size-3.5 shrink-0 text-muted-foreground" />
          <input
            className="min-w-0 flex-1 text-xs outline-none"
            placeholder="모든 프로젝트, 폴더, 파일 검색…"
            value={keyword}
            onChange={(e) => search(e.target.value)}
          />
          {keyword && (
            <button
              type="button"
              aria-label="검색어 지우기"
              onClick={() => search("")}
            >
              <X className="size-3.5" />
            </button>
          )}
        </label>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 gap-1.5 text-xs"
          aria-pressed={filters}
          onClick={() => toggle(!filters)}
        >
          <ListFilter className="size-3.5" />
          필터{active ? " (" + active + ")" : ""}
        </Button>
      </div>
      {browser.workspace.errors.length > 0 && (
        <p className="text-xs text-amber-800">
          {browser.workspace.errors.join(", ")} 목록에 접근하지 못했습니다. 현재
          볼 수 있는 항목만 표시합니다.
        </p>
      )}
      <div className="relative flex min-h-0 flex-1 gap-2.5">
        {filters && (
          <aside className="absolute inset-y-0 left-0 z-20 w-52 shrink-0 overflow-y-auto rounded-[3px] border bg-white p-2.5 shadow-md md:static md:w-48 md:shadow-none">
            <div className="flex items-center gap-1.5 pb-2 text-[12px] font-semibold">
              <ListFilter className="size-3.5" />
              필터 <span className="text-muted-foreground">{active}</span>
              <button
                className="ml-auto text-[11px] font-normal text-primary disabled:text-muted-foreground"
                disabled={!active}
                type="button"
                onClick={clear}
              >
                초기화
              </button>
            </div>
            <Facets
              label="유형"
              entries={counts(scoped.map(typeOf))}
              active={kinds}
              set={changeKinds}
            />
            <label className="flex items-center gap-1.5 border-t px-1 py-2.5 text-[11.5px]">
              <input
                type="checkbox"
                checked={onlyFavorites}
                onChange={(e) => favorites(e.target.checked)}
              />
              <Star className="size-3.5 text-amber-600" />
              즐겨찾기만
            </label>
            <Facets
              label="프로젝트"
              entries={counts(
                scoped.flatMap((item) => {
                  const id = projectOf(item);
                  return id ? [id] : [];
                }),
              )}
              active={projects}
              set={changeProjects}
              names={names}
            />
            <Facets
              label="태그"
              entries={counts(scoped.flatMap((item) => tagsOf(display(item))))}
              active={tags}
              set={changeTags}
            />
          </aside>
        )}
        {scope === "your" && !entries.length ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded border bg-white text-xs">
            <UserRound className="size-6 text-muted-foreground" />
            <h2 className="font-semibold">개인 파일 공간</h2>
            <p>내가 만든 파일을 정리할 공간을 만드세요.</p>
            <Button
              size="sm"
              onClick={onPersonal}
              disabled={browser.pendingRids.has("personal")}
            >
              내 파일 공간 만들기
            </Button>
          </div>
        ) : (
          <ResourceTable
            browser={browser}
            items={visible}
            showProject
            selected={selected}
            onSelect={onSelect}
            onOpen={onOpen}
          />
        )}
      </div>
    </div>
  );
}

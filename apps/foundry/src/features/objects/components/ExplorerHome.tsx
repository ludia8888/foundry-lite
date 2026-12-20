import type { OntologyCatalog, QuicksearchHit } from "@foundry-lite/sdk";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import {
  ArrowRight,
  ChevronRight,
  Layers,
  RefreshCw,
  Search,
} from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { ErrorState } from "@/components/shared/ErrorState";
import { useScreenQuery } from "@/lib/use-screen-query";
import { isDiscoverable, useDiscovery } from "../../ontology/lib/use-discovery";
import {
  explorerGroups,
  EXPLORER_LIMIT,
  matchExplorerTypes,
  matchSets,
} from "../lib/explorer-home";
import {
  SavedCards,
  TypeBlock,
  TypeCard,
  TypeGlyph,
  TypePreview,
  grid,
  type ExplorerContext,
} from "./ExplorerHomeCards";
import { FileEntry, matchFiles } from "./ExplorationMenu";
import { HomeSearch, type Scope } from "./ExplorerHomeSearch";

type HomeTab = "overview" | "objects" | "types" | "artifacts";
type HomeProps = {
  catalog: OntologyCatalog;
  savedOnly: boolean;
  onStart: (name: string, results: boolean) => void;
  reload: () => void;
};
const labels: Record<HomeTab, string> = {
  overview: "개요",
  objects: "객체",
  types: "객체 타입",
  artifacts: "저장 항목",
};
const tabs = Object.keys(labels) as HomeTab[];
const all: Scope = { id: "all", custom: [] };
function NavItem({
  selected,
  count,
  children,
  choose,
}: {
  selected: boolean;
  count?: number;
  children: ReactNode;
  choose: () => void;
}) {
  return (
    <button
      className="flex w-full min-w-0 items-center gap-1.5 rounded-sm px-2 py-1.5 text-left text-xs hover:bg-slate-200/60 aria-pressed:bg-[#dbe8f8] aria-pressed:text-blue-800"
      aria-pressed={selected}
      onClick={choose}
    >
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {count !== undefined ? (
        <span className="rounded-sm bg-slate-200 px-1.5 font-mono text-[11px] text-slate-600">
          {count}
        </span>
      ) : null}
    </button>
  );
}
function ResultsHeader({
  title,
  more,
  count,
}: {
  title: string;
  more?: () => void;
  count: number;
}) {
  return (
    <div className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold text-slate-600">
      <h2>{title}</h2>
      <span className="rounded-sm bg-slate-200 px-1.5 font-mono text-[11px] font-normal">
        {count}
      </span>
      {more ? (
        <button
          className="ml-auto inline-flex items-center gap-1 text-xs font-normal text-primary"
          onClick={more}
        >
          모두 보기
          <ArrowRight size={13} />
        </button>
      ) : null}
    </div>
  );
}
function Rows({
  hits,
  context,
}: {
  hits: QuicksearchHit[];
  context: ExplorerContext;
}) {
  return (
    <div className="divide-y rounded-sm border bg-card">
      {hits.map((hit) => (
        <Link
          key={hit.id}
          className="flex min-w-0 items-center gap-3 px-3 py-2.5 text-xs hover:bg-blue-50"
          to={
            "/objects?" +
            new URLSearchParams({
              objectType: hit.ref,
              objectId: hit.objectId!,
            }).toString()
          }
        >
          <TypeGlyph name={hit.ref} />
          <span className="min-w-0 flex-1">
            <strong className="block truncate font-medium">{hit.title}</strong>
            <span className="block truncate text-muted-foreground">
              {context.objects.find((t) => t.apiName === hit.ref)?.displayName}{" "}
              · {hit.objectId}
            </span>
          </span>
          <ChevronRight size={14} className="text-muted-foreground" />
        </Link>
      ))}
    </div>
  );
}
export function ExplorerHome({
  catalog,
  savedOnly,
  onStart,
  reload,
}: HomeProps) {
  const client = useFoundryLiteClient();
  const discovery = useDiscovery(catalog, undefined);
  const [scope, change] = useState<Scope>(all);
  const [query, search] = useState("");
  const [tab, setTab] = useState<HomeTab>(savedOnly ? "artifacts" : "overview");
  const [preview, show] = useState<string | null>(null);
  const [resultsMode, display] = useState(false);
  const [page, setPage] = useState(1);
  const [byType, filter] = useState("");
  const objects = useMemo(
    () => catalog.objectTypes.filter(isDiscoverable),
    [catalog],
  );
  const groups = useMemo(
    () => explorerGroups(objects, discovery.home),
    [objects, discovery.home],
  );
  const custom = scope.id === "custom";
  const selected = groups.find((g) => g.id === scope.id);
  const requested = useMemo(
    () => new Set(custom ? scope.custom : (selected?.types ?? [])),
    [custom, scope.custom, selected],
  );
  const visible = useMemo(
    () => objects.filter((t) => requested.has(t.apiName)),
    [objects, requested],
  );
  const allowed = new Set(visible.map((t) => t.apiName));
  const item = objects.find((t) => t.apiName === preview);
  const files = useScreenQuery(
    ["explorer-files", catalog.ontologyVersionId],
    () => client.explorations.list(),
  );
  const sets = useScreenQuery(
    ["object-set-summaries", catalog.ontologyVersionId],
    () => client.objectSets.summaries(),
  );
  const names = visible.slice(0, EXPLORER_LIMIT).map((t) => t.apiName);
  const searchRows = useScreenQuery(
    ["explorer-home", catalog.ontologyVersionId, query, names],
    () =>
      client.resources.items.quicksearch({
        mode: "full",
        objectTypes: names,
        query,
        limit: 200,
      }),
    { enabled: !!query && !!names.length },
  );
  const hits = (searchRows.data?.items ?? []).filter(
    (r) => r.kind === "object" && r.objectId && allowed.has(r.ref),
  );
  const rows = byType ? hits.filter((h) => h.ref === byType) : hits;
  const matches = matchExplorerTypes(visible, query);
  const artifacts = matchSets(sets.data?.items ?? [], allowed, query);
  const saved = matchFiles(files.data?.items ?? [], query, allowed);
  const counts = {
    overview: 0,
    objects: hits.length,
    types: matches.length,
    artifacts: artifacts.length + saved.length,
  };
  const isOverview = tab === "overview";
  const groupName = custom
    ? "직접 선택 " + visible.length
    : scope.id === "all"
      ? "전체"
      : (selected?.name ?? "사용할 수 없는 그룹");
  const context: ExplorerContext = {
    objects,
    links: catalog.linkTypes,
    groups,
    discovery,
    onOpen: (name) => onStart(name, resultsMode),
    onPreview: show,
    onGroup: (id) => select({ id, custom: [] }),
  };
  const sectionSize = 12;
  function changeTab(next: HomeTab) {
    setTab(next);
    filter("");
  }
  function select(next: Scope) {
    change(next);
    setPage(1);
    changeTab("overview");
  }
  function submit(text: string) {
    search(text);
    setPage(1);
    changeTab("overview");
  }
  const blocks = groups.filter((g) =>
    scope.id === "all" ? g.types.length || g.id === "all" : g.id === scope.id,
  );
  const overviewGroups = custom
    ? [{ id: "custom", name: groupName, types: visible.map((t) => t.apiName) }]
    : blocks;
  const entries = overviewGroups.slice(0, page * 10);
  const hitNames = Array.from(new Set(hits.map((h) => h.ref)));

  return (
    <section
      aria-label="객체 탐색 홈"
      className="min-h-0 min-w-0 flex-1 overflow-auto bg-[#f6f8fa]"
    >
      <div className="border-b bg-card">
        <div className="mx-auto max-w-[1210px] px-4 pt-6 sm:px-8 sm:pt-8">
          <div className="flex items-center justify-between gap-2">
            <h1 className="text-[21px] font-semibold tracking-tight text-slate-900 sm:text-[26px]">
              데이터 탐색
            </h1>
            <button
              className="rounded p-1.5 text-muted-foreground hover:bg-muted"
              aria-label="객체 탐색 홈 새로고침"
              disabled={
                discovery.busy || sets.isRefreshing || files.isRefreshing
              }
              onClick={() => {
                reload();
                void discovery.refresh();
                void sets.reload();
                void files.reload();
                if (query && names.length) void searchRows.reload();
              }}
            >
              <RefreshCw size={15} />
            </button>
          </div>
          <div className="mt-1 mb-4 flex flex-wrap items-center gap-x-1 text-xs text-slate-600">
            <span>객체 타입을 선택해</span>
            <button
              className="rounded-sm px-1 py-0.5 text-primary aria-pressed:bg-blue-100"
              aria-pressed={!resultsMode}
              onClick={() => display(false)}
            >
              차트로 탐색
            </button>
            <span>또는</span>
            <button
              className="rounded-sm px-1 py-0.5 text-primary aria-pressed:bg-blue-100"
              aria-pressed={resultsMode}
              onClick={() => display(true)}
            >
              표로 보기
            </button>
          </div>
          <HomeSearch
            scope={scope}
            name={groupName}
            groups={groups}
            objects={objects}
            visible={visible}
            choose={select}
            submit={submit}
            query={query}
            preview={show}
          />
          <nav
            aria-label="탐색 결과 분류"
            className="mt-4 flex gap-3 overflow-x-auto text-xs sm:gap-6 sm:text-[13px]"
          >
            {tabs.map((t) => (
              <button
                key={t}
                onClick={() => changeTab(t)}
                aria-pressed={t === tab}
                className="shrink-0 border-b-2 border-transparent py-2.5 font-medium text-slate-600 hover:text-primary aria-pressed:border-primary aria-pressed:text-primary"
              >
                {t === "overview" && query ? "모두" : labels[t]}
                {t !== "overview" && (t !== "objects" || query) ? (
                  <span className="ml-1 rounded-sm bg-muted px-1 text-[10px]">
                    {counts[t]}
                  </span>
                ) : null}
              </button>
            ))}
          </nav>
        </div>
      </div>
      <div className="mx-auto grid max-w-[1210px] items-start gap-5 px-4 py-5 sm:px-8 md:grid-cols-[204px_1fr]">
        <aside className="min-w-0 space-y-2 max-md:hidden">
          {query ? (
            <>
              <NavItem
                selected={isOverview}
                choose={() => changeTab("overview")}
              >
                전체 결과
              </NavItem>
              <NavItem
                selected={tab === "objects" && !byType}
                count={hits.length}
                choose={() => changeTab("objects")}
              >
                객체
              </NavItem>
              <div className="space-y-1 pl-3">
                {hitNames.map((name) => (
                  <NavItem
                    key={name}
                    count={hits.filter((r) => r.ref === name).length}
                    selected={tab === "objects" && byType === name}
                    choose={() => {
                      setTab("objects");
                      filter(name);
                    }}
                  >
                    {objects.find((t) => t.apiName === name)?.displayName}
                  </NavItem>
                ))}
              </div>
              <NavItem
                selected={tab === "types"}
                count={matches.length}
                choose={() => changeTab("types")}
              >
                객체 타입
              </NavItem>
            </>
          ) : (
            <NavItem
              selected={isOverview && scope.id === "all"}
              choose={() => select(all)}
            >
              전체
            </NavItem>
          )}
          <NavItem
            selected={tab === "artifacts"}
            count={artifacts.length}
            choose={() => changeTab("artifacts")}
          >
            저장한 목록
          </NavItem>
          <h2 className="border-t px-2 pt-3 text-[11px] font-semibold text-slate-700">
            객체 타입 그룹
          </h2>
          <div className="max-h-96 space-y-0.5 overflow-auto">
            {groups
              .filter((g) => g.id !== "all")
              .map((g) => (
                <NavItem
                  key={g.id}
                  count={g.types.length}
                  selected={g.id === scope.id}
                  choose={() => select({ id: g.id, custom: [] })}
                >
                  <span title={g.project ? g.project + " / " + g.name : g.name}>
                    {g.name}
                  </span>
                </NavItem>
              ))}
          </div>
          {query && scope.id !== "all" && (
            <button
              className="px-2 text-xs text-primary"
              onClick={() => select(all)}
            >
              전체에서 다시 검색
            </button>
          )}
          <Link
            className="inline-flex items-center gap-1 px-2 pt-2 text-xs text-primary hover:underline"
            to="/ontology?section=groups"
          >
            그룹 관리
            <ChevronRight size={11} />
          </Link>
        </aside>
        <div className="min-w-0 space-y-6">
          {discovery.error ? (
            <ErrorState
              error={discovery.error}
              onRetry={() => void discovery.refresh()}
            />
          ) : null}
          {discovery.stale ? (
            <p role="alert" className="text-xs text-destructive">
              온톨로지가 변경됐습니다. 홈을 새로고침하세요.
            </p>
          ) : null}
          {scope.id !== "all" && (
            <div className="flex justify-between gap-2 text-xs text-muted-foreground">
              <span className="truncate">
                검색 범위 · {groupName} ({visible.length})
              </span>
              <button
                onClick={() => select(all)}
                className="shrink-0 text-primary"
              >
                범위 해제
              </button>
            </div>
          )}
          {(isOverview || tab === "objects") && query ? (
            <section aria-label="객체 검색 결과">
              <ResultsHeader
                title={byType ? byType + " 객체" : "객체"}
                count={rows.length}
                more={
                  isOverview && rows.length > 6
                    ? () => changeTab("objects")
                    : undefined
                }
              />
              {searchRows.error ? (
                <ErrorState
                  error={searchRows.error}
                  onRetry={() => void searchRows.reload()}
                />
              ) : searchRows.isLoading ? (
                <p role="status" className="text-xs text-muted-foreground">
                  조회 중…
                </p>
              ) : rows.length ? (
                <Rows
                  hits={rows.slice(0, isOverview ? 6 : undefined)}
                  context={context}
                />
              ) : (
                <p className="text-xs text-muted-foreground">
                  일치하는 객체가 없습니다.
                </p>
              )}
              {(searchRows.data?.isLimited ||
                visible.length > EXPLORER_LIMIT) && (
                <p className="mt-2 text-xs text-amber-800">
                  검색 가능한 첫 250개 타입에서 타입당 40개, 전체 200개까지
                  표시합니다. 범위를 좁혀 다시 검색하세요.
                </p>
              )}
            </section>
          ) : tab === "objects" ? (
            <p className="flex items-center gap-2 rounded border bg-white p-5 text-xs">
              <Search size={15} />
              검색어를 입력하고 Enter를 누르면 접근 가능한 객체를 찾습니다.
            </p>
          ) : null}

          {(tab === "types" || (isOverview && query)) && (
            <section aria-label="객체 타입 검색 결과">
              <ResultsHeader
                title="객체 타입"
                count={matches.length}
                more={
                  isOverview && matches.length > sectionSize
                    ? () => changeTab("types")
                    : undefined
                }
              />
              {matches.length ? (
                <div className={grid}>
                  {matches
                    .slice(0, isOverview ? sectionSize : undefined)
                    .map((m) => (
                      <TypeCard
                        key={m.object.apiName}
                        item={m.object}
                        fields={m.matched}
                        context={context}
                      />
                    ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  일치하는 객체 타입이 없습니다.
                </p>
              )}
            </section>
          )}
          {(tab === "artifacts" ||
            (isOverview && (!!saved.length || files.error))) && (
            <section aria-label="저장한 탐색과 목록">
              <ResultsHeader
                title="저장한 탐색과 목록"
                count={saved.length}
                more={
                  isOverview && saved.length > 6
                    ? () => changeTab("artifacts")
                    : undefined
                }
              />
              {files.error ? (
                <ErrorState error={files.error} onRetry={files.reload} />
              ) : files.isLoading ? (
                <p className="text-xs text-slate-500">
                  저장한 항목을 불러오는 중…
                </p>
              ) : saved.length ? (
                <div className="grid grid-cols-1 gap-1.5 lg:grid-cols-2 xl:grid-cols-3">
                  {saved.slice(0, isOverview ? 6 : undefined).map((item) => (
                    <FileEntry
                      key={item.id}
                      item={item}
                      refresh={files.reload}
                    />
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-500">
                  조건에 맞는 저장 항목이 없습니다.
                </p>
              )}
              {files.data?.hasMore && (
                <p className="mt-2 text-xs text-slate-500">
                  최근 저장한 200개 항목을 표시합니다.
                </p>
              )}
            </section>
          )}
          {tab === "artifacts" ||
          (isOverview && (query || artifacts.length || sets.error)) ? (
            <section aria-label="저장한 객체 목록">
              <ResultsHeader
                title="저장한 목록"
                count={artifacts.length}
                more={
                  isOverview && artifacts.length > 6
                    ? () => changeTab("artifacts")
                    : undefined
                }
              />
              {sets.error ? (
                <ErrorState
                  error={sets.error}
                  onRetry={() => void sets.reload()}
                />
              ) : sets.isLoading ? (
                <p className="text-xs text-muted-foreground">
                  목록 불러오는 중…
                </p>
              ) : artifacts.length ? (
                <SavedCards
                  items={artifacts.slice(0, isOverview ? 6 : undefined)}
                />
              ) : (
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Layers size={15} />
                  {query
                    ? "일치하는 목록이 없습니다."
                    : "탐색 결과에서 저장한 목록이 여기에 표시됩니다."}
                </p>
              )}
            </section>
          ) : null}
          {isOverview && !query ? (
            <>
              {entries.map((g) => (
                <TypeBlock key={g.id} group={g} context={context} />
              ))}
              {overviewGroups.length > entries.length ? (
                <button
                  className="rounded border bg-white px-3 py-2 text-xs"
                  onClick={() => setPage(page + 1)}
                >
                  그룹 더 보기
                </button>
              ) : null}
              {!entries.length && !discovery.loading ? (
                <p className="text-xs">이 그룹에 접근할 수 없습니다.</p>
              ) : null}
            </>
          ) : null}
        </div>
      </div>
      {item ? (
        <TypePreview
          key={item.apiName}
          item={item}
          context={context}
          close={() => show(null)}
        />
      ) : null}
    </section>
  );
}

import type { ObjectFilter } from "@foundry-lite/sdk";
import {
  useFoundryLiteClient,
  useFoundryLiteProvidedOntologyWorkspaceShell,
  type FoundryLiteOntologyActionView,
} from "@foundry-lite/sdk/react";
import { useEffect, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router";

import { useScreenQuery } from "@/lib/use-screen-query";
import type { ExploreViewTab } from "../components/ActionBar";
import type { SortSpec } from "../components/ResultsRail";
import { openExploration } from "../components/ShareExploration";
import {
  createExploration,
  type ComparisonSpec,
  type Exploration,
  type ExplorationSnapshot,
  type FilterPill,
  type LinkOrigin,
  type ObjectRef,
} from "../lib/explorer-model";
import { useExplorationResults } from "./use-exploration-results";
import { useOpenExploration } from "./use-open-exploration";
import { fromSavedView } from "../lib/saved-exploration";
import { useLiveObjects } from "./use-live-objects";

/** 필터/검색 변경 1건을 히스토리에 쌓아 undo/redo 가능한 새 탐색 상태를 만든다. */
function withSnapshot(
  exploration: Exploration,
  snapshot: ExplorationSnapshot,
): Exploration {
  const history = [
    ...exploration.history.slice(0, exploration.historyIndex + 1),
    snapshot,
  ];
  return {
    ...exploration,
    pills: snapshot.pills,
    search: snapshot.search,
    history,
    historyIndex: history.length - 1,
  };
}

function atHistoryIndex(exploration: Exploration, index: number): Exploration {
  const snapshot = exploration.history[index];
  if (!snapshot) return exploration;
  return {
    ...exploration,
    pills: snapshot.pills,
    search: snapshot.search,
    historyIndex: index,
  };
}

/** Object Explorer / ObjectSet: 객체 탐색·필터·집계 + linked object + 액션 실행. */
export function useExplorerSession() {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const [badLink, setBadLink] = useState(false);
  const [explorations, setExplorations] = useState<Exploration[]>([]);
  const [activeExplorationId, setActiveExplorationId] = useState<string | null>(
    null,
  );
  const [viewTab, setViewTab] = useState<ExploreViewTab>("explore");
  const [sortByExplorationId, setSortByExplorationId] = useState<
    Record<string, SortSpec | null>
  >({});
  const [cursors, setCursors] = useState<string[]>([]);
  const coveredPages = useRef(
    new Map<string, { version: number; cursors: string[] }>(),
  );
  const pageCursor = cursors.at(-1) ?? null;
  const setPageCursor = (cursor: string | null) =>
    setCursors((previous) => (cursor ? [...previous, cursor] : []));
  const onPrevPage = () => setCursors((previous) => previous.slice(0, -1));
  const pageIndex = cursors.length;
  const [detailStack, setDetailStack] = useState<ObjectRef[]>([]);
  const [isObjectSetOpen, setIsObjectSetOpen] = useState(false);
  const [pendingAction, setPendingAction] =
    useState<FoundryLiteOntologyActionView | null>(null);
  const [isLive, setIsLive] = useState(false);
  const [dataVersion, setDataVersion] = useState(0);
  const openedTabs = useRef(new Map<string, string>());

  const activeExploration =
    explorations.find(
      (exploration) => exploration.id === activeExplorationId,
    ) ?? null;
  const activeTypeName = activeExploration?.typeName ?? null;
  const pills = activeExploration?.pills ?? [];
  const appliedSearch = activeExploration?.search ?? "";
  const sort = activeExplorationId
    ? (sortByExplorationId[activeExplorationId] ?? null)
    : null;

  const activeDetail = detailStack.at(-1) ?? null;
  const workspace = useFoundryLiteProvidedOntologyWorkspaceShell({
    selectedObjectApiName: activeTypeName,
  });
  const activeView = activeTypeName
    ? (workspace.objectViewsByApiName[activeTypeName] ?? null)
    : null;
  const openFile = useOpenExploration(
    searchParams,
    workspace.objectViewsByApiName,
    dataVersion,
  );
  const file = openFile.file;
  const fileMatchesTab = file
    ? activeExploration?.file?.id === file.exploration.id &&
      activeExploration.file.version === file.version
    : !activeExploration?.file && !openFile.requested;
  const canQuery =
    !activeExploration?.detailTarget &&
    fileMatchesTab &&
    (!openFile.requested || (!openFile.invalid && !openFile.query.error));
  const result = useExplorationResults(
    canQuery ? activeView : null,
    canQuery ? activeExploration : null,
    sort,
    pageCursor,
    dataVersion,
    openFile.scope,
  );
  const { page: objectQuery, where } = result;
  const compare = activeExploration?.comparison;
  const appliedLink = useRef<string | null>(null);
  const client = useFoundryLiteClient();
  const setId = searchParams.get("objectSet");
  const target = useScreenQuery(
    ["object-set-deep-link", setId],
    () => client.objectSets.get(setId ?? ""),
    { enabled: !!setId && !openFile.requested },
  );
  const saved = setId && target.data?.id === setId ? target.data : null;
  const deepLinkType = openFile.requested
    ? file?.exploration.objectType
    : setId !== null
      ? saved?.objectType
      : searchParams.get("objectType");

  useEffect(() => {
    if (!workspace.objectViews.length) return;
    if (openFile.requested && !file) return;
    if (setId !== null && (!setId || target.error || !saved)) {
      if (!setId || target.error) setBadLink(true);
      return;
    }
    const deepLink =
      location.key +
      location.search +
      location.hash +
      (file ? ":" + file.version : "");
    if (appliedLink.current === deepLink) return;
    appliedLink.current = deepLink;
    setIsObjectSetOpen(false);
    setPendingAction(null);
    setIsLive(false);
    setCursors([]);
    function restorePages(id: string) {
      const savedPage = coveredPages.current.get(id);
      coveredPages.current.delete(id);
      if (savedPage?.version === dataVersion) setCursors(savedPage.cursors);
    }
    setDetailStack([]);
    setBadLink(false);
    const local = explorations.find(
      (item) => item.id === location.state?.explorerTabId,
    );
    if (
      local &&
      (local.file?.id ?? null) === (file?.exploration.id ?? null) &&
      local.file?.version === file?.version &&
      !location.hash &&
      !searchParams.has("objectId") &&
      (local.detailTarget
        ? searchParams.get("view") === "object" &&
          !deepLinkType &&
          setId === null
        : local.linkOrigin
          ? searchParams.get("view") === "linked" && !deepLinkType
          : local.typeName === deepLinkType &&
            (local.savedScope?.id ?? null) === setId)
    ) {
      setActiveExplorationId(local.id);
      restorePages(local.id);
      if (local.detailTarget)
        setDetailStack([
          { objectType: local.typeName, objectId: local.detailTarget.objectId },
        ]);
      setViewTab(location.state?.results ? "results" : "explore");
      return;
    }
    if (!deepLinkType) {
      setActiveExplorationId(null);
      if (
        searchParams.has("objectId") ||
        searchParams.get("view") === "object" ||
        searchParams.get("view") === "linked" ||
        searchParams.has("objectType") ||
        location.hash
      )
        setBadLink(true);
      return;
    }
    const view = workspace.objectViewsByApiName[deepLinkType];
    if (!view) {
      setBadLink(true);
      return;
    }
    try {
      if (
        saved &&
        (location.hash ||
          searchParams.has("objectType") ||
          searchParams.has("objectId"))
      )
        throw new Error("저장한 목록에 다른 탐색 조건이 포함되어 있습니다.");
      const existing = file
        ? explorations.find((item) => item.file?.id === file.exploration.id)?.id
        : openedTabs.current.get(deepLink);
      const next = file
        ? fromSavedView(view, file)
        : openExploration(view, location.hash);
      if (file && existing) next.id = existing;
      if (file)
        setSortByExplorationId((previous) => ({
          ...previous,
          [next.id]: file.document.layout?.sort ?? null,
        }));
      if (saved) next.savedScope = { id: saved.id, name: saved.name };
      const objectId = searchParams.get("objectId");
      if (file && existing) {
        setExplorations((previous) =>
          previous.map((tab) => (tab.id === existing ? next : tab)),
        );
      } else if (!existing) {
        if (!file) openedTabs.current.set(deepLink, next.id);
        setExplorations((previous) => [...previous, next]);
      }
      if (
        existing &&
        (!file ||
          file.version ===
            explorations.find((e) => e.id === existing)?.file?.version)
      )
        restorePages(existing);
      setActiveExplorationId(existing ?? next.id);
      setDetailStack(objectId ? [{ objectType: deepLinkType, objectId }] : []);
      setViewTab(
        file
          ? (file.document.layout?.view ?? "results")
          : searchParams.get("view") === "results"
            ? "results"
            : "explore",
      );
    } catch {
      setBadLink(true);
    }
  }, [
    deepLinkType,
    dataVersion,
    file,
    openFile.requested,
    setId,
    target.error,
    saved,
    searchParams,
    location.key,
    location.state,
    explorations,
    location.hash,
    location.search,
    workspace.objectViewsByApiName,
    workspace.objectViews,
  ]);

  const handleQueryChanged = () => {
    setPageCursor(null);
    setDetailStack([]);
    setPendingAction(null);
  };

  const returnHome = (savedOnly = false) => {
    setActiveExplorationId(null);
    setIsLive(false);
    handleQueryChanged();
    setIsObjectSetOpen(false);
    setSearchParams(savedOnly ? { view: "lists" } : {});
  };
  const startFromHome = (objectType: string, results: boolean) => {
    setSearchParams({ objectType, ...(results ? { view: "results" } : {}) });
  };

  function activate(item: Exploration, results: boolean, replace = false) {
    // Keep transient filters and linked source values out of browser URLs.
    const params = new URLSearchParams();
    if (item.detailTarget) params.set("view", "object");
    else if (item.file) {
      params.set("exploration", item.file.id);
      params.set("version", String(item.file.version));
    } else if (item.linkOrigin) params.set("view", "linked");
    else {
      if (item.savedScope) params.set("objectSet", item.savedScope.id);
      else params.set("objectType", item.typeName);
      if (results) params.set("view", "results");
    }
    setSearchParams(params, {
      state: { explorerTabId: item.id, results },
      replace,
    });
  }

  const openResultDetail = ({ objectId, objectType }: ObjectRef) => {
    if (!activeExplorationId || !workspace.objectViewsByApiName[objectType])
      return;
    const existing = explorations.find(
      (e) =>
        e.typeName === objectType &&
        e.detailTarget?.originId === activeExplorationId &&
        e.detailTarget.objectId === objectId,
    );
    const next = existing ?? {
      ...createExploration(objectType),
      detailTarget: { objectId, originId: activeExplorationId },
    };
    if (!existing) setExplorations((previous) => [...previous, next]);
    coveredPages.current.set(activeExplorationId, {
      version: dataVersion,
      cursors,
    });
    activate(next, true);
  };

  const handleSelectExploration = (explorationId: string) => {
    if (explorationId === activeExplorationId) return;
    const item = explorations.find((tab) => tab.id === explorationId);
    if (item) activate(item, viewTab === "results");
  };

  const handleOpenExploration = (
    typeName: string,
    linkOrigin: LinkOrigin | null = null,
    initialPills: FilterPill[] = [],
    scope?: Exploration["savedScope"],
  ) => {
    const next = createExploration(typeName, linkOrigin);
    next.savedScope = scope;
    next.pills = initialPills;
    next.history = [{ search: "", pills: initialPills }];
    setExplorations((previous) => [...previous, next]);
    activate(next, false);
  };

  const openLink = (
    typeName: string,
    linkApiName: string,
    sourceFilter?: ObjectFilter,
    initialPills: FilterPill[] = [],
  ) => {
    if (!activeExploration) return;
    handleOpenExploration(
      typeName,
      {
        fromTypeName: activeExploration.typeName,
        linkApiName,
        originId: activeExploration.id,
        sourceFilter,
      },
      initialPills,
    );
  };

  const handleCloseExploration = (explorationId: string) => {
    const remaining = explorations.filter(
      (exploration) => exploration.id !== explorationId,
    );
    setExplorations(remaining);
    coveredPages.current.delete(explorationId);
    for (const [key, id] of openedTabs.current)
      if (id === explorationId) openedTabs.current.delete(key);
    if (!remaining.length && explorationId === activeExplorationId) {
      returnHome();
      return;
    }
    if (explorationId === activeExplorationId && remaining[0]) {
      const parent = remaining.find(
        (item) => item.id === activeExploration?.detailTarget?.originId,
      );
      activate(parent ?? remaining[0], !!parent || viewTab === "results", true);
    }
  };

  const updateActiveExploration = (
    updater: (exploration: Exploration) => Exploration,
  ) => {
    if (!activeExplorationId) return;
    setExplorations((previous) =>
      previous.map((exploration) =>
        exploration.id === activeExplorationId
          ? updater(exploration)
          : exploration,
      ),
    );
    handleQueryChanged();
  };

  const applySnapshot = (nextPills: FilterPill[], nextSearch: string) => {
    updateActiveExploration((exploration) =>
      withSnapshot(exploration, { pills: nextPills, search: nextSearch }),
    );
  };

  const handleUndo = () => {
    updateActiveExploration((exploration) =>
      atHistoryIndex(exploration, exploration.historyIndex - 1),
    );
  };
  const handleRedo = () => {
    updateActiveExploration((exploration) =>
      atHistoryIndex(exploration, exploration.historyIndex + 1),
    );
  };

  const handleObjectsChanged = () => {
    setPageCursor(null);
    setDataVersion((previous) => previous + 1);
  };

  const live = useLiveObjects(
    activeTypeName,
    where,
    isLive && result.ready,
    handleObjectsChanged,
  );
  const liveSummary = isLive
    ? `이벤트 ${live.eventCount} · 변경 ${live.changeCount}${
        live.watermark !== null ? ` · wm=${live.watermark}` : ""
      }`
    : null;

  function changeComparison(next?: ComparisonSpec) {
    updateActiveExploration((current) => {
      if (next && current.comparison) return { ...current, comparison: next };
      const state = next
        ? { pills: [], search: "" }
        : (current.comparison?.base ?? { pills: [], search: "" });
      return {
        ...current,
        ...state,
        comparison: next,
        history: [state],
        historyIndex: 0,
      };
    });
  }
  return {
    returnHome,
    startFromHome,
    savedOnly: searchParams.get("view") === "lists",
    isOpening:
      !activeExploration &&
      (setId !== null || !!deepLinkType || openFile.requested),
    openFile,
    fileMatchesTab,
    explorations,
    activeExplorationId,
    viewTab,
    setViewTab,
    setSortByExplorationId,
    pageCursor,
    setPageCursor,
    onPrevPage,
    pageIndex,
    detailStack,
    setDetailStack,
    isObjectSetOpen,
    setIsObjectSetOpen,
    pendingAction,
    setPendingAction,
    isLive,
    setIsLive,
    dataVersion,
    activeExploration,
    pills,
    appliedSearch,
    sort,
    activeDetail,
    workspace,
    activeView,
    result,
    objectQuery,
    where,
    compare,
    handleSelectExploration,
    openResultDetail,
    handleOpenExploration,
    openLink,
    handleCloseExploration,
    updateActiveExploration,
    applySnapshot,
    handleUndo,
    handleRedo,
    handleObjectsChanged,
    live,
    liveSummary,
    changeComparison,
    badLink,
    setBadLink,
  };
}

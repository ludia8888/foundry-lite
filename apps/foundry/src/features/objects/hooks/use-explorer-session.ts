import type { GenericObject, ObjectFilter } from "@foundry-lite/sdk";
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
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const [badLink, setBadLink] = useState(false);
  const [actionTarget, setActionTarget] = useState<GenericObject | null>(null);
  const [explorations, setExplorations] = useState<Exploration[]>([]);
  const [activeExplorationId, setActiveExplorationId] = useState<string | null>(
    null,
  );
  const [viewTab, setViewTab] = useState<ExploreViewTab>("explore");
  const [sortByExplorationId, setSortByExplorationId] = useState<
    Record<string, SortSpec | null>
  >({});
  const [cursors, setCursors] = useState<string[]>([]);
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
  const [openedDeepLink, setOpenedDeepLink] = useState<string | null>(null);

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
  const result = useExplorationResults(
    activeView,
    activeExploration,
    sort,
    pageCursor,
    dataVersion,
  );
  const { page: objectQuery, where } = result;
  const compare = activeExploration?.comparison;
  const appliedLink = useRef<string | null>(null);
  const client = useFoundryLiteClient();
  const setId = searchParams.get("objectSet");
  const target = useScreenQuery(
    ["object-set-deep-link", setId],
    () => client.objectSets.get(setId ?? ""),
    { enabled: !!setId },
  );
  const saved = setId && target.data?.id === setId ? target.data : null;
  const deepLinkType =
    setId !== null ? saved?.objectType : searchParams.get("objectType");

  useEffect(() => {
    if (!workspace.objectViews.length) return;
    if (setId !== null && (!setId || target.error || !saved)) {
      if (!setId || target.error) setBadLink(true);
      return;
    }
    if (!deepLinkType) {
      appliedLink.current = null;
      setOpenedDeepLink(null);
      setBadLink(false);
      if (explorations.length === 0) {
        const first = createExploration(workspace.objectViews[0].apiName);
        setExplorations([first]);
        setActiveExplorationId(first.id);
      }
      return;
    }
    const deepLink = location.key + location.search + location.hash;
    if (
      (openedDeepLink === deepLink && explorations.length) ||
      (appliedLink.current === deepLink && openedDeepLink !== deepLink)
    )
      return;
    appliedLink.current = deepLink;
    const view = workspace.objectViewsByApiName[deepLinkType];
    setOpenedDeepLink(deepLink);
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
      const next = openExploration(view, location.hash);
      if (saved) next.savedScope = { id: saved.id, name: saved.name };
      const objectId = searchParams.get("objectId");
      setExplorations((previous) => [...previous, next]);
      setActiveExplorationId(next.id);
      setDetailStack(objectId ? [{ objectType: deepLinkType, objectId }] : []);
      setBadLink(false);
      setIsLive(false);
      setPageCursor(null);
      setViewTab("explore");
    } catch {
      setBadLink(true);
    }
  }, [
    openedDeepLink,
    deepLinkType,
    setId,
    target.error,
    saved,
    searchParams,
    location.key,
    location.hash,
    location.search,
    workspace.objectViewsByApiName,
    workspace.objectViews,
    explorations.length,
  ]);

  const handleQueryChanged = () => {
    setPageCursor(null);
    setDetailStack([]);
    setPendingAction(null);
    setActionTarget(null);
  };

  const handleSelectExploration = (explorationId: string) => {
    if (explorationId === activeExplorationId) return;
    setActiveExplorationId(explorationId);
    setIsLive(false);
    handleQueryChanged();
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
    setViewTab("explore");
    setExplorations((previous) => [...previous, next]);
    setActiveExplorationId(next.id);
    setIsLive(false);
    handleQueryChanged();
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
    if (explorationId === activeExplorationId) {
      setActiveExplorationId(remaining[0]?.id ?? null);
      setIsLive(false);
      handleQueryChanged();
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
    actionTarget,
    setActionTarget,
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

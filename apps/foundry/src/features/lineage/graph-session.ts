import { useCallback, useMemo, useState } from "react";
import {
  COLOR_MODE_LABELS,
  type LineageGraphModel,
  type LineageColorMode,
} from "./lineage-model";
import {
  alignSelected,
  canShow,
  emptyView,
  initialView,
  neighbors,
  subset,
  unique,
  type Direction,
  type Layout,
  type Positions,
  type ViewState,
} from "./graph-tools";

export const markerColors: Record<string, string> = {
  "#faad63": "주황",
  "#f5d159": "노랑",
  "#83d4a9": "녹색",
  "#9dbfeb": "파랑",
  "#cdb0f2": "보라",
  "#efa5b5": "분홍",
};

export const MAX_SHARED_LENGTH = 18_000;
const HISTORY_LIMIT = 30;
type History = { past: ViewState[]; present: ViewState; future: ViewState[] };
function historyOf(view: ViewState): History {
  return { past: [], present: view, future: [] };
}
export function graphState(
  value: unknown,
  model: LineageGraphModel,
): ViewState | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Partial<ViewState>;
  if (
    !Array.isArray(raw.ids) ||
    !Array.isArray(raw.selected) ||
    raw.ids.length > 1000 ||
    raw.selected.length > 1000
  )
    return null;
  const ids = canShow(model, raw.ids);
  const selected = canShow(model, raw.selected).filter((id) =>
    ids.includes(id),
  );
  const mode =
    raw.mode && Object.hasOwn(COLOR_MODE_LABELS, raw.mode)
      ? raw.mode
      : "resource";
  const layout =
    raw.layout === "group" || raw.layout === "rows" ? raw.layout : "flow";
  const positions: Positions = {};
  const colors: Record<string, string> = {};
  for (const id of ids) {
    const point = raw.positions?.[id];
    if (
      point &&
      Number.isFinite(point.x) &&
      Number.isFinite(point.y) &&
      Math.abs(point.x) <= 1e6 &&
      Math.abs(point.y) <= 1e6
    )
      positions[id] = { x: point.x, y: point.y };
    const color = raw.colors?.[id];
    if (typeof color === "string" && Object.hasOwn(markerColors, color))
      colors[id] = color;
  }
  return { ids, selected, mode, layout, positions, colors };
}
export function openFragment(hash: string, model: LineageGraphModel) {
  if (!hash.startsWith("#graph=") || hash.length > MAX_SHARED_LENGTH)
    return null;
  try {
    return graphState(JSON.parse(decodeURIComponent(hash.slice(7))), model);
  } catch {
    return null;
  }
}

export function useGraphView(
  model: LineageGraphModel,
  focus: string | null,
  fragment: string,
  document?: ViewState,
) {
  const [history, setHistory] = useState(() =>
    historyOf(
      document
        ? (graphState(document, model) ?? emptyView())
        : (openFragment(fragment, model) ?? initialView(model, focus)),
    ),
  );
  const [gesture, setGesture] = useState<"pan" | "select">("pan");
  const [isLegendVisible, setLegend] = useState(true);
  const [fitKey, requestFit] = useState(0);
  const [highlighted, setHighlighted] = useState<string[]>([]);
  const state = useMemo(
    () => graphState(history.present, model) ?? emptyView(),
    [history.present, model],
  );
  const visible = useMemo(() => subset(model, state.ids), [model, state.ids]);
  const commit = useCallback(
    (next: Partial<ViewState>, fit = false) => {
      setHistory((before) => {
        const view = graphState({ ...before.present, ...next }, model);
        if (!view || JSON.stringify(view) === JSON.stringify(before.present))
          return before;
        return {
          past: [...before.past.slice(-(HISTORY_LIMIT - 1)), before.present],
          present: view,
          future: [],
        };
      });
      setHighlighted([]);
      if (fit) requestFit((v) => v + 1);
    },
    [model],
  );
  const choose = useCallback(
    (ids: readonly string[]) => {
      const safe = canShow(model, ids);
      const missing = safe.filter((id) => !state.ids.includes(id));
      commit(
        {
          selected: safe,
          ...(missing.length ? { ids: [...state.ids, ...missing] } : {}),
        },
        !!missing.length,
      );
    },
    [commit, model, state.ids],
  );
  function add(ids: string[], selected = state.selected) {
    commit({ ids: unique([...state.ids, ...ids]), selected }, true);
  }
  function expand(id: string, direction: Direction) {
    add(neighbors(model, [id], direction), [id]);
  }
  function remove(ids: string[]) {
    const removed = new Set(ids);
    commit({ ids: state.ids.filter((id) => !removed.has(id)) }, true);
  }
  function arrange(layout: Layout) {
    commit({ positions: {}, layout }, true);
  }
  function align(axis: "x" | "y") {
    commit({ positions: alignSelected(visible, state, axis) }, true);
  }
  function move(changes: Positions) {
    commit({ positions: { ...state.positions, ...changes } });
  }
  function paint(color: string | null) {
    const colors = { ...state.colors };
    for (const id of state.selected)
      if (color) colors[id] = color;
      else delete colors[id];
    commit({ colors });
  }
  function setMode(mode: LineageColorMode) {
    commit({ mode, colors: {} }, state.layout === "group");
  }
  function undo() {
    setHistory(({ past, present, future }) =>
      past.length
        ? {
            past: past.slice(0, -1),
            present: past.at(-1)!,
            future: [present, ...future],
          }
        : { past, present, future },
    );
    setHighlighted([]);
    requestFit((v) => v + 1);
  }
  function redo() {
    setHistory(({ past, present, future }) =>
      future.length
        ? {
            past: [...past, present],
            present: future[0],
            future: future.slice(1),
          }
        : { past, present, future },
    );
    setHighlighted([]);
    requestFit((v) => v + 1);
  }
  return {
    state,
    model,
    visible,
    choose,
    add,
    expand,
    remove,
    arrange,
    align,
    move,
    paint,
    setMode,
    commit,
    undo,
    redo,
    canUndo: !!history.past.length,
    canRedo: !!history.future.length,
    gesture,
    setGesture,
    isLegendVisible,
    setLegend,
    fitKey,
    fit: () => requestFit((v) => v + 1),
    highlighted,
    setHighlighted,
  };
}
export type GraphView = ReturnType<typeof useGraphView>;

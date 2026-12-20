import type { GenericObject } from "@foundry-lite/sdk";
import { useLayoutEffect, useMemo, useSyncExternalStore } from "react";
import type { AppWidget } from "../lib/app-model";
import { useRuntimeDispatch, useRuntimeState } from "../lib/runtime-state";

// Match the md breakpoint without rendering desktop and mobile copies of every record.
const wide = "(min-width: 48rem)";
function observeWidth(update: () => void) {
  const query = window.matchMedia(wide);
  query.addEventListener("change", update);
  return () => query.removeEventListener("change", update);
}
const isWide = () => window.matchMedia(wide).matches;

export function useTableSelection(
  widget: AppWidget,
  rows: readonly GenericObject[],
) {
  const dispatch = useRuntimeDispatch();
  const state = useRuntimeState();
  const { id: tableId, config } = widget;
  const objectType = config.objectApiName;
  const multiple = config.enableMultiSelect !== false;
  const autoSelect = config.autoSelectFirst !== false;
  const visible = useMemo(
    () => new Set(rows.map((row) => row.objectId)),
    [rows],
  );
  useLayoutEffect(() => {
    if (objectType)
      dispatch({
        type: "syncTable",
        tableId,
        objectType,
        visible,
        multiple,
        autoSelect,
      });
  }, [dispatch, tableId, objectType, visible, multiple, autoSelect]);
  useLayoutEffect(
    () => () => dispatch({ type: "leaveTable", tableId }),
    [dispatch, tableId],
  );
  const output = state.tables.get(tableId);
  const checkedIds = output?.checked ?? new Set<string>();
  const allChecked = visible.size > 0 && checkedIds.size === visible.size;
  const check = (ids: ReadonlySet<string>) =>
    dispatch({ type: "checkRows", tableId, ids });
  const toggleOne = (id: string) => {
    const next = new Set(checkedIds);
    if (!next.delete(id)) next.add(id);
    check(next);
  };
  const activate = (objectId: string, trigger = true) => {
    dispatch({ type: "activateRow", tableId, objectId });
    if (trigger && config.selectionOverlayId)
      dispatch({ type: "openOverlay", overlayId: config.selectionOverlayId });
  };
  const isDesktop = useSyncExternalStore(observeWidth, isWide, () => true);
  return {
    isDesktop,
    multiple,
    activeId: output?.active,
    activate,
    checkedIds,
    allChecked,
    someChecked: checkedIds.size > 0 && !allChecked,
    toggleOne,
    toggleAll: () => check(allChecked ? new Set() : visible),
  };
}

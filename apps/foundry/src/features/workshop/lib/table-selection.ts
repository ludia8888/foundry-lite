/** A checked set belongs to one mounted table. Active rows can also drive legacy, page-wide detail widgets. */
export type TableOutput = {
  objectType: string;
  active: string | null;
  checked: ReadonlySet<string>;
};
export type SelectionState = {
  selectedObjectId: string | null;
  selectedObjectType: string | null;
  activeTableId: string | null;
  tables: ReadonlyMap<string, TableOutput>;
};

export type SelectionAction =
  | { type: "selectObject"; objectId: string; objectType: string }
  | { type: "selectObject"; objectId: null }
  | {
      type: "syncTable";
      tableId: string;
      objectType: string;
      visible: ReadonlySet<string>;
      autoSelect: boolean;
      multiple: boolean;
    }
  | { type: "leaveTable"; tableId: string }
  | { type: "clearActiveRow"; tableId: string; objectId: string }
  | { type: "activateRow"; tableId: string; objectId: string }
  | { type: "checkRows"; tableId: string; ids: ReadonlySet<string> };

const none = {
  selectedObjectId: null,
  selectedObjectType: null,
  activeTableId: null,
};

export function emptySelection(): SelectionState {
  return { ...none, tables: new Map() };
}
export function activeIdFor(
  state: SelectionState,
  type: string | null,
): string | null {
  return type && state.selectedObjectType === type
    ? state.selectedObjectId
    : null;
}

function focus(tableId: string, row: TableOutput) {
  return {
    selectedObjectId: row.active,
    selectedObjectType: row.objectType,
    activeTableId: tableId,
  };
}
function syncTable<T extends SelectionState>(
  state: T,
  action: Extract<SelectionAction, { type: "syncTable" }>,
): T {
  const { tableId, objectType, visible, multiple, autoSelect } = action;
  const stored = state.tables.get(tableId);
  const current = stored?.objectType === objectType ? stored : undefined;
  const isSource = state.activeTableId === tableId;
  // Auto-select only at mount. A filter must never silently redirect an action to another row.
  const first = autoSelect ? (visible.values().next().value ?? null) : null;
  const active = current
    ? current.active && visible.has(current.active)
      ? current.active
      : null
    : first;
  const checked = new Set<string>();
  if (multiple && current)
    for (const id of current.checked) if (visible.has(id)) checked.add(id);
  if (
    current &&
    current.active === active &&
    current.checked.size === checked.size
  )
    return state;
  const row = { objectType, active, checked };
  const initialFocus = !current && !state.selectedObjectId && !!active;
  const patch =
    initialFocus || isSource ? (active ? focus(tableId, row) : none) : {};
  return {
    ...state,
    ...patch,
    tables: new Map(state.tables).set(tableId, row),
  };
}

export function applySelection<T extends SelectionState>(
  state: T,
  action: SelectionAction,
): T {
  if (action.type === "syncTable") return syncTable(state, action);
  if (action.type === "selectObject") {
    if (action.objectId !== null)
      return {
        ...state,
        selectedObjectId: action.objectId,
        selectedObjectType: action.objectType,
        activeTableId: null,
      };
    const tables = new Map(state.tables);
    const id = state.activeTableId;
    const source = id ? tables.get(id) : null;
    if (id && source) tables.set(id, { ...source, active: null });
    return { ...state, ...none, tables };
  }
  const { tableId } = action;
  const row = state.tables.get(tableId);
  if (!row) return state;
  const tables = new Map(state.tables);
  if (action.type === "leaveTable") {
    tables.delete(tableId);
    return {
      ...state,
      ...(state.activeTableId === tableId ? none : {}),
      tables,
    };
  }
  if (action.type === "clearActiveRow") {
    if (row.active !== action.objectId) return state;
    return {
      ...state,
      ...(state.activeTableId === tableId ? none : {}),
      tables: tables.set(tableId, { ...row, active: null }),
    };
  }
  if (action.type === "checkRows") {
    return {
      ...state,
      tables: tables.set(tableId, { ...row, checked: action.ids }),
    };
  }
  const changed = { ...row, active: action.objectId };
  return {
    ...state,
    ...focus(tableId, changed),
    tables: tables.set(tableId, changed),
  };
}

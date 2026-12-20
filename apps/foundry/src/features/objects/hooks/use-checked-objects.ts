import { useEffect, useState } from "react";
import type { ObjectFilter } from "@foundry-lite/sdk";

export type CheckedObjects = {
  ids: ReadonlySet<string>;
  change: (ids: string[], checked: boolean) => void;
  clear: () => void;
  forget: (tabId: string) => void;
};

type Selection = { scope: string; ids: Set<string> };
const empty: ReadonlySet<string> = new Set();

export function useCheckedObjects(
  tabId: string | null,
  where: ObjectFilter | undefined,
  ready: boolean,
): CheckedObjects {
  // A detail tab can cover a results tab. Keep only identifiers here, and
  // re-check visibility under the restored filter before displaying any values.
  const [tabs, set] = useState(() => new Map<string, Selection>());
  const scope = JSON.stringify(where ?? null);
  const selection = tabId && ready ? tabs.get(tabId) : undefined;
  const ids = selection?.scope === scope ? selection.ids : empty;
  function forget(tab: string) {
    set((previous) => {
      if (!previous.has(tab)) return previous;
      const next = new Map(previous);
      next.delete(tab);
      return next;
    });
  }
  useEffect(() => {
    if (tabId && selection && selection.scope !== scope) forget(tabId);
  }, [tabId, selection, scope]);

  function change(keys: string[], checked: boolean) {
    if (!tabId || !ready) return;
    set((previous) => {
      const prior = previous.get(tabId);
      const next = new Set<string>(prior?.scope === scope ? prior.ids : []);
      for (const key of keys) {
        if (checked) next.add(key);
        else next.delete(key);
      }
      const copy = new Map(previous);
      if (next.size) copy.set(tabId, { scope, ids: next });
      else copy.delete(tabId);
      return copy;
    });
  }
  return {
    ids,
    change,
    clear: () => {
      if (tabId) forget(tabId);
    },
    forget,
  };
}

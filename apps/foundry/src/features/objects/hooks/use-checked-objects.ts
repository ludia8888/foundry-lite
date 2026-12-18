import { useEffect, useState } from "react";
import type { ObjectFilter } from "@foundry-lite/sdk";

export type CheckedObjects = {
  ids: ReadonlySet<string>;
  change: (ids: string[], checked: boolean) => void;
  clear: () => void;
};

export function useCheckedObjects(
  tabId: string | null,
  where: ObjectFilter | undefined,
): CheckedObjects {
  const scope = JSON.stringify([tabId, where]);
  const [selection, set] = useState<{ scope: string; ids: Set<string> }>(
    () => ({ scope, ids: new Set() }),
  );
  const ids = selection.scope === scope ? selection.ids : new Set<string>();
  useEffect(() => {
    set((previous) =>
      previous.scope === scope ? previous : { scope, ids: new Set() },
    );
  }, [scope]);
  function change(keys: string[], checked: boolean) {
    set((previous) => {
      const next = new Set(previous.scope === scope ? previous.ids : []);
      for (const key of keys) {
        if (checked) next.add(key);
        else next.delete(key);
      }
      return { scope, ids: next };
    });
  }
  return { ids, change, clear: () => set({ scope, ids: new Set() }) };
}

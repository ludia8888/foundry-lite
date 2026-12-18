import { useState } from "react";
import { useSearchParams } from "react-router";
import { objectScratch } from "@/features/sql-studio/object-sql-model";
import type { SqlDraft } from "@/features/sql-studio/sql-model";
import type {
  ConsoleEntry,
  ConsolePreview,
} from "@/features/sql-studio/ConsoleHistory";

type Tab = {
  draft: SqlDraft;
  history: ConsoleEntry[];
  opened: boolean;
  source: string;
};
const empty = (source: string, opened: boolean): Tab => ({
  draft: objectScratch(source),
  history: [],
  opened,
  source,
});

export function useExplorationSql(
  id: string | null,
  source: string | undefined,
) {
  const [params] = useSearchParams();
  const [tabs, update] = useState(() => new Map<string, Tab>());
  const key = id ?? "";
  const canOpen = !!id && !!source && !source.startsWith("[LOG]");
  const current = tabs.get(key);
  const initial = empty(source ?? "", params.get("sql") === "open");
  const active = current?.source === source ? current : undefined;
  const tab = active ?? initial;
  function patch(transform: (old: Tab) => Tab) {
    if (!canOpen) return;
    update((prev) => {
      const last = prev.get(key);
      const before = last?.source === initial.source ? last : initial;
      return new Map(prev).set(key, transform(before));
    });
  }
  function remove(id: string) {
    update((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Map(prev);
      next.delete(id);
      return next;
    });
  }
  const preview: ConsolePreview = {
    draft: tab.draft,
    change(partial) {
      patch((old) => ({ ...old, draft: { ...old.draft, ...partial } }));
    },
    reset() {
      patch((old) => ({ ...old, draft: objectScratch(old.source) }));
    },
    history: tab.history,
    append(entry) {
      patch((old) => ({
        ...old,
        history: [entry, ...old.history].slice(0, 25),
      }));
    },
    clear() {
      patch((old) => ({ ...old, history: [] }));
    },
  };
  return {
    canOpen,
    opened: canOpen && tab.opened,
    preview,
    toggle: () => patch((old) => ({ ...old, opened: !old.opened })),
    remove,
  };
}

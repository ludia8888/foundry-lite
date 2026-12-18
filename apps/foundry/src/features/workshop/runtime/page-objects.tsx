import {
  normalizeFoundryLiteError,
  retryWithBackoff,
  type FoundryLiteApiError,
  type FoundryLiteGeneratedClient,
  type GenericObject,
  type ObjectQueryRequest,
  type ObjectQueryResult,
} from "@foundry-lite/sdk";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import { useRuntimeState } from "../lib/runtime-state";
import { useWorkshopRuntimeApplicationId } from "./runtime-application-context";

const PAGE_SIZE = 500;
const MAX_ROWS = 10_000;
type Rows = { allObjects: GenericObject[]; isTruncated: boolean };
type Result = Rows & { isLoading: boolean; error: FoundryLiteApiError | null };
const empty: Result = {
  allObjects: [],
  isTruncated: false,
  isLoading: false,
  error: null,
};
const pending: Result = { ...empty, isLoading: true };

async function readRows(
  client: FoundryLiteGeneratedClient,
  applicationId: string | null,
  objectType: string,
  active: () => boolean,
): Promise<Rows> {
  const allObjects: GenericObject[] = [];
  const visited = new Set<string>();
  let cursor: string | null = null;
  do {
    const take = Math.min(PAGE_SIZE, MAX_ROWS - allObjects.length);
    const options: ObjectQueryRequest = {
      limit: take,
      ...(cursor ? { cursor } : {}),
    };
    const page: ObjectQueryResult<GenericObject> = await retryWithBackoff(
      () => {
        if (!active()) throw new Error("페이지가 닫혔습니다.");
        return applicationId
          ? client.aip.pilot.queryObjects(applicationId, objectType, options)
          : client.objects.generic.query(objectType, options);
      },
      { shouldRetry: (failure) => active() && failure.retryable },
    );
    if (!active()) return empty;
    cursor = page.nextCursor;
    if (cursor && visited.has(cursor))
      throw new Error("다음 페이지 위치가 반복되었습니다.");
    if (cursor) visited.add(cursor);
    allObjects.push(...page.items.slice(0, take));
    if (page.items.length > take) return { allObjects, isTruncated: true };
  } while (cursor && allObjects.length < MAX_ROWS);
  return { allObjects, isTruncated: Boolean(cursor) };
}

type Listener = () => void;
type Entry = { result: Result; listeners: Set<Listener> };

/** A visible runtime page owns its reads. No sharing across applications, page visits or mutations. */
function pageRows(
  client: FoundryLiteGeneratedClient,
  applicationId: string | null,
) {
  const sources = new Map<string, Entry>();
  function load(name: string, entry: Entry) {
    const active = () => sources.get(name) === entry;
    const publish = (next: Result) => {
      if (!active()) return;
      entry.result = next;
      for (const notify of entry.listeners) notify();
    };
    void readRows(client, applicationId, name, active).then(
      (rows) => publish({ ...rows, isLoading: false, error: null }),
      (reason) =>
        publish({ ...empty, error: normalizeFoundryLiteError(reason) }),
    );
  }
  return {
    snapshot(name: string | null) {
      return name ? (sources.get(name)?.result ?? pending) : empty;
    },
    subscribe(name: string | null, listen: Listener) {
      if (!name) return () => {};
      const existing = sources.get(name);
      const entry = existing ?? {
        result: pending,
        listeners: new Set<Listener>(),
      };
      entry.listeners.add(listen);
      if (!existing) {
        sources.set(name, entry);
        load(name, entry);
      }
      return () => {
        entry.listeners.delete(listen);
        // A Strict Mode remount or a sibling taking over may subscribe in the same commit.
        queueMicrotask(() => {
          if (!entry.listeners.size && sources.get(name) === entry)
            sources.delete(name);
        });
      };
    },
    retry(name: string | null) {
      if (!name) return;
      const entry = sources.get(name);
      if (!entry || !entry.result.error) return;
      entry.result = pending;
      for (const notify of entry.listeners) notify();
      load(name, entry);
    },
  };
}

const PageRowsContext = createContext<ReturnType<typeof pageRows> | null>(null);

export function PageObjectsProvider({
  pageId,
  children,
}: {
  pageId: string;
  children: ReactNode;
}) {
  const applicationId = useWorkshopRuntimeApplicationId();
  const client = useFoundryLiteClient();
  const { dataVersion } = useRuntimeState();
  const source = useMemo(
    () => pageRows(client, applicationId),
    [client, applicationId, pageId, dataVersion],
  );
  return (
    <PageRowsContext.Provider value={source}>
      {children}
    </PageRowsContext.Provider>
  );
}

export function usePageObjects(name: string | null) {
  const source = useContext(PageRowsContext);
  if (!source) throw new Error("Workshop object scope is missing");
  const listen = useCallback(
    (notify: Listener) => source.subscribe(name, notify),
    [source, name],
  );
  const snapshot = useCallback(() => source.snapshot(name), [source, name]);
  const state = useSyncExternalStore(listen, snapshot);
  const reload = useCallback(() => source.retry(name), [source, name]);
  return { ...state, reload };
}

import type { TransformSqlFile } from "@foundry-lite/sdk";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useSearchParams } from "react-router";
import {
  addInput,
  exampleTab,
  fileTab,
  isDirty,
  newTab,
  type CodeTab,
  type Draft,
} from "./code-model";

import type { ReviewWorkspace } from "./use-review-workspace";

export function useCodeTabs(repo: ReviewWorkspace) {
  const { scope, cache, branchId, pinned } = repo;
  const cached = cache.current.get(scope);
  const wasRestored = useRef(!!cached);
  const seedFile = useRef(
    repo.details?.changed[0] ?? repo.details?.files[0]?.apiName,
  );
  const readonly = !repo.canEdit;
  const client = useFoundryLiteClient();
  const [params, setParams] = useSearchParams();
  const [tabs, setTabs] = useState<CodeTab[]>(
    () => cached?.tabs ?? [exampleTab()],
  );
  const [selected, setSelected] = useState(cached?.selected ?? "example");
  useLayoutEffect(() => {
    if (!pinned) cache.current.set(scope, { tabs, selected });
  }, [cache, scope, tabs, selected, pinned]);
  const current = tabs.find((t) => t.id === selected) ?? tabs[0];
  const [discard, setDiscard] = useState<CodeTab | null>(null);
  const [opening, setOpening] = useState("");
  const [openError, setOpenError] = useState<unknown>(null);
  const serial = useRef(0);
  function patch(id: string, update: Partial<CodeTab>) {
    setTabs((previous) =>
      previous.map((tab) => (tab.id === id ? { ...tab, ...update } : tab)),
    );
  }
  function edit(change: Partial<Draft>) {
    if (current.file?.runId || readonly || repo.busy) return;
    patch(current.id, { draft: { ...current.draft, ...change } });
  }
  const navigateTo = useCallback(
    (tab: CodeTab) => {
      const search = new URLSearchParams();
      if (branchId) search.set("branchId", branchId);
      if (pinned) search.set("commitId", pinned);
      if (tab.file) {
        search.set("file", tab.file.apiName);
        if (tab.file.runId) search.set("runId", tab.file.runId);
      }
      setParams(search, { replace: true });
    },
    [setParams, branchId, pinned],
  );
  function activate(tab: CodeTab) {
    serial.current++;
    setOpening("");
    setOpenError(null);
    setSelected(tab.id);
  }
  function select(tab: CodeTab) {
    activate(tab);
    navigateTo(tab);
  }
  function acceptFile(id: string, file: TransformSqlFile) {
    const next = fileTab(file, id);
    setTabs((previous) =>
      previous
        .filter(
          (t) =>
            t.id === id ||
            t.file?.apiName !== file.apiName ||
            t.file?.runId !== file.runId ||
            isDirty(t),
        )
        .map((t) => (t.id === id ? next : t)),
    );
    if (id === selected) navigateTo(next);
  }
  async function open(
    apiName: string,
    runId?: string,
    force = false,
    onReady: (tab: CodeTab) => void = select,
  ) {
    const existing = tabs.find(
      (t) => t.file?.apiName === apiName && t.file.runId === (runId ?? null),
    );
    if (existing && !force) {
      onReady(existing);
      return;
    }
    const token = ++serial.current;
    setOpening(apiName);
    setOpenError(null);
    try {
      const data = branchId
        ? await client.code.getFile(branchId, apiName, repo.details?.commit.id)
        : await client.transforms.getSqlFile(apiName, runId);
      if (serial.current !== token) return;
      const tab = fileTab(data);
      if (existing && !isDirty(existing)) acceptFile(existing.id, data);
      else if (branchId && !existing)
        setTabs((prev) => [
          ...prev.filter((t) => t.id !== "example" || !!t.file || isDirty(t)),
          tab,
        ]);
      else setTabs((prev) => [...prev, tab]);
      onReady(
        existing && !isDirty(existing) ? { ...tab, id: existing.id } : tab,
      );
    } catch (error) {
      if (serial.current === token) setOpenError(error);
    } finally {
      if (serial.current === token) setOpening("");
    }
  }
  const initialFile = params.get("file");
  const initialRun = branchId ? null : params.get("runId");
  useEffect(() => {
    if (repo.page !== "code") return;
    // The URL already selected this file. A second replace here could undo
    // a more recent navigation while the editor transition is finishing.
    if (initialFile)
      void open(initialFile, initialRun || undefined, false, activate);
    else if (branchId && !wasRestored.current && seedFile.current)
      void open(seedFile.current);
    else if (current.file) navigateTo(current);
    return () => {
      serial.current++;
    };
  }, [initialFile, initialRun, repo.page]);
  function close(tab: CodeTab, confirmed = false) {
    if (!confirmed && isDirty(tab)) {
      setDiscard(tab);
      return;
    }
    const next = tabs.filter((t) => t.id !== tab.id);
    if (!next.length) next.push(exampleTab());
    setTabs(next);
    if (current.id === tab.id) select(next.at(-1)!);
    setDiscard(null);
  }
  function create(from?: Draft) {
    if (readonly || repo.busy) return;
    seedFile.current = undefined;
    const base = from ? from.apiName + "_copy" : "new_transform";
    let name = base;
    for (let i = 2; tabs.some((t) => t.draft.apiName === name); i++)
      name = base + "_" + i;
    const tab = newTab(crypto.randomUUID(), {
      ...(from ?? {
        sql: "SELECT *\nFROM ",
        inputs: {},
        mode: "snapshot",
        checks: [],
      }),
      apiName: name,
      outputDatasetRef: "pipelines." + name,
    });
    if (from) tab.saved = { ...tab.saved, sql: "" };
    setTabs((prev) => [...prev, tab]);
    select(tab);
  }
  function addDataset(ref: string) {
    const { inputs, sql } = current.draft;
    edit({
      inputs: addInput(inputs, ref),
      sql: /\b(from|join)\s+$/i.test(sql)
        ? sql + "{{ input('" + ref + "') }}"
        : sql,
    });
  }
  return {
    tabs,
    readonly,
    current,
    patch,
    edit,
    select,
    acceptFile,
    open,
    opening,
    openError,
    close,
    discard,
    setDiscard,
    create,
    addDataset,
  };
}

export type CodeTabs = ReturnType<typeof useCodeTabs>;

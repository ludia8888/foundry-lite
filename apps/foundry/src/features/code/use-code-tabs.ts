import type { TransformSqlFile } from "@foundry-lite/sdk";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import { useCallback, useEffect, useRef, useState } from "react";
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

export function useCodeTabs() {
  const client = useFoundryLiteClient();
  const [params, setParams] = useSearchParams();
  const [tabs, setTabs] = useState<CodeTab[]>(() => [exampleTab()]);
  const [selected, setSelected] = useState("example");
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
    if (current.file?.runId) return;
    patch(current.id, { draft: { ...current.draft, ...change } });
  }
  const navigateTo = useCallback(
    (tab: CodeTab) => {
      const search = new URLSearchParams();
      if (tab.file) {
        search.set("file", tab.file.apiName);
        if (tab.file.runId) search.set("runId", tab.file.runId);
      }
      setParams(search, { replace: true });
    },
    [setParams],
  );
  function select(tab: CodeTab) {
    serial.current++;
    setOpening("");
    setOpenError(null);
    setSelected(tab.id);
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
  async function open(apiName: string, runId?: string, force = false) {
    const existing = tabs.find(
      (t) => t.file?.apiName === apiName && t.file.runId === (runId ?? null),
    );
    if (existing && !force) {
      select(existing);
      return;
    }
    const token = ++serial.current;
    setOpening(apiName);
    setOpenError(null);
    try {
      const data = await client.transforms.getSqlFile(apiName, runId);
      if (serial.current !== token) return;
      const tab = fileTab(data);
      if (existing && !isDirty(existing)) acceptFile(existing.id, data);
      else setTabs((prev) => [...prev, tab]);
      select(
        existing && !isDirty(existing) ? { ...tab, id: existing.id } : tab,
      );
    } catch (error) {
      if (serial.current === token) setOpenError(error);
    } finally {
      if (serial.current === token) setOpening("");
    }
  }
  const initialFile = params.get("file");
  const initialRun = params.get("runId");
  useEffect(() => {
    if (initialFile) void open(initialFile, initialRun || undefined);
    return () => {
      serial.current++;
    };
  }, [initialFile, initialRun]);
  const hasChanges = tabs.some(isDirty);
  useEffect(() => {
    if (!hasChanges) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [hasChanges]);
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

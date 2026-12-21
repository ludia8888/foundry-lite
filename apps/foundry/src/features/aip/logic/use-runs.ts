import { changedBinding, relabel } from "./bindings";
import type {
  AipLogicInputs,
  AipLogicRequest,
  AipLogicRun,
  AipLogicSummary,
  AipLogicCommand,
} from "@foundry-lite/sdk";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import { useEffect, useRef, useState } from "react";
import { useScreenQuery } from "@/lib/use-screen-query";
import { useCommandKey } from "../studio/common";
import type { Editor } from "./use-function";
import {
  argumentsFor,
  formatArgs,
  pendingTests,
  type RawInputs,
} from "./values";

// The API serializes dictionaries in canonical order. Array order is significant.
function signature(value: unknown) {
  return JSON.stringify(value, (_key, item: unknown) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return item;
    return Object.fromEntries(
      Object.entries(item).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    );
  });
}
type Trial = {
  revision: number;
  definition: string;
  ids: Record<number, string>;
};
type Active = { attempt: string; index?: number };
export function useRuns(editor: Editor) {
  const { ref, v, file, current, definition, dirty } = editor;
  const client = useFoundryLiteClient();
  const api = client.aip.logic;
  const [inputs, setInputs] = useState<RawInputs>({});
  const previous = useRef(definition.inputs);
  useEffect(() => {
    const next = definition.inputs;
    const moved = changedBinding(previous.current, next);
    previous.current = next;
    setInputs((raw) => {
      const updated = moved ? relabel(raw, moved.from, moved.to) : raw;
      const current = new Set(next.map((f) => f.name));
      return Object.fromEntries(
        Object.entries(updated).filter(([k]) => current.has(k)),
      );
    });
  }, [definition.inputs]);
  const [result, show] = useState<AipLogicRun | null>(null);
  const [active, mark] = useState<Active | null>(null);
  const [trial, recordTrial] = useState<Trial>();
  const [pending, wait] = useState(false);
  const [stopping, stop] = useState(false);
  const [error, fail] = useState<unknown>(null);
  const lock = useRef(false),
    operation = useRef(false);
  const sequence = useRef(0);
  const [debug, debuggerOpen] = useState(false);
  const key = useCommandKey(),
    change = useCommandKey();
  const recent = useScreenQuery(
    ["logic-runs", client.requestContext, ref],
    () => api.runs(ref),
  );
  const runs = recent.data?.runs ?? [];
  const mine = runs.find(
    (r) => r.attemptId === active?.attempt && r.status === "running",
  );
  const receipt = useRef<{ request: string; attempt: string } | null>(null);
  const tests = pendingTests(
    definition.tests?.length ?? 0,
    runs,
    file.revision,
  );
  const trialForVersion =
    dirty &&
    trial?.revision === file.revision &&
    trial.definition === signature(definition)
      ? trial.ids
      : {};
  const previewTests = new Map(
    runs.flatMap((row) =>
      row.testIndex !== null &&
      row.isPreview &&
      trialForVersion[row.testIndex] === row.id
        ? [[row.testIndex, row] as const]
        : [],
    ),
  );
  const hasPending =
    !!active ||
    result?.status === "running" ||
    runs.some((r) => r.status === "running");
  const obsolete =
    result &&
    (result.sourceRevision !== file.revision ||
      result.version !== file.version ||
      (result.isPreview
        ? signature(result.preview) !== signature(current.definition)
        : dirty));
  useEffect(() => {
    if (!hasPending) return;
    let live = true;
    let timer = window.setTimeout(poll, 1100);
    async function poll() {
      await recent.reload();
      if (live) timer = window.setTimeout(poll, 3700);
    }
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [hasPending, recent.reload]);
  useEffect(() => {
    if (result?.status !== "running" || pending || active || !recent.data)
      return;
    const latest = recent.data.runs.find((r) => r.id === result.id);
    if (latest?.status !== "running") void inspect(result.id);
  }, [recent.data, result?.id, result?.status, pending, !!active]);
  useEffect(
    () => () => {
      sequence.current++;
    },
    [],
  );
  function present(run: AipLogicRun) {
    show(run);
    if (run.canDebug && run.status !== "running" && run.status !== "cancelled")
      debuggerOpen(true);
  }
  function clear() {
    show(null);
    fail(null);
    debuggerOpen(false);
  }
  async function inspect(id: string) {
    if (lock.current || operation.current) return;
    const ticket = ++sequence.current;
    clear();
    wait(true);
    try {
      const selected = await api.run(id);
      if (sequence.current !== ticket) return;
      if (selected.ref !== ref) throw Error("이 함수의 실행 기록이 아닙니다.");
      present(selected);
      setInputs(formatArgs(selected.inputs));
    } catch (e) {
      if (sequence.current === ticket) fail(e);
    } finally {
      if (sequence.current === ticket) wait(false);
    }
  }
  async function execute(cmd: AipLogicRequest, ticket: number) {
    const request = JSON.stringify([ref, cmd]);
    if (receipt.current?.request !== request)
      receipt.current = { request, attempt: crypto.randomUUID() };
    const attemptId = receipt.current.attempt;
    mark({ attempt: attemptId, index: cmd.testIndex });
    const payload = { ...cmd, attemptId };
    const run = await api.execute(
      ref,
      payload,
      key.key("logic", [ref, payload]),
    );
    if (ticket !== sequence.current) return;
    present(run);
    if (cmd.testIndex !== undefined) {
      setInputs(formatArgs(run.inputs));
      if (run.isPreview && cmd.preview) {
        const def = signature(cmd.preview);
        const index = cmd.testIndex;
        recordTrial((last) => ({
          revision: run.sourceRevision,
          definition: def,
          ids: {
            ...(last?.revision === run.sourceRevision && last.definition === def
              ? last.ids
              : {}),
            [index]: run.id,
          },
        }));
      }
    }
    key.reset();
    receipt.current = null;
    await recent.reload();
    return run;
  }
  async function start(
    options: { test?: number; all?: boolean; override?: AipLogicInputs } = {},
  ) {
    if (lock.current || operation.current || editor.saving || pending) return;
    const ticket = ++sequence.current;
    lock.current = true;
    wait(true);
    clear();
    try {
      const base = { version: v, preview: dirty ? definition : undefined };
      if (options.all || options.test !== undefined) {
        const indexes = options.all
          ? (definition.tests ?? []).map((_, i) => i)
          : [options.test!];
        for (const index of indexes) {
          const run = await execute({ ...base, testIndex: index }, ticket);
          if (
            !run ||
            run.status === "cancelled" ||
            run.status === "running" ||
            ticket !== sequence.current
          )
            break;
        }
      } else {
        const args =
          options.override ?? argumentsFor(definition.inputs, inputs);
        await execute({ ...base, inputs: args }, ticket);
      }
    } catch (e) {
      if (sequence.current === ticket) {
        fail(e);
        void recent.reload();
      }
    } finally {
      if (sequence.current === ticket) {
        mark(null);
        wait(false);
        lock.current = false;
      }
    }
  }
  async function control(row: AipLogicSummary, target?: number) {
    if (operation.current) return;
    operation.current = true;
    fail(null);
    stop(true);
    try {
      const payload: AipLogicCommand =
        target === undefined
          ? { operation: "cancel", expectedRevision: row.revision }
          : { operation: "review", expectedRevision: row.revision, target };
      const updated = await api.update(
        row.id,
        payload,
        change.key("logic-control", [row.id, payload]),
      );
      if (target === undefined) {
        ++sequence.current;
        lock.current = false;
        mark(null);
        wait(false);
        key.reset();
        receipt.current = null;
      }
      present(updated);
      change.reset();
      await recent.reload();
    } catch (e) {
      fail(e);
      void recent.reload();
    } finally {
      stop(false);
      operation.current = false;
    }
  }
  return {
    inputs,
    setInputs,
    result,
    obsolete,
    active,
    mine,
    pending,
    stopping,
    error,
    fail,
    debug,
    debuggerOpen,
    tests,
    previewTests,
    runs,
    recent,
    inspect,
    start,
    control,
    clear,
  };
}
export type Runner = ReturnType<typeof useRuns>;

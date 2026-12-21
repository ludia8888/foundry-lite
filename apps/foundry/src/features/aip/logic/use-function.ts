import type {
  AipLogicDraft,
  AipLogicFile,
  AipLogicDefinition,
} from "@foundry-lite/sdk";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useScreenQuery } from "@/lib/use-screen-query";
import { useCommandKey } from "../studio/common";
import { validName } from "./values";

type Document = {
  name: string;
  description: string;
  definition: AipLogicDefinition;
};
type History = { past: Document[]; current: Document; future: Document[] };
function editorState(file: AipLogicFile): Document {
  const { name, description } = file;
  const definition: AipLogicDefinition = file.canReviewSource
    ? {
        ...file.definition,
        blocks: file.definition.blocks ?? [],
        inputs: file.definition.inputs ?? [],
        output: file.definition.output ?? "",
      }
    : {
        modelAlias: file.model.alias,
        inputs: file.definition.inputs ?? [],
        blocks: [],
        output: "",
      };
  return { name, description, definition };
}
export function useLogicFile(initial: AipLogicFile) {
  const client = useFoundryLiteClient();
  const [file, choose] = useState(initial);
  const [{ past, current, future }, set] = useState<History>(() => ({
    past: [],
    current: editorState(initial),
    future: [],
  }));
  const [error, fail] = useState<unknown>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [saving, busy] = useState(false);
  const lock = useRef(false);
  const cmd = useCommandKey();
  const ref = file.resource.sourceRef;
  const editable = file.canReviewSource && !file.isPublished;
  const v = file.version ?? file.revision;
  const catalog = useScreenQuery(
    ["logic-catalog", client.requestContext],
    () => client.ontology.catalog(),
    { enabled: editable },
  );
  const models = useScreenQuery(
    ["logic-models", client.requestContext],
    () => client.aip.models.list(),
    { enabled: editable },
  );
  const docs = useScreenQuery(
    ["logic-options", client.requestContext],
    () => client.aip.studio.list(),
    { enabled: editable },
  );
  const dirty = JSON.stringify(current) !== JSON.stringify(editorState(file));
  const definition = current.definition;
  const problems: string[] = [];
  if (editable) {
    const names = new Set<string>();
    for (const item of [...definition.inputs, ...definition.blocks]) {
      if (!validName(item.name)) {
        problems.push(
          "이름은 영문으로 시작하고 숫자와 밑줄을 사용할 수 있습니다.",
        );
        break;
      }
      if (names.has(item.name)) {
        problems.push("이름이 중복됩니다. " + item.name);
        break;
      }
      names.add(item.name);
    }
    for (const step of definition.blocks) {
      if (step.kind === "llm" && step.systemPrompt.includes("{{")) {
        problems.push(step.name + " 블록의 변수는 Task prompt에 넣으세요.");
      }
      if (
        step.kind === "llm" &&
        (!step.systemPrompt.trim() || !step.prompt.trim())
      )
        problems.push(
          step.name + " 블록의 Instructions와 Task prompt를 입력하세요.",
        );
    }
    if (!current.name.trim()) problems.push("파일 이름이 필요합니다.");
    if (!definition.blocks.some((b) => b.name === definition.output))
      problems.push("결과로 사용할 블록을 선택하세요.");
    if (!dirty) problems.push(...notes);
  }
  useEffect(() => {
    if (!dirty) return;
    function before(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = true;
    }
    window.addEventListener("beforeunload", before);
    return () => window.removeEventListener("beforeunload", before);
  }, [dirty]);
  function edit(change: Partial<Document>) {
    if (lock.current || !editable) return;
    fail(null);
    set((s) => ({
      past: [...s.past.slice(-69), s.current],
      current: { ...s.current, ...change },
      future: [],
    }));
  }
  function configure(changes: Partial<AipLogicDefinition>) {
    edit({ definition: { ...definition, ...changes } });
  }
  function undo() {
    if (lock.current || !past.length) return;
    set({
      past: past.slice(0, -1),
      current: past.at(-1)!,
      future: [current, ...future],
    });
  }
  function redo() {
    if (lock.current || !future.length) return;
    set({
      past: [...past, current],
      current: future[0],
      future: future.slice(1),
    });
  }
  function replace(next: AipLogicFile) {
    choose(next);
    set({ past: [], current: editorState(next), future: [] });
  }
  async function get(version?: number) {
    const next = await client.aip.studio.get(ref, { version });
    if (next.kind !== "logic" || next.resource.rid !== file.resource.rid)
      throw Error("함수가 이동했거나 삭제되었습니다.");
    return next;
  }
  async function reload(version?: number) {
    if (lock.current) return;
    lock.current = true;
    busy(true);
    fail(null);
    try {
      const next = await get(version);
      if (version !== undefined && editable && next.canReviewSource) {
        set((s) => ({
          past: [...s.past, s.current],
          current: editorState(next),
          future: [],
        }));
        toast.success(
          "이전 버전을 편집기에 불러왔습니다. 저장하면 새 버전이 됩니다.",
        );
      } else {
        replace(next);
        setNotes([]);
      }
    } catch (e) {
      fail(e);
    } finally {
      lock.current = false;
      busy(false);
    }
  }
  async function save(note = "") {
    if (lock.current || !editable || !current.name.trim()) return;
    lock.current = true;
    busy(true);
    fail(null);
    try {
      const payload: AipLogicDraft = {
        ...current,
        kind: "logic",
        name: current.name.trim(),
        expectedRevision: file.revision,
        projectId: file.resource.projectId,
        folderId: file.resource.folderId,
        note,
      };
      const receipt = await client.aip.studio.save(
        ref,
        payload,
        cmd.key("save", [ref, payload]),
      );
      const next = await get(receipt.revision);
      replace(next);
      cmd.reset();
      setNotes(receipt.problems);
      toast.success("버전 " + receipt.revision + " 저장됨");
      return next;
    } catch (e) {
      fail(e);
    } finally {
      lock.current = false;
      busy(false);
    }
  }
  return {
    file,
    current,
    ref,
    v,
    dirty,
    editable,
    undo,
    redo,
    canUndo: !!past.length,
    canRedo: !!future.length,
    edit,
    configure,
    definition,
    save,
    reload,
    error,
    fail,
    saving,
    problems,
    catalog: catalog.data,
    models: models.data?.models ?? [],
    modelError: models.error,
    catalogError: catalog.error,
    options:
      docs.data?.items.filter(
        (row) =>
          row.resourceType === "aip_publication" &&
          row.metadata.studioKind === "logic",
      ) ?? [],
  };
}
export type Editor = ReturnType<typeof useLogicFile>;

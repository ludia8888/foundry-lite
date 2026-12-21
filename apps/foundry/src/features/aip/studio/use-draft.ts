import { useCallback, useEffect, useRef, useState } from "react";
import type { AipAgentDefinition, AipStudioFile } from "@foundry-lite/sdk";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import { useScreenQuery } from "@/lib/use-screen-query";
import { toast } from "sonner";
import { useCommandKey } from "./common";
import type { EditableFile } from "./FileDialog";

export type DocumentState = {
  name: string;
  description: string;
  definition: AipAgentDefinition;
};
type Stack = {
  past: DocumentState[];
  current: DocumentState;
  future: DocumentState[];
};
function editable(file: EditableFile): DocumentState {
  return {
    name: file.name,
    description: file.description,
    definition: file.definition,
  };
}
function fresh(file: EditableFile): Stack {
  return { past: [], future: [], current: editable(file) };
}

export function findProblems(current: DocumentState) {
  const d = current.definition;
  const errors: string[] = [];
  if (!current.name.trim()) errors.push("파일 이름을 입력하세요.");
  if (!d.systemPrompt.trim())
    errors.push("System prompt에 에이전트가 수행할 일을 적어 주세요.");
  const known = new Set<string>();
  const sources = new Set<string>();
  for (const field of [...(d.inputs ?? []), ...(d.variables ?? [])]) {
    if (known.has(field.name)) errors.push("이름이 중복됩니다. " + field.name);
    if (!/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(field.name))
      errors.push("영문자로 시작하는 이름이 필요합니다. " + field.name);
    if ("kind" in field) {
      if (
        field.kind === "object" ||
        field.kind === "objectSet" ||
        field.kind === "selection"
      ) {
        if (!field.objectType)
          errors.push(field.name + "에 객체 유형이 필요합니다.");
        if (
          (field.kind === "object" ||
            (field.kind === "objectSet" && field.property)) &&
          (!field.input || !known.has(field.input))
        )
          errors.push(field.name + "의 입력을 선택하세요.");
      } else if (!field.source || !sources.has(field.source))
        errors.push(field.name + "에는 먼저 계산된 객체가 필요합니다.");
      if (field.kind === "links" && !field.linkType)
        errors.push(field.name + "의 연결을 선택하세요.");
      if (field.kind === "sum" && !field.property)
        errors.push("합계를 구할 숫자 속성을 선택하세요.");
      if (!["count", "sum"].includes(field.kind)) sources.add(field.name);
    }
    known.add(field.name);
  }
  for (const [, key] of (
    d.systemPrompt +
    "\n" +
    (d.initialMessage ?? "")
  ).matchAll(/\{\{\s*([\w]+)\s*\}\}/g)) {
    if (!known.has(key)) errors.push("연결되지 않은 참조가 있습니다. " + key);
  }
  if (d.completion === "output") {
    if (!d.initialMessage?.trim())
      errors.push("지정된 형식으로 답을 받으려면 첫 메시지가 필요합니다.");
    if (d.outputType === "struct" && !d.outputFields?.length)
      errors.push("출력 항목을 추가하세요.");
  }
  for (const tool of d.tools ?? []) {
    if (!tool.objectType || (tool.kind === "action" && !tool.actionType))
      errors.push(tool.name + " 설정을 마치세요.");
  }
  return [...new Set(errors)];
}

export function useDraft(file: EditableFile, refresh: () => Promise<void>) {
  const client = useFoundryLiteClient();
  const ref = file.resource.sourceRef;
  const [base, setBase] = useState(file);
  const [stack, setStack] = useState<Stack>(() => fresh(file));
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const key = useCommandKey();
  const models = useScreenQuery(["studio-models", client.requestContext], () =>
    client.aip.models.list(),
  );
  const ontology = useScreenQuery(["studio-types", client.requestContext], () =>
    client.ontology.catalog(),
  );
  const { current, past, future } = stack;
  const dirty = JSON.stringify(current) !== JSON.stringify(editable(base));
  const problems = findProblems(current);
  const model = models.data?.models.find(
    (m) => m.alias === current.definition.modelAlias,
  );
  if (!model && !models.isLoading)
    problems.push("사용할 수 있는 모델을 선택하세요.");
  function patch(update: Partial<DocumentState>) {
    if (lock.current) return;
    setError(null);
    setStack((s) => ({
      past: [...s.past.slice(-99), s.current],
      current: { ...s.current, ...update },
      future: [],
    }));
  }
  const configure = (d: Partial<AipAgentDefinition>) =>
    patch({ definition: { ...current.definition, ...d } });
  const undo = useCallback(
    () =>
      setStack((s) =>
        s.past.length
          ? {
              past: s.past.slice(0, -1),
              current: s.past.at(-1)!,
              future: [s.current, ...s.future],
            }
          : s,
      ),
    [],
  );
  const redo = useCallback(
    () =>
      setStack((s) =>
        s.future.length
          ? {
              past: [...s.past, s.current],
              current: s.future[0],
              future: s.future.slice(1),
            }
          : s,
      ),
    [],
  );
  function accept(saved: AipStudioFile) {
    if (!saved.canReviewSource) throw Error("편집 권한이 변경되었습니다.");
    setStack(fresh(saved));
    setBase(saved);
    setError(null);
  }
  async function revert(version?: number) {
    if (lock.current) return;
    setBusy(true);
    lock.current = true;
    try {
      const other = await client.aip.studio.get(ref, { version });
      if (other.kind === "logic" || !other.canReviewSource)
        throw Error("이 버전을 열 수 없습니다.");
      if (version) {
        setStack((s) => ({
          current: editable(other),
          past: [...s.past, s.current],
          future: [],
        }));
        setError(null);
        toast.info("선택한 버전을 열었습니다. 저장하면 새 버전이 됩니다.");
      } else {
        accept(other);
        key.reset();
        void refresh();
      }
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }
  async function save(note = "") {
    if (lock.current) return false;
    if (!current.name.trim()) {
      setError("파일 이름을 입력하세요.");
      return false;
    }
    setBusy(true);
    lock.current = true;
    setError(null);
    const request = {
      ...current,
      name: current.name.trim(),
      definition: {
        ...current.definition,
        suggestions: current.definition.suggestions
          ?.map((s) => s.trim())
          .filter(Boolean),
        initialMessage: current.definition.initialMessage?.trim() || undefined,
      },
      note,
      kind: base.kind,
      expectedRevision: base.revision,
      projectId: base.resource.projectId,
      folderId: base.resource.folderId,
    };
    try {
      const receipt = await client.aip.studio.save(
        ref,
        request,
        key.key("save", [ref, request]),
      );
      const next = await client.aip.studio.get(ref, {
        version: receipt.revision,
      });
      if (next.kind === "logic") throw Error("대화 파일을 선택하세요.");
      accept(next);
      key.reset();
      void refresh();
      toast.success("버전 " + receipt.revision + "을 저장했습니다.");
      return true;
    } catch (e) {
      setError(e);
      return false;
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }
  useEffect(() => {
    if (!dirty) return;
    function protect(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = true;
    }
    window.addEventListener("beforeunload", protect);
    return () => window.removeEventListener("beforeunload", protect);
  }, [dirty]);
  return {
    file,
    ref,
    base,
    current,
    d: current.definition,
    models: models.data?.models ?? [],
    model,
    catalog: ontology.data,
    catalogError: ontology.error,
    modelError: models.error,
    problems,
    dirty,
    busy,
    error,
    setError,
    undo,
    redo,
    canUndo: !!past.length,
    canRedo: !!future.length,
    patch,
    configure,
    save,
    revert,
    refresh,
    changedElsewhere: file.revision > base.revision,
  };
}
export type Editor = ReturnType<typeof useDraft>;

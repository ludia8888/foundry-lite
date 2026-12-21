import type {
  AipSelections,
  AipSessionView,
  AipStudioFile,
  AipSelectionInput,
} from "@foundry-lite/sdk";

export function slots(file: AipStudioFile): AipSelectionInput[] {
  if (!file.canReviewSource) return file.definition.selectionInputs ?? [];
  return (file.definition.variables ?? [])
    .filter((v) => v.kind === "selection")
    .map((v) => ({
      name: v.name,
      objectType: v.objectType ?? "",
      limit: v.limit ?? 5,
    }));
}

export type SelectionState = {
  bound?: AipSelections;
  text: Record<string, string>;
  set: (name: string, value: string) => void;
};

export function parseIds(value: string) {
  return value
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function groups(fields: AipSelectionInput[], state: SelectionState) {
  if (!fields.length) return undefined;
  return Object.fromEntries(
    fields.map((f) => [
      f.name,
      state.bound?.[f.name] ?? parseIds(state.text[f.name] ?? ""),
    ]),
  );
}

export function fromHistory(view: AipSessionView, field: string) {
  const data = view.events[0]?.data;
  const ids = data?.variables?.[field];
  if (!Array.isArray(ids)) return "";
  return ids
    .map(
      (id) => data.sources?.find((s) => s.contextId === id)?.object?.objectId,
    )
    .filter(Boolean)
    .join("\n");
}

export function SelectionInputs({
  file,
  view,
  state,
  locked,
}: {
  file: AipStudioFile;
  view?: AipSessionView;
  state: SelectionState;
  locked: boolean;
}) {
  return (
    <>
      {slots(file).map((field) => {
        const chosen = state.bound?.[field.name];
        const value = view
          ? fromHistory(view, field.name)
          : (chosen?.join("\n") ?? state.text[field.name] ?? "");
        const ids = parseIds(value);
        return (
          <label key={field.name}>
            <span>
              {field.name}{" "}
              <small>
                {field.objectType} · {ids.length}/{field.limit}
              </small>
            </span>
            <textarea
              aria-label={field.name + " object IDs"}
              rows={3}
              disabled={locked || !!chosen}
              value={value}
              placeholder="한 줄에 객체 ID 한 개"
              onChange={(e) => state.set(field.name, e.currentTarget.value)}
            />
            <small>
              {ids.length > field.limit
                ? "선택 한도를 초과했습니다."
                : chosen
                  ? "업무 화면에서 선택한 객체입니다."
                  : "빈 목록이면 이 변수로 객체를 읽지 않습니다."}
            </small>
          </label>
        );
      })}
    </>
  );
}

import type {
  AipInputs,
  AipSelections,
  AipSessionView,
  AipStudioFile,
} from "@foundry-lite/sdk";
import { slots } from "@/features/aip/studio/SelectionInputs";
import type { RuntimeState } from "./runtime-state";
import { type ChatbotConfig, outputFields, workshopType } from "./chat-config";

type Bound = {
  inputs: AipInputs;
  sets: AipSelections;
  labels: string[];
  issues: string[];
};

function setIds(
  state: RuntimeState,
  result: Bound,
  file: AipStudioFile,
  config: ChatbotConfig,
) {
  for (const slot of slots(file)) {
    const link = config.selections?.[slot.name];
    if (!link) continue;
    const table = state.tables.get(link.tableId);
    const ids =
      link.output === "selected"
        ? [...(table?.checked ?? [])].sort()
        : table?.active
          ? [table.active]
          : [];
    if (!table || table.objectType !== slot.objectType)
      result.issues.push(slot.objectType + " 표를 불러올 수 없습니다.");
    if (ids.length > slot.limit)
      result.issues.push(
        slot.name + "에서 최대 " + slot.limit + "개까지 선택하세요.",
      );
    if (!ids.length)
      result.issues.push(
        slot.objectType +
          " 표에서 " +
          (link.output === "active"
            ? "현재 행을 선택하세요."
            : "대상 행을 체크하세요."),
      );
    result.sets[slot.name] = ids;
    if (ids.length)
      result.labels.push(
        slot.objectType +
          " · " +
          ids.slice(0, 3).join(", ") +
          (ids.length > 3 ? " 외 " + (ids.length - 3) + "건" : ""),
      );
  }
}

export function readChatState(
  state: RuntimeState,
  file: AipStudioFile,
  config: ChatbotConfig,
): Bound {
  const result: Bound = { inputs: {}, sets: {}, labels: [], issues: [] };
  for (const field of file.definition.inputs ?? []) {
    const link = config.inputs?.[field.name];
    if (!link) continue;
    const value =
      "tableId" in link
        ? state.tables.get(link.tableId)?.active
        : state.variables[link.variableId];
    if (value === undefined || value === null || value === "") {
      result.issues.push(field.name + "에 연결한 값을 먼저 선택하세요.");
      continue;
    }
    if (
      typeof value !== workshopType(field.type) ||
      (field.type === "integer" && !Number.isSafeInteger(value))
    ) {
      result.issues.push(field.name + " 입력 형식을 확인하세요.");
      continue;
    }
    result.inputs[field.name] = value as AipInputs[string];
    result.labels.push(field.name + " · " + String(value).slice(0, 60));
  }
  setIds(state, result, file, config);
  if (Object.values(result.sets).flat().length > 20)
    result.issues.push("선택한 객체를 20건 이하로 줄여 주세요.");
  return result;
}

export function outputs(
  view: AipSessionView,
  file: AipStudioFile,
  config: ChatbotConfig,
) {
  const values = new Map<string, AipInputs[string]>();
  const response = view.events
    .filter((e) => e.type === "assistantMessage")
    .at(-1)?.data;
  const user = view.events.filter((e) => e.type === "userMessage").at(-1)?.data;
  if (config.lastUser && user?.message !== undefined)
    values.set(config.lastUser, user.message);
  if (config.lastAssistant && response?.message !== undefined)
    values.set(config.lastAssistant, response.message);
  for (const field of outputFields(file.definition)) {
    const id = config.outputs?.[field.name];
    const value = response?.output?.[field.name];
    if (id && value !== undefined && typeof value === workshopType(field.type))
      values.set(id, value);
  }
  return values;
}

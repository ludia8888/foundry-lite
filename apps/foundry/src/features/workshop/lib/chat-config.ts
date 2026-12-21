import type { AipAgentInterface, AipScalar } from "@foundry-lite/sdk";

export type TableBinding = { tableId: string; output: "active" | "selected" };
export type ChatbotConfig = {
  sourceRef: string;
  version?: number;
  showReasoning?: boolean;
  inputs?: Record<string, { variableId: string } | { tableId: string }>;
  selections?: Record<string, TableBinding>;
  outputs?: Record<string, string>;
  textbox?: string;
  lastAssistant?: string;
  lastUser?: string;
};
export function workshopType(kind: AipScalar) {
  return kind === "double" || kind === "integer" ? "number" : kind;
}
export function outputFields(definition: AipAgentInterface) {
  if (definition.completion !== "output") return [];
  if (definition.outputType === "struct") return definition.outputFields ?? [];
  return [{ name: "value", type: definition.outputType ?? "string" }];
}

"""TypeScript contracts for typed AIP Logic definitions, private executions and controlled proposals."""

TYPES = """
export type AipLogicScalar = AipScalar | "date" | "timestamp";
export type AipLogicValue = string | number | boolean;
export type AipLogicData = AipLogicValue | AipLogicValue[] | null;
export type AipLogicInputs = Record<string, AipLogicData>;
export type AipLogicInput = {
  name: string; type: AipLogicScalar | "object"; collection?: "list" | "array" | "set";
  description?: string; required?: boolean; default?: AipLogicData; objectType?: string; properties?: string[];
};
export type AipLogicExpression = { literal: AipLogicValue | AipLogicValue[] } | { template: string }
  | { ref: string; property?: string; type?: AipLogicScalar };
export type AipLogicBranch = { blocks?: AipLogicBlock[]; value?: AipLogicExpression; skipEdits?: true };
export type AipLogicTransform = "add" | "subtract" | "multiply" | "divide" | "trim" | "uppercase"
  | "lowercase" | "count" | "sum" | "minimum" | "maximum" | "first" | "last" | "arrayToList"
  | "join" | "concat" | "coalesce";
export type AipLogicComparison = "equals" | "notEquals" | "isEmpty" | "isPresent" | "contains"
  | "greater" | "less" | "greaterOrEqual" | "lessOrEqual";
export type AipLogicParameters = Record<string, AipLogicExpression>;
export type AipLogicBlock = { name: string } & (
  | { kind: "variable"; type: AipLogicScalar; collection?: "array" | "list"; value: AipLogicExpression }
  | { kind: "property"; source: string; property: string; type: AipLogicScalar }
  | { kind: "transform"; op: AipLogicTransform; args: AipLogicExpression[] }
  | { kind: "condition"; op: AipLogicComparison; left: AipLogicExpression; right?: AipLogicExpression;
      yes: AipLogicBranch; no: AipLogicBranch }
  | { kind: "loop"; source: AipLogicExpression; index: string; element: string; body: AipLogicBranch }
  | { kind: "llm"; type: AipScalar; systemPrompt: string; prompt: string; temperature?: number;
      maxOutputTokens?: number; citations?: boolean; searchDocuments?: boolean; tools?: AipAgentTool[] }
  | { kind: "action"; actionType: string; target: string; parameters?: AipLogicParameters }
  | { kind: "function"; function: string; version: string; type: AipLogicScalar;
      arguments?: AipLogicParameters; resultKey?: string; collection?: "list" | "array" }
  | { kind: "logic"; ref: string; version: number; type: AipLogicScalar;
      arguments?: AipLogicParameters; collection?: "list" | "array" }
);
export type AipLogicTest = {
  name: string; inputs: AipLogicInputs;
  expect?: { kind: "equals" | "contains" | "between" | "succeeds"; value?: AipLogicData; upper?: number };
};
export type AipLogicInterface = { modelAlias: string; inputs: AipLogicInput[] };
export type AipLogicDefinition = AipLogicInterface & {
  blocks: AipLogicBlock[]; output: string; tests?: AipLogicTest[];
};
export type AipLogicDraft = AipFileTarget & {
  kind: "logic"; definition: AipLogicDefinition; expectedRevision: number; description?: string;
};
export type AipLogicFile = Omit<AipStudioFile, "kind" | "canReviewSource" | "definition"> & { kind: "logic" } & (
  | { canReviewSource: true; definition: AipLogicDefinition }
  | { canReviewSource: false; definition: AipLogicInterface }
);
export type AipAuthoredFile = AipLogicFile | AipStudioFile;
export type AipLogicRequest = {
  version: number; inputs?: AipLogicInputs; preview?: AipLogicDefinition; testIndex?: number; attemptId?: string;
};
export type AipLogicCommand = { expectedRevision: number } & (
  | { operation: "cancel" }
  | { operation: "review"; target: number }
);
export type AipLogicSummary = Omit<AipSessionInfo, "origin" | "appState" | "status"> & {
  origin: "logic"; status: "running" | "failed" | "completed" | "cancelled";
  canDebug: boolean; isPreview: boolean; testIndex: number | null; passed: boolean | null; attemptId: string | null;
  elapsedMs: number | null; blockCount: number | null;
  usage: { modelCalls?: number; inputTokens?: number; outputTokens?: number };
};
export type AipLogicStep = {
  name: string; path: string; kind: AipLogicBlock["kind"]; elapsedMs: number; status: "succeeded" | "failed";
  code?: string; arguments?: unknown[]; parameters?: Record<string, unknown>; output?: unknown; truncated?: boolean;
  systemPrompt?: string; tools?: AipAgentTool[];
  modelRunId?: string; modelAlias?: string; tool?: AipSessionEvent["data"]["tool"]; references?: string[];
  callee?: Record<string, unknown>; function?: Record<string, unknown>; selected?: "then" | "else";
  operation?: string; iterations?: number; validation?: string; applied?: false;
};
export type AipLogicEdit = {
  actionType: string; objectType: string; objectId: string; expectedObjectVersion: number; path: string;
  parameters: Record<string, unknown>; applied: false; sourceRun: string | null; canRequestReview: boolean;
  review: { reviewId: string; proposalId: string; status: "pending_review"; applied: false } | null;
};
export type AipLogicRun = AipLogicSummary & {
  inputs: AipLogicInputs; output: unknown; reason: string | null; proposals: AipLogicEdit[];
  trace?: AipLogicStep[]; truncated?: boolean; sources?: AipSessionSource[];
  modelTraces?: (AipSessionTrace & { runId: string })[]; model?: AipModelPin;
  dependencies?: Record<string, unknown>[]; preview?: AipLogicDefinition | null;
};
export type AipLogicHistory = { runs: AipLogicSummary[]; scope: "user"; historyHours: number };
""".strip("\n").splitlines()

DECLARATIONS = """
    logic: {
      runs(ref: string): Promise<AipLogicHistory>;
      execute(ref: string, payload: AipLogicRequest, options: AipWriteOptions): Promise<AipLogicRun>;
      run(runId: string): Promise<AipLogicRun>;
      update(runId: string, payload: AipLogicCommand, options: AipWriteOptions): Promise<AipLogicRun>;
    };
""".strip("\n").splitlines()

IMPLEMENTATION = """
      logic: {
        runs: (ref) => request<AipLogicHistory>("/api/aip/logic/functions/" + encodeURIComponent(ref) + "/runs"),
        execute: (ref, payload, options) => request<AipLogicRun>(
          "/api/aip/logic/functions/" + encodeURIComponent(ref) + "/runs", studioCommand(payload, options)),
        run: (runId) => request<AipLogicRun>("/api/aip/logic/runs/" + encodeURIComponent(runId)),
        update: (runId, payload, options) => request<AipLogicRun>(
          "/api/aip/logic/runs/" + encodeURIComponent(runId) + "/operations", studioCommand(payload, options)),
      },
""".strip("\n").splitlines()

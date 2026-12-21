"""Strongly typed Studio documents, private sessions and caller-supplied command keys."""

TYPES = """
export type AipStudioKind = "agent" | "chatbot";
export type AipScalar = "string" | "integer" | "double" | "boolean";
export type AipParameter = {
  name: string; type: AipScalar; description?: string; required?: boolean;
};
export type AipVariable = {
  name: string; kind: "object" | "objectSet" | "selection" | "count" | "sum" | "links";
  input?: string; objectType?: string; source?: string; linkType?: string;
  property?: string; properties?: string[]; limit?: number;
};
export type AipAgentTool = {
  name: string; kind: "lookup" | "search" | "action"; objectType: string;
  description?: string; actionType?: string; properties?: string[];
};
export type AipAgentInterface = {
  selectionInputs?: AipSelectionInput[];
  inputs?: AipParameter[]; completion?: "open" | "output"; outputType?: AipScalar | "struct";
  outputFields?: AipParameter[]; citations?: boolean; welcomeMessage?: string;
  suggestions?: string[]; placeholder?: string;
};
export type AipPdfContext = { versionIds: string[]; mode: "full" | "relevant" };
export type AipThreadOptions = {
  retention?: "24h" | "indefinite"; instructions?: string; temperature?: number; pdfContext?: AipPdfContext;
};
export type AipThreadPdf = {
  versionId: string; title: string; path: string; version: number; setId: string; setName: string;
  pages: number; characters: number; byteSize: number; createdAt: string;
  classification: "public" | "internal"; isSupported: boolean;
};
export type AipThreadCatalog = {
  documents: AipThreadPdf[]; embeddingModel: string | null;
  sets: Array<{ id: string; namespace: string; name: string; classification: "public" | "internal" }>;
};
export type AipThreadInfo = AipSessionInfo & {
  title: string; name: string; messageCount: number; model: AipModelPin; retention: "24h" | "indefinite";
};
export type AipDeletedThread = { id: string; isDeleted: boolean; deletedAt: string };
export type AipAgentDefinition = AipAgentInterface & {
  systemPrompt: string; initialMessage?: string; modelAlias: string;
  variables?: AipVariable[]; tools?: AipAgentTool[]; temperature?: number;
  maxOutputTokens?: number; searchDocuments?: boolean; pdfContext?: AipPdfContext;
};
export type AipFileTarget = {
  name: string; note?: string; projectId?: string | null; folderId?: string | null;
};
export type AipDraft = AipFileTarget & {
  description?: string; kind: AipStudioKind; definition: AipAgentDefinition; expectedRevision: number;
};
export type AipPublication = AipFileTarget & {
  sourceRef: string; sourceRevision: number; expectedVersion: number;
};
export type AipStudioReceipt = {
  ref: string; rid: string; projectId: string; revision: number; version: number | null;
  path: string; hash: string; problems: string[];
};
export type AipRevision = {
  revision?: number; sourceRevision?: number; version?: number; hash?: string;
  name?: string; note: string; createdAt: string; author: string;
};
export type AipModelPin = Pick<AipModelChoice, "alias" | "modelId" | "revision">;
export type AipStudioFile = {
  resource: ResourceItem; kind: AipStudioKind; name: string; description: string;
  revision: number; version: number | null; sourceRef: string | null; model: AipModelPin;
  isPublished: boolean; history: AipRevision[]; publications: ResourceItem[];
} & (
  | { canReviewSource: true; definition: AipAgentDefinition }
  | { canReviewSource: false; definition: AipAgentInterface & { hasInitialMessage: boolean } }
);
export type AipSessionOrigin = "preview" | "manager" | "workshop" | "assist" | "evals" | "threads";
export type AipAssistSettings = { expectedVersion: number; expectedRevision: number; isEnabled: boolean };
export type AipAssistReceipt = {
  rid: string; projectId: string; version: number; assistRevision: number; assistEnabled: boolean;
};
export type AipStudioUsage = {
  sessions: number; users: number; responses: number; failures: number;
  inputTokens: number; outputTokens: number; helpful: number; unhelpful: number;
};
export type AipStudioMonitoring = {
  from: string; through: string; isTruncated: boolean; limit: number;
  overall: AipStudioUsage;
  daily: (AipStudioUsage & { date: string })[];
  byOrigin: (AipStudioUsage & { origin: AipSessionOrigin })[];
  byVersion: (AipStudioUsage & { version: number })[];
};
export type AipSessionStatus = "open" | "running" | "failed" | "completed" | "cancelled";
export type AipSessionInfo = {
  id: string; ref: string; status: AipSessionStatus; origin: AipSessionOrigin; creator: string;
  createdAt: string; updatedAt: string; version: number | null; sourceRevision: number;
  revision: number; activeRunId: string | null;
  appState?: { inputs: AipInputs; selections: AipSelections };
};
export type AipSelectionInput = { name:string; objectType:string; limit:number };
export type AipSelections = Record<string,string[]>;
export type AipWorkshopSession = { sourceRef:string; widgetId:string; version:number; isPreview:boolean };
export type AipInputs = Record<string, string | number | boolean>;
export type AipStartSession = {
  version: number; inputs?: AipInputs; origin: AipSessionOrigin;
  deferInitial?: boolean; previewDefinition?: AipAgentDefinition;
  screenId?: string; modelAlias?: string; thread?: AipThreadOptions;
  workshop?: AipWorkshopSession; selections?: AipSelections;
};
export type AipRating = "positive" | "negative" | "clear";
export type AipSessionOperation =
  | { operation: "message"; message: string }
  | { operation: "cancel" | "retry" | "initial" }
  | { operation: "review"; target: number }
  | { operation: "feedback"; target: number; rating: AipRating; message?: string };
export type AipSessionChange = { expectedRevision: number } & AipSessionOperation;
export type AipSessionSource = {
  contextId: string; ref: string; version: string; hash: string; score: number; method: string;
  kind: string; excerpt?: string;
  pdf?: { title: string; page: number; versionId: string };
  guide?: { title: string; screenId: string; officialUrl: string };
  object?: {
    objectId: string; objectType: string; objectVersion: number; properties: Record<string, unknown>;
  };
};
export type AipSessionTrace = {
  traceId?: string; requestId?: string; status?: string; startedAt?: string; completedAt?: string;
  modelRevision?: string; contextHash?: string;
  events?: Array<{ type: string; at: string; sequence: number }>;
  models?: Array<{
    attempt: number; provider: string; status: string; latencyMs: number;
    inputTokens: number; outputTokens: number;
  }>;
  tools?: Array<{
    name: string; status: string; authorization: string; startedAt: string; completedAt: string;
  }>;
};
export type AipSessionEvent = {
  sequence: number; createdAt: string; runId: string | null;
  type: "sessionCreated" | "userMessage" | "assistantMessage" | "runFailed" | "feedback"
    | "sessionCancelled" | "reviewRequested";
  summary: { status: AipSessionStatus } & Record<string, unknown>;
  data: {
    workshop?: AipWorkshopSession;
    thread?: AipThreadOptions; pdfDocuments?: AipThreadPdf[]; pdfMode?: "full" | "relevant";
    inputs?: AipInputs; variables?: Record<string, unknown>; isPreviewOfChanges?: boolean; message?: string;
    reviewId?: string; proposalId?: string; actionType?: string; applied?: false;
    reason?: string; target?: number; rating?: AipRating;
    output?: AipInputs | null; sources?: AipSessionSource[]; references?: string[];
    tool?: { kind: string; name: string; arguments: Record<string, unknown>; result: Record<string, unknown> } | null;
    model?: string; trace?: AipSessionTrace;
  };
};
export type AipSessionView = {
  session: AipSessionInfo; name: string; model: AipModelPin;
  kind: AipStudioKind; events: AipSessionEvent[]; isHistorical: boolean;
};
export type AipWriteOptions = { idempotencyKey: string };
function studioCommand(payload: unknown, options: AipWriteOptions): RequestInit {
  const key = requireIdempotencyKey(options?.idempotencyKey, "aip.studio");
  return {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": key },
    body: JSON.stringify(payload),
  };
}
""".strip("\n").splitlines()

DECLARATIONS = """
    threads: {
      list(): Promise<{ threads: AipThreadInfo[] }>;
      documents(): Promise<AipThreadCatalog>;
      delete(id: string, payload: { expectedRevision: number }, options: AipWriteOptions): Promise<AipDeletedThread>;
    };
    studio: {
      list(): Promise<{ items: ResourceItem[] }>;
      get(ref: string, options?: { version?: number; before?: number }): Promise<AipAuthoredFile>;
      save(ref: string, payload: AipDraft | AipLogicDraft, options: AipWriteOptions): Promise<AipStudioReceipt>;
      publish(ref: string, payload: AipPublication, options: AipWriteOptions): Promise<AipStudioReceipt>;
      setAssist(ref: string, payload: AipAssistSettings, options: AipWriteOptions): Promise<AipAssistReceipt>;
      monitoring(ref: string, days?: number): Promise<AipStudioMonitoring>;
      sessions(ref: string, workshop?: AipWorkshopSession): Promise<{ sessions: AipSessionInfo[] }>;
      start(ref: string, payload: AipStartSession, options: AipWriteOptions): Promise<AipSessionView>;
      session(id: string, through?: number): Promise<AipSessionView>;
      update(id: string, payload: AipSessionChange, options: AipWriteOptions): Promise<AipSessionView>;
    };
""".strip("\n").splitlines()

IMPLEMENTATION = """
      threads: {
        list: () => request<{ threads: AipThreadInfo[] }>("/api/aip/threads"),
        documents: () => request<AipThreadCatalog>("/api/aip/threads/documents"),
        delete: (sessionId, payload, options) => request<AipDeletedThread>(
          "/api/aip/threads/" + encodeURIComponent(sessionId) + "/delete", studioCommand(payload, options)),
      },
      studio: {
        list: () => request<{ items: ResourceItem[] }>("/api/aip/studio/files"),
        get: (ref, options) => {
          const params = new URLSearchParams();
          if (options?.version !== undefined) params.set("version", String(options.version));
          if (options?.before !== undefined) params.set("before", String(options.before));
          const query = params.size > 0 ? "?" + params.toString() : "";
          return request<AipAuthoredFile>("/api/aip/studio/files/" + encodeURIComponent(ref) + query);
        },
        save: (ref, payload, options) => request<AipStudioReceipt>(
          "/api/aip/studio/files/" + encodeURIComponent(ref) + "/versions", studioCommand(payload, options)),
        publish: (ref, payload, options) => request<AipStudioReceipt>(
          "/api/aip/studio/files/" + encodeURIComponent(ref) + "/publish", studioCommand(payload, options)),
        setAssist: (ref, payload, options) => request<AipAssistReceipt>(
          "/api/aip/studio/files/" + encodeURIComponent(ref) + "/assist", studioCommand(payload, options)),
        monitoring: (ref, days = 30) => request<AipStudioMonitoring>(
          "/api/aip/studio/files/" + encodeURIComponent(ref) + "/monitoring?days=" + encodeURIComponent(days)),
        sessions: (ref, workshop) => request<{ sessions: AipSessionInfo[] }>(
          "/api/aip/studio/files/" + encodeURIComponent(ref) + "/sessions" + (workshop
            ? "?workshopRef=" + encodeURIComponent(workshop.sourceRef)
              + "&widgetId=" + encodeURIComponent(workshop.widgetId)
              + "&appVersion=" + encodeURIComponent(workshop.version)
              + "&isPreview=" + encodeURIComponent(workshop.isPreview)
            : "")),
        start: (ref, payload, options) => request<AipSessionView>(
          "/api/aip/studio/files/" + encodeURIComponent(ref) + "/sessions", studioCommand(payload, options)),
        session: (id, through) => request<AipSessionView>(
          "/api/aip/studio/sessions/" + encodeURIComponent(id)
            + (through === undefined ? "" : "?through=" + encodeURIComponent(through))),
        update: (id, payload, options) => request<AipSessionView>(
          "/api/aip/studio/sessions/" + encodeURIComponent(id) + "/events", studioCommand(payload, options)),
      },
""".strip("\n").splitlines()

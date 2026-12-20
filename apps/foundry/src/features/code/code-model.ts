import type {
  Dataset,
  TransformSchedulerDecision,
  TransformSqlFile,
  TransformSqlRegisterRequest,
  TransformSqlPreviewRequest,
} from "@foundry-lite/sdk";

/** IDE 좌측 트리에 노출할 등록된 SQL transform 항목. */
export type RegisteredTransform = {
  apiName: string;
  transformId: string;
  outputDatasetRef: string;
  mode: string;
  reason: string;
  due: boolean;
  activeRunId: string | null;
  lastSuccessfulRunId: string | null;
};

export function toRegisteredTransform(
  decision: TransformSchedulerDecision,
): RegisteredTransform {
  return {
    apiName: decision.apiName,
    transformId: decision.transformId,
    outputDatasetRef: decision.outputDatasetRef,
    mode: decision.mode,
    reason: decision.reason,
    due: decision.due,
    activeRunId: decision.activeRunId,
    lastSuccessfulRunId: decision.lastSuccessfulRunId,
  };
}

/** dataset ref (`namespace.name`)로 /datasets 프리뷰 딥링크 경로를 만든다. */
export function datasetPreviewHref(
  datasetRef: string,
  version?: string | null,
): string {
  const params = new URLSearchParams({ ref: datasetRef });
  if (version) params.set("version", version);
  return "/datasets?" + params;
}

export function datasetRef(dataset: Dataset): string {
  return `${dataset.namespace}.${dataset.name}`;
}

/** 트리에서 namespace별로 데이터셋을 묶는다. */
export function groupDatasetsByNamespace(
  datasets: readonly Dataset[],
): Array<{ namespace: string; datasets: Dataset[] }> {
  const byNamespace = new Map<string, Dataset[]>();
  for (const dataset of datasets) {
    const bucket = byNamespace.get(dataset.namespace) ?? [];
    bucket.push(dataset);
    byNamespace.set(dataset.namespace, bucket);
  }
  return [...byNamespace.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([namespace, items]) => ({
      namespace,
      datasets: items.sort((a, b) => a.name.localeCompare(b.name)),
    }));
}

/** transform SQL 안에서 선언 입력을 참조하는 플랫폼 placeholder 문법. */
export function inputPlaceholder(ref: string): string {
  return `{{ input('${ref}') }}`;
}

/** 선언된 inputs 맵에서 SQL이 참조하지 않는 미사용 ref를 찾아 경고에 사용한다. */
export function unreferencedInputs(
  sql: string,
  inputs: Readonly<Record<string, string>>,
): string[] {
  return Object.values(inputs).filter((ref) => !inputRefs(sql).has(ref));
}

/** SQL이 실제 참조하는 입력만 빌드 payload로 전달한다. */
export function referencedInputs(
  sql: string,
  inputs: Readonly<Record<string, string>>,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(inputs).filter(([, ref]) => inputRefs(sql).has(ref)),
  );
}

const SQL_KEYWORDS = new Set([
  "select",
  "from",
  "where",
  "group",
  "by",
  "order",
  "having",
  "limit",
  "join",
  "left",
  "right",
  "inner",
  "outer",
  "full",
  "on",
  "as",
  "and",
  "or",
  "not",
  "in",
  "is",
  "null",
  "distinct",
  "count",
  "sum",
  "avg",
  "min",
  "max",
  "case",
  "when",
  "then",
  "else",
  "end",
  "union",
  "all",
  "with",
  "cast",
  "coalesce",
  "over",
  "partition",
  "asc",
  "desc",
  "between",
  "like",
  "exists",
  "offset",
]);

type Token = {
  text: string;
  kind: "keyword" | "string" | "comment" | "input" | "number" | "plain";
};

/**
 * mono 에디터용 경량 SQL 토크나이저.
 * (전체 파서가 아니라 키워드/문자열/주석/입력 placeholder를 색으로 구분하는 하이라이터)
 */
export function tokenizeSql(sql: string): Token[] {
  const tokens: Token[] = [];
  const pattern =
    /(\{\{\s*input\('[^']*'\)\s*\}\})|(--[^\n]*)|('(?:[^'\\]|\\.)*')|(\b\d+(?:\.\d+)?\b)|([A-Za-z_][A-Za-z0-9_]*)|(\s+)|([^\s])/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(sql)) !== null) {
    const [text, input, comment, str, num, word] = match;
    if (input) tokens.push({ text, kind: "input" });
    else if (comment) tokens.push({ text, kind: "comment" });
    else if (str) tokens.push({ text, kind: "string" });
    else if (num) tokens.push({ text, kind: "number" });
    else if (word && SQL_KEYWORDS.has(word.toLowerCase()))
      tokens.push({ text, kind: "keyword" });
    else tokens.push({ text, kind: "plain" });
  }
  return tokens;
}

/** acceptance user flow 시작용 기본 SQL: clean.orders 대상 SELECT. */
export const SAMPLE_SQL = `SELECT
  order_id,
  amount,
  region
FROM {{ input('clean.orders') }}
WHERE amount > 500`;

/** 실패 케이스 재현용 잘못된 SQL (존재하지 않는 컬럼). */
export const FAILING_SQL = `SELECT nonexistent_column
FROM {{ input('clean.orders') }}`;

export function inputRefs(sql: string) {
  return new Set(
    [...sql.matchAll(/\{\{\s*input\('([^']+)'\)\s*\}\}/g)].map((m) => m[1]),
  );
}

export function addInput(inputs: Record<string, string>, ref: string) {
  if (Object.values(inputs).includes(ref)) return inputs;
  const key = ref.replace(/[^A-Za-z0-9]+/g, "_") || "input";
  let alias = key;
  for (let i = 2; Object.hasOwn(inputs, alias); i++) alias = key + "_" + i;
  return { ...inputs, [alias]: ref };
}
export type CodePanel =
  | "preview"
  | "build"
  | "changes"
  | "history"
  | "issues"
  | "inputs"
  | "scheduler";
export type Draft = Required<
  Omit<TransformSqlRegisterRequest, "expectedRevision">
>;
export type CodeTab = {
  id: string;
  draft: Draft;
  saved: Draft;
  file: TransformSqlFile | null;
  pinned: Record<string, string>;
};
export function draftFrom({
  apiName,
  sql,
  inputs,
  outputDatasetRef,
  checks,
  mode,
}: Draft): Draft {
  return { apiName, sql, inputs, outputDatasetRef, checks, mode };
}
export function newTab(id: string, draft: Draft): CodeTab {
  return { id, draft, saved: draft, file: null, pinned: {} };
}
export function exampleTab(): CodeTab {
  return newTab("example", {
    apiName: "orders_over_500",
    sql: SAMPLE_SQL,
    inputs: { clean_orders: "clean.orders" },
    outputDatasetRef: "pipelines.orders_over_500",
    mode: "snapshot",
    checks: [],
  });
}
export function fileTab(
  file: TransformSqlFile,
  id = crypto.randomUUID() as string,
): CodeTab {
  const draft = draftFrom(file);
  const versions = file.history.find(
    (h) => h.runId === file.runId,
  )?.inputVersions;
  return { id, draft, saved: draft, file, pinned: versions || {} };
}
export function isDirty(tab: CodeTab) {
  return (
    JSON.stringify(draftFrom(tab.draft)) !==
    JSON.stringify(draftFrom(tab.saved))
  );
}
export function sourceLink(file: TransformSqlFile) {
  const params = new URLSearchParams({ file: file.apiName });
  if (file.runId) params.set("runId", file.runId);
  return "/code?" + params;
}

export function previewRequest(
  tab: CodeTab,
  sampleRows: number,
): TransformSqlPreviewRequest {
  const { sql, inputs } = tab.draft;
  const active = referencedInputs(sql, inputs);
  const versions = Object.fromEntries(
    Object.values(active).flatMap((ref) =>
      tab.pinned[ref] ? [[ref, tab.pinned[ref]]] : [],
    ),
  );
  return { sql, inputs: active, sampleRows, versions, limit: 200 };
}
export function definition(tab: CodeTab): TransformSqlRegisterRequest {
  const { draft, file } = tab;
  const inputs = referencedInputs(draft.sql, draft.inputs);
  // Keep an intentionally declared dependency from the source unless the user explicitly removed it.
  for (const [alias, ref] of Object.entries(file?.inputs ?? {})) {
    if (draft.inputs[alias] === ref && !inputRefs(file!.sql).has(ref))
      inputs[alias] = ref;
  }
  return {
    ...draft,
    apiName: draft.apiName.trim(),
    outputDatasetRef: draft.outputDatasetRef.trim(),
    inputs,
    expectedRevision:
      file && file.apiName === draft.apiName.trim() ? file.revision : "absent",
  };
}
export function draftProblems(draft: Draft) {
  const errors: string[] = [];
  if (!draft.apiName.trim()) errors.push("API 이름을 입력하세요.");
  if (!/^[^\s.]+\.[^\s.][^\s]*$/.test(draft.outputDatasetRef.trim()))
    errors.push("출력은 namespace.name 형식으로 입력하세요.");
  if (!draft.sql.trim()) errors.push("실행할 SQL을 작성하세요.");
  for (const ref of inputRefs(draft.sql)) {
    if (!Object.values(draft.inputs).includes(ref))
      errors.push(ref + " 데이터셋을 왼쪽 탐색기에서 입력으로 추가하세요.");
    if (ref === draft.outputDatasetRef.trim())
      errors.push("입력과 출력은 서로 다른 데이터셋이어야 합니다.");
  }
  return errors;
}

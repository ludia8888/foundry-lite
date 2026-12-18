import type { PipelineSchemaColumn } from "@foundry-lite/sdk";

export const MAX_RULES = 32;
export const comparisons = {
  eq: "=  같음",
  ne: "≠  다름",
  gt: ">  초과",
  ge: "≥  이상",
  lt: "<  미만",
  le: "≤  이하",
  contains: "포함",
  is_null: "값이 비어 있음",
  not_null: "값이 있음",
} as const;
export type Comparison = keyof typeof comparisons;
export type LiteralKind = "string" | "number" | "boolean";
export type ConditionDraft = {
  column: string;
  operator: Comparison;
  valueType: LiteralKind;
  value: string;
  nullSafe: boolean;
};
export type PredicateDraft = {
  match: "all" | "any";
  conditions: ConditionDraft[];
};

export function isPresence(op: Comparison) {
  return op === "is_null" || op === "not_null";
}
export function isEquality(op: Comparison) {
  return op === "eq" || op === "ne";
}
export function newCondition(column?: PipelineSchemaColumn): ConditionDraft {
  const kind = column?.type.toLowerCase() ?? "";
  const valueType =
    /^(u?int|tinyint|smallint|bigint|integer|double|decimal|float|number|real|numeric|long|short)/.test(
      kind,
    )
      ? "number"
      : /^(bool|boolean)$/.test(kind)
        ? "boolean"
        : "string";
  return {
    column: column?.name ?? "",
    operator: "eq",
    valueType,
    value: valueType === "boolean" ? "true" : "",
    nullSafe: true,
  };
}

export function readPredicate(
  data: Record<string, unknown>,
  schema: readonly PipelineSchemaColumn[] = [],
): PredicateDraft {
  const raw = Array.isArray(data.conditions) ? data.conditions : [];
  return {
    match: data.match === "any" ? "any" : "all",
    conditions: raw.length
      ? raw.map(
          (row): ConditionDraft => ({
            column: String(row?.column ?? ""),
            operator: Object.hasOwn(comparisons, row?.operator)
              ? row.operator
              : "eq",
            valueType:
              row?.valueType === "number" || row?.valueType === "boolean"
                ? row.valueType
                : "string",
            value: String(row?.value ?? ""),
            nullSafe: row?.nullSafe !== false,
          }),
        )
      : [newCondition(schema[0])],
  };
}

export function predicateIssue(
  draft: PredicateDraft,
  schema: readonly PipelineSchemaColumn[] = [],
) {
  if (!draft.conditions.length || draft.conditions.length > MAX_RULES)
    return "조건은 1개부터 32개까지 설정할 수 있습니다.";
  for (const [index, rule] of draft.conditions.entries()) {
    const prefix = index + 1 + "번 조건의 ";
    if (
      !/^[A-Za-z_][A-Za-z_0-9]*$/.test(rule.column) ||
      rule.column.toLowerCase() === "securityenvelope" ||
      (schema.length && !schema.some((c) => c.name === rule.column))
    )
      return prefix + "입력 열을 확인하세요.";
    if (isPresence(rule.operator)) continue;
    if (
      rule.valueType === "number" &&
      (!/^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)([eE][+-]?[0-9]+)?$/.test(
        rule.value.trim(),
      ) ||
        !Number.isFinite(Number(rule.value)))
    )
      return prefix + "숫자를 입력하세요.";
    if (
      rule.valueType === "string" &&
      (rule.value.includes("{{") ||
        rule.value.includes("}}") ||
        rule.value.includes("\0") ||
        rule.value.length > 1024)
    )
      return prefix + "문자열을 확인하세요.";
    if (rule.valueType === "boolean" && !["true", "false"].includes(rule.value))
      return prefix + "참 또는 거짓을 선택하세요.";
    if (
      rule.operator === "contains"
        ? rule.valueType !== "string"
        : !isEquality(rule.operator) && rule.valueType !== "number"
    )
      return prefix + "비교 유형을 확인하세요.";
  }
  return null;
}

export function predicatePatch(draft: PredicateDraft) {
  return {
    match: draft.match,
    conditions: draft.conditions.map(
      ({ column, operator, valueType, value, nullSafe }) => {
        if (isPresence(operator)) return { column, operator };
        return {
          column,
          operator,
          valueType,
          value:
            valueType === "number"
              ? Number(value)
              : valueType === "boolean"
                ? value === "true"
                : value,
          ...(isEquality(operator) ? { nullSafe } : {}),
        };
      },
    ),
  };
}

export function changeOperator(
  rule: ConditionDraft,
  operator: Comparison,
): ConditionDraft {
  const kind =
    isPresence(operator) || isEquality(operator)
      ? rule.valueType
      : operator === "contains"
        ? "string"
        : "number";
  return {
    ...rule,
    operator,
    valueType: kind,
    value: kind === rule.valueType ? rule.value : "",
  };
}

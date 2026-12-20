import type {
  ActionPlanRequest,
  ActionValidationResponse,
  GenericObject,
} from "@foundry-lite/sdk";
import {
  useFoundryLiteClient,
  type FoundryLiteActionFormView,
  type FoundryLiteOntologyActionView,
} from "@foundry-lite/sdk/react";
import { useEffect, useMemo, useState } from "react";
import { useScreenQuery } from "@/lib/use-screen-query";

export type CheckProblem = { field?: string; message: string };

function fieldIssues(form: FoundryLiteActionFormView) {
  const problems: CheckProblem[] = [];
  for (const field of form.parameterFields) {
    if (!field.isVisible) continue;
    if (field.constraintError)
      problems.push({ field: field.name, message: field.constraintError });
    else if (field.isRequired && !field.hasValue)
      problems.push({
        field: field.name,
        message: field.label + " 항목을 입력하세요.",
      });
  }
  return problems;
}

export function responseIssues(
  result: ActionValidationResponse,
  action: string,
  request: ActionPlanRequest,
): CheckProblem[] {
  const { target } = result;
  if (
    result.actionApiName !== action ||
    target?.objectType !== request.target.objectType ||
    target.objectId !== request.target.objectId ||
    target.expectedObjectVersion !== request.expectedObjectVersion
  )
    return [
      { message: "대상과 확인 결과가 일치하지 않습니다. 다시 열어 주세요." },
    ];
  if (
    target.currentObjectVersion !== null &&
    target.currentObjectVersion !== request.expectedObjectVersion
  )
    return [
      {
        message:
          "다른 사람이 변경한 항목입니다. 최신 내용을 불러온 뒤 확인하세요.",
      },
    ];
  const issues: CheckProblem[] = [
    ...target.issues,
    ...result.submissionCriteria,
  ].map(({ message }) => ({ message }));
  for (const [field, value] of Object.entries(result.parameters)) {
    for (const problem of value.issues)
      issues.push({ field, message: problem.message });
    if (value.result !== "VALID" && !value.issues.length)
      issues.push({ field, message: "입력값을 확인하세요." });
  }
  if (
    !issues.length &&
    (result.result !== "VALID" ||
      target.result !== "VALID" ||
      result.submissionCriteriaEvaluation?.status === "FAILED")
  )
    return [{ message: "입력값 또는 현재 상태가 실행 조건과 맞지 않습니다." }];
  return issues;
}

/** Only validate a form that is allowed to use the direct action API.
 * Pilot owns its own action route. An editor preview makes no action request. */
export function useActionCheck(
  action: FoundryLiteOntologyActionView,
  object: GenericObject,
  form: FoundryLiteActionFormView,
  canValidate: boolean,
) {
  const client = useFoundryLiteClient();
  const request: ActionPlanRequest = useMemo(
    () => ({
      target: { objectType: object.objectType, objectId: object.objectId },
      expectedObjectVersion: object.objectVersion,
      params: form.params,
    }),
    [object.objectType, object.objectId, object.objectVersion, form.params],
  );
  const local = fieldIssues(form);
  const eligible = canValidate && form.canSubmitAction && !local.length;
  const snapshot = useMemo(
    () => ({
      name: action.apiName,
      key: form.idempotencyKey,
      request,
      eligible,
    }),
    [action.apiName, form.idempotencyKey, request, eligible],
  );
  const [settled, setSettled] = useState<typeof snapshot | null>(null);
  useEffect(() => {
    if (!eligible) return;
    const timer = window.setTimeout(() => setSettled(snapshot), 300);
    return () => window.clearTimeout(timer);
  }, [eligible, snapshot]);

  const enabled = eligible && snapshot === settled;
  const lookup = useScreenQuery(
    ["workshop-check", snapshot],
    async () =>
      responseIssues(
        await client.actions.validate(action.apiName, request),
        action.apiName,
        request,
      ),
    { enabled },
  );
  const checking =
    eligible && (!enabled || lookup.isLoading || lookup.isRefreshing);
  const error = lookup.error;
  const failed = !!error;
  const issues: CheckProblem[] = local.length
    ? local
    : failed
      ? [
          {
            message:
              error.status === 403
                ? "실행 권한이 없습니다. 접근 권한을 확인하세요."
                : "실행 조건을 확인하지 못했습니다. 다시 시도하세요.",
          },
        ]
      : (lookup.data ?? []);
  const ready =
    eligible && !checking && !failed && !!lookup.data && issues.length === 0;
  return {
    checking,
    issues,
    failed,
    reload: lookup.reload,
    ready,
    blocked: !form.canSubmitAction || (canValidate && !ready),
  };
}

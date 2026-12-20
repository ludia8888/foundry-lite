import {
  idempotencyKey,
  type ActionBatchSelection,
  type ActionBatchPreview,
  type GenericObject,
  type ReviewedBatchRequest,
} from "@foundry-lite/sdk";
import {
  useFoundryLiteClient,
  useFoundryLiteProvidedActionForm,
  useFoundryLiteMutation,
  type FoundryLiteOntologyActionView as Action,
  type FoundryLiteOntologyObjectView as View,
} from "@foundry-lite/sdk/react";
import { useRef, useState } from "react";
import { useActionRows } from "./use-action-rows";
import { batchSelection } from "../lib/action-selection";

type Attempt = { request: ReviewedBatchRequest; key: string };

function validReview(
  selection: ActionBatchSelection,
  result: ActionBatchPreview,
) {
  return (
    result.objectType === selection.objectType &&
    result.targets.length === selection.targets.length &&
    result.targets.every((row, i) => {
      const item = selection.targets[i];
      return (
        row.objectId === item.objectId &&
        row.expectedObjectVersion === item.expectedObjectVersion
      );
    })
  );
}

export function useGroupAction(
  action: Action,
  view: View,
  rows: GenericObject[],
  version?: string,
  initialTable = false,
  pin?: () => void,
) {
  const client = useFoundryLiteClient();
  const form = useFoundryLiteProvidedActionForm(action);
  const pending = useRef<Attempt | null>(null);
  const [proposal, setProposal] = useState<ActionBatchSelection | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const check = useFoundryLiteMutation(
    async (request: ActionBatchSelection) => {
      const plan = await client.actions.previewBatch(action.apiName, request);
      if (!validReview(request, plan))
        throw new Error("확인 결과와 대상이 일치하지 않습니다.");
      return plan;
    },
    { lockKey: () => "objects.preview." + action.apiName },
  );

  const apply = useFoundryLiteMutation(
    (attempt: Attempt) =>
      client.actions.applyBatch(action.apiName, attempt.request, {
        idempotencyKey: attempt.key,
      }),
    {
      lockKey: () => "objects.group." + action.apiName,
    },
  );

  const busy = check.isRunning || apply.isRunning;
  function invalidate() {
    pin?.();
    setProposal(null);
  }
  const table = useActionRows(
    action,
    rows,
    form.params,
    busy || submitted,
    invalidate,
    initialTable &&
      form.parameterFields.some((field) => field.isEditable && field.isVisible),
  );
  const plan =
    proposal && !check.isRunning && !check.error ? check.result : null;
  const changed = !!plan && (!version || plan.ontologyVersionId !== version);
  const valid =
    !!plan &&
    !changed &&
    plan.result === "VALID" &&
    !!plan.planHash &&
    plan.targets.every((row) => !row.code);
  const receipt = apply.result;
  const finished =
    receipt?.status === "succeeded" &&
    receipt.results.length === rows.length &&
    receipt.results.every(
      (item, i) =>
        item.objectId === rows[i].objectId &&
        item.newObjectVersion === rows[i].objectVersion + 1,
    );
  const retry = submitted && !receipt && !!apply.error && apply.retryable;
  const canReview =
    !busy &&
    !submitted &&
    (table.active
      ? table.ready
      : form.hasAllRequiredParameters && form.hasValidParameters);
  function edit(name: string, value: unknown) {
    if (busy || submitted) return;
    invalidate();
    form.setParam(name, value);
  }
  function review() {
    if (!canReview) return;
    const data = table.active
      ? table.selection(view.apiName)
      : batchSelection(view, rows, form.params);
    pin?.();
    setProposal(data);
    void check.execute(data);
  }
  function submit() {
    if (!valid || busy || (!retry && submitted) || !proposal || !plan?.planHash)
      return;
    if (!pending.current)
      pending.current = {
        key: idempotencyKey(action.apiName, "reviewed"),
        request: { ...proposal, expectedPlanHash: plan.planHash },
      };
    setSubmitted(true);
    void apply.execute(pending.current);
  }
  return {
    form,
    table,
    busy,
    valid,
    changed,
    plan,
    canReview,
    review,
    edit,
    submit,
    submitted,
    finished,
    receipt,
    retry,
    reviewError: proposal && !busy ? check.error : null,
    failure: !busy ? apply.error : null,
    checkRunning: check.isRunning,
    saving: apply.isRunning,
  };
}

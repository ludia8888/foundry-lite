import type { ActionBatchSelection, GenericObject } from "@foundry-lite/sdk";
import {
  foundryLiteActionFormView,
  type FoundryLiteOntologyActionView as Action,
  type FoundryLiteActionFormView,
} from "@foundry-lite/sdk/react";
import { useState, useMemo } from "react";
import { parseActionTable } from "../lib/action-table-csv";

type Value = string | boolean | number | null;
type Values = Record<string, Value>;

export type ActionRow = {
  object: GenericObject;
  form: FoundryLiteActionFormView;
  params: Values;
  valid: boolean;
};

const scalar = (value: unknown): value is Value =>
  value === null ||
  typeof value === "string" ||
  typeof value === "boolean" ||
  (typeof value === "number" && Number.isFinite(value));

function makeRow(
  action: Action,
  object: GenericObject,
  values: Record<string, unknown>,
): ActionRow {
  const params: Values = Object.fromEntries(
    Object.entries(values).filter((pair): pair is [string, Value] =>
      scalar(pair[1]),
    ),
  );
  const form = foundryLiteActionFormView(action, {
    targetObject: object,
    params,
  });
  const valid =
    form.hasValidParameters &&
    form.hasAllRequiredParameters &&
    form.isTargetObjectTypeMatched;
  return { object, form, params, valid };
}

/** Bind each edit to an object id. Sorting and paging affect the view only. */
export function useActionRows(
  action: Action,
  targets: GenericObject[],
  common: Record<string, unknown>,
  locked: boolean,
  invalidate: () => void,
  initialTable: boolean,
) {
  const [active, setActive] = useState(initialTable);
  const [draft, setDraft] = useState<ReadonlyMap<string, ActionRow> | null>(
    () =>
      initialTable
        ? new Map(
            targets.map((object) => [
              object.objectId,
              makeRow(action, object, common),
            ]),
          )
        : null,
  );
  const rows = useMemo(
    () => (active && draft ? Array.from(draft.values()) : []),
    [active, draft],
  );
  const ready =
    rows.length > 0 &&
    rows.length === targets.length &&
    rows.every((item) => item.valid);
  function toggle(next: boolean) {
    if (locked || active === next) return;
    invalidate();
    if (next && !draft)
      setDraft(
        new Map(
          targets.map((object) => [
            object.objectId,
            makeRow(action, object, common),
          ]),
        ),
      );
    setActive(next);
  }

  function edit(id: string, name: string, value: unknown) {
    if (locked || !active || !draft || (value !== undefined && !scalar(value)))
      return;
    const row = draft.get(id);
    const field = row?.form.parameterFields.find((item) => item.name === name);
    if (!row || !field?.isVisible || !field.isEditable) return;
    invalidate();
    const next = makeRow(action, row.object, { ...row.params, [name]: value });
    setDraft(new Map(draft).set(id, next));
  }

  function fillMissing(name: string, sourceId: string) {
    if (locked || !active || !draft) return;
    const value = draft.get(sourceId)?.params[name];
    if (!scalar(value) || value === null || value === "") return;
    const next = new Map(draft);
    for (const row of rows) {
      const field = row.form.parameterFields.find((item) => item.name === name);
      if (field?.isVisible && field.isEditable && !field.hasValue)
        next.set(
          row.object.objectId,
          makeRow(action, row.object, { ...row.params, [name]: value }),
        );
    }
    invalidate();
    setDraft(next);
  }

  function previewCsv(text: string) {
    if (!active || !draft || locked) throw Error("입력표를 다시 열어 주세요.");
    const inputs = parseActionTable(text, rows);
    const next = rows.map((row) => {
      const candidate = makeRow(action, row.object, {
        ...row.params,
        ...inputs.get(row.object.objectId),
      });
      if (!candidate.valid) {
        const issue = candidate.form.parameterFields.find(
          (field) =>
            field.constraintError || (field.isRequired && !field.hasValue),
        );
        throw Error(
          row.object.objectId +
            " · " +
            (issue?.label ?? "입력값") +
            " 항목의 필수값과 입력 조건을 확인하세요.",
        );
      }
      return candidate;
    });
    return { original: rows, next };
  }

  function replaceCsv(change: ReturnType<typeof previewCsv>) {
    if (!active || !draft || locked || change.original !== rows) return false;
    invalidate();
    setDraft(new Map(change.next.map((row) => [row.object.objectId, row])));
    return true;
  }

  function selection(objectType: string): ActionBatchSelection {
    return {
      objectType,
      params: {},
      targets: rows.map(({ object, params }) => ({
        objectId: object.objectId,
        expectedObjectVersion: object.objectVersion,
        params: { ...params },
      })),
    };
  }
  return {
    active,
    ready,
    rows,
    toggle,
    edit,
    fillMissing,
    previewCsv,
    replaceCsv,
    selection,
  };
}

export type ActionRowsState = ReturnType<typeof useActionRows>;

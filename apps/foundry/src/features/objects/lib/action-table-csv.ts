import { foundryLiteActionScalarError } from "@foundry-lite/sdk/action-values";
import type { FoundryLiteActionParameterField as Field } from "@foundry-lite/sdk/react";

export const ACTION_CSV_BYTES = 1024 * 1024;
const maxRows = 500;
const maxFields = 64;
const keyHeaders = ["objectId", "expectedObjectVersion"];

type InputField = Pick<
  Field,
  "name" | "label" | "isVisible" | "isEditable" | "dataType"
>;
type Item = {
  object: { objectId: string; objectVersion: number };
  form: { parameterFields: InputField[] };
};
export type ImportedCells = Map<string, Record<string, unknown>>;

/** Parse one bounded comma-separated document. Unbalanced quotes or extra
 * text after a quoted field are errors, never a reason to skip a record. */
export function readActionCsv(text: string): string[][] {
  const raw = text.replace(/^\uFEFF/, "");
  if (!raw.length) throw Error("빈 파일입니다.");
  if (
    raw.length > ACTION_CSV_BYTES ||
    new TextEncoder().encode(raw).byteLength > ACTION_CSV_BYTES
  )
    throw Error("파일은 1MB까지만 읽을 수 있습니다.");
  if (raw.includes("\0")) throw Error("UTF-8로 저장한 CSV 파일을 선택하세요.");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let ended = false;
  function finishCell() {
    if (row.length >= maxFields + 2)
      throw Error("한 파일에는 입력 열을 64개까지 넣을 수 있습니다.");
    row.push(field);
    field = "";
    ended = false;
  }
  function finishRow() {
    if (rows.length >= maxRows + 1)
      throw Error("한 번에 500개 항목까지 가져올 수 있습니다.");
    finishCell();
    rows.push(row);
    row = [];
  }
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (raw[i + 1] === '"') {
        field += '"';
        i++;
      } else {
        quoted = false;
        ended = true;
      }
    } else if (c === ",") finishCell();
    else if (c === "\r" || c === "\n") {
      if (c === "\r" && raw[i + 1] === "\n") i++;
      finishRow();
    } else if (ended || (c === '"' && field.length)) {
      throw Error(rows.length + 1 + "번째 행의 따옴표를 확인하세요.");
    } else if (c === '"') quoted = true;
    else field += c;
  }
  if (quoted) throw Error("마지막 따옴표가 닫히지 않았습니다.");
  if (row.length || field.length || ended) finishRow();
  return rows;
}

function editable(item: Item) {
  return item.form.parameterFields.filter((f) => f.isVisible && f.isEditable);
}
function fieldsFor(rows: Item[]) {
  if (!rows.length || rows.length > maxRows)
    throw Error("선택한 항목을 확인하세요.");
  const fields = editable(rows[0]);
  const labels = [...keyHeaders, ...fields.map((f) => f.name)];
  if (
    fields.length < 1 ||
    fields.length > maxFields ||
    new Set(labels).size !== labels.length
  )
    throw Error("이 작업은 CSV 입력을 지원하지 않습니다.");
  for (const row of rows) {
    const options = editable(row);
    if (
      options.length !== fields.length ||
      options.some(
        (item, i) =>
          item.name !== fields[i].name || item.dataType !== fields[i].dataType,
      )
    )
      throw Error("행마다 입력 항목이 다른 작업은 화면에서 직접 입력하세요.");
  }
  return labels;
}

function quote(value: string): string {
  if (/^\s*[=+\-@＝＋－＠]/u.test(value) || /[\0\t\r\n]/.test(value))
    throw Error(
      "스프레드시트에서 다른 값으로 열릴 수 있는 ID나 열 이름이 있습니다. 직접 입력하세요.",
    );
  return /[",]/.test(value) ? '"' + value.replace(/"/g, '""') + '"' : value;
}

/** Include identity, pinned versions and empty input cells only. */
export function actionCsvTemplate(rows: Item[]): string {
  const columns = fieldsFor(rows);
  const blank = columns.slice(2).map(() => "");
  const entries = [
    columns,
    ...rows.map(({ object }) => [
      object.objectId,
      String(object.objectVersion),
      ...blank,
    ]),
  ];
  const text =
    "\uFEFF" +
    entries.map((values) => values.map(quote).join(",")).join("\r\n") +
    "\r\n";
  if (new TextEncoder().encode(text).byteLength > ACTION_CSV_BYTES)
    throw Error("양식이 1MB를 넘습니다. 선택한 항목을 줄여 주세요.");
  return text;
}

function convert(value: string, field: InputField, line: number): unknown {
  const { dataType: type } = field;
  const invalid = () =>
    Error(line + "번째 행의 " + field.label + " 값이 올바르지 않습니다.");
  if (!value) return undefined;
  let parsed: unknown = value;
  if (type === "boolean") {
    if (!/^(true|false)$/i.test(value)) throw invalid();
    parsed = value.toLowerCase() === "true";
  } else if (type === "integer" || type === "long") {
    if (!/^[+-]?\d+$/.test(value)) throw invalid();
    parsed = Number(value);
    if (!Number.isSafeInteger(parsed)) throw invalid();
  } else if (type === "float" || type === "double") {
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value))
      throw invalid();
    parsed = Number(value);
    if (!Number.isFinite(parsed)) throw invalid();
  } else if (!["date", "timestamp", "string", "decimal"].includes(type))
    throw invalid();
  if (foundryLiteActionScalarError(type, parsed)) throw invalid();
  return parsed;
}

export function parseActionTable(text: string, rows: Item[]): ImportedCells {
  const columns = fieldsFor(rows);
  const [labels, ...data] = readActionCsv(text);
  const index = new Map(labels.map((name, i) => [name, i]));
  if (
    labels.length !== columns.length ||
    columns.some((name) => !index.has(name))
  )
    throw Error(
      "양식의 열 이름을 바꾸거나 삭제할 수 없습니다. 양식을 다시 내려받으세요.",
    );
  if (data.length !== rows.length)
    throw Error(
      "현재 선택한 " + rows.length + "개 항목을 각각 한 번씩 포함하세요.",
    );
  const known = new Map(rows.map((item) => [item.object.objectId, item]));
  const result: ImportedCells = new Map();
  for (const [i, cells] of data.entries()) {
    const n = i + 2;
    if (cells.length !== columns.length)
      throw Error(n + "번째 행의 열 개수를 확인하세요.");
    const get = (key: string) => cells[index.get(key)!];
    const id = get("objectId");
    const row = known.get(id);
    if (!row) throw Error(n + "번째 행은 선택한 항목이 아닙니다.");
    if (result.has(id)) throw Error(n + "번째 행에 중복된 ID가 있습니다.");
    if (get("expectedObjectVersion") !== String(row.object.objectVersion))
      throw Error(
        n + "번째 행의 버전이 다릅니다. 최신 양식으로 다시 입력하세요.",
      );
    const values = editable(row).map((field) => [
      field.name,
      convert(get(field.name), field, n),
    ]);
    result.set(id, Object.fromEntries(values));
  }
  return result;
}

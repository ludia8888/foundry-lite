import type { Dataset, DatasetSqlResult } from "@foundry-lite/sdk";

export type SqlDraft = {
  mode?: "object";
  sql: string;
  versions: Record<string, string>;
  sampleRows: number | null;
  limit: number;
};
export type SqlSelection = { start: number; end: number };
const qualified = /^[\p{L}\p{N}_-]{1,160}\.[\p{L}\p{N}_-]{1,160}$/u;
const reserved = new Set(
  "all and as by case create date distinct end except false from full group having inner insert intersect join left limit not null offset on or order outer right select table then time true union update user using values when where with".split(
    " ",
  ),
);

export function identifier(value: string) {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(value) &&
    !reserved.has(value.toLowerCase())
    ? value
    : '"' + value.replaceAll('"', '""') + '"';
}

export function datasetName(ref: string) {
  return ref.split(".").map(identifier).join(".");
}

export function scratch(ref = "", version = ""): SqlDraft {
  const valid = qualified.test(ref);
  return {
    sql: valid ? "SELECT *\nFROM " + datasetName(ref) + ";" : "",
    versions: valid && version ? { [ref]: version } : {},
    sampleRows: null,
    limit: 1000,
  };
}

type Statement = SqlSelection & { text: string };

function quotedEnd(text: string, start: number) {
  const quote = text[start];
  for (let i = start + 1; i < text.length; i++) {
    if (text[i] !== quote) continue;
    if (text[i + 1] !== quote) return i + 1;
    i++;
  }
  return text.length;
}

function blockEnd(text: string, start: number) {
  let depth = 1;
  for (let i = start + 2; i < text.length; i++) {
    if (text.startsWith("/*", i)) {
      depth++;
      i++;
    } else if (text.startsWith("*/", i)) {
      if (--depth === 0) return i + 2;
      i++;
    }
  }
  return text.length;
}

// Only selects a range in the editor. The server parses and authorizes each read independently.
export function statements(text: string) {
  const parts: Statement[] = [];
  let start = 0;
  let code = false;
  const emit = (end: number) => {
    if (code) parts.push({ start, end, text: text.slice(start, end).trim() });
    start = end + 1;
    code = false;
  };
  for (let i = 0; i < text.length; ) {
    if (text.startsWith("--", i)) {
      const end = text.indexOf("\n", i + 2);
      i = end < 0 ? text.length : end + 1;
    } else if (text.startsWith("/*", i)) {
      i = blockEnd(text, i);
    } else if (text[i] === ";") {
      emit(i++);
    } else if (text[i] === "'" || text[i] === '"' || text[i] === "\u0060") {
      code = true;
      i = quotedEnd(text, i);
    } else {
      const tag =
        text[i] === "$"
          ? text.slice(i).match(/^\$(?:[a-zA-Z_]\w*)?\$/)?.[0]
          : null;
      if (tag) {
        const end = text.indexOf(tag, i + tag.length);
        i = end < 0 ? text.length : end + tag.length;
        code = true;
      } else {
        code ||= !/\s/.test(text[i]);
        i++;
      }
    }
  }
  emit(text.length);
  return parts;
}

export function queriesToRun(
  text: string,
  selection: SqlSelection,
  all = false,
) {
  if (!all && selection.start !== selection.end) {
    return statements(text.slice(selection.start, selection.end)).map(
      (s) => s.text,
    );
  }
  const parts = statements(text);
  if (all) return parts.map((s) => s.text);
  const current =
    parts.find((part) => selection.start <= part.end) ?? parts.at(-1);
  return current ? [current.text] : [];
}

export function suggestionsFor(
  text: string,
  cursor: number,
  datasets: Dataset[],
  columns: Array<{ name: string; type: string }>,
) {
  const before = text.slice(0, cursor);
  const token = before.match(/[\p{L}\p{N}_.-]*$/u)?.[0] ?? "";
  const source = /\b(?:FROM|JOIN)\s+$/i.test(
    before.slice(0, cursor - token.length),
  );
  const tables = datasets.map((d) => {
    const ref = d.namespace + "." + d.name;
    return { label: ref, text: datasetName(ref), detail: "데이터셋" };
  });
  const fields = columns.map((c) => ({
    label: c.name,
    text: identifier(c.name),
    detail: c.type,
  }));
  const items = source ? tables : [...fields, ...tables];
  const found = items.filter((s) =>
    s.label.toLowerCase().includes(token.toLowerCase()),
  );
  return { start: cursor - token.length, items: found.slice(0, 40) };
}

export function usedVersions(result: DatasetSqlResult) {
  return Object.fromEntries(
    result.inputs.map((input) => [input.datasetRef, input.versionId]),
  );
}

export function chartValues(
  result: DatasetSqlResult,
  category: string,
  metric: string,
) {
  return result.rows.flatMap((row, i) => {
    const value = row[metric];
    return typeof value === "number" && Number.isFinite(value)
      ? [
          {
            label: category ? String(row[category] ?? "null") : String(i + 1),
            value,
          },
        ]
      : [];
  });
}

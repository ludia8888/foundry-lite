import type {
  SqlObjectCatalog,
  SqlObjectTable,
  SqlObjectJoin,
} from "@foundry-lite/sdk";
import type { SqlDraft } from "./sql-model";

const safeName = /^[A-Za-z_][A-Za-z_0-9]{0,159}$/;
const resource = /^ri\.ontology\.main\.(object-type|relation)\.[\w-]{1,160}$/;
const tablePattern =
  /\b(?:FROM|JOIN)\s+(?:(?:\x60main\x60|main)\s*\.\s*)?(?:\x60([^\x60]+)\x60|([\w]+))(?:\s+(?:AS\s+)?([\w]+))?/gi;

export function quoted(value: string) {
  return "\u0060" + value.replaceAll("\u0060", "\u0060\u0060") + "\u0060";
}
export function objectScratch(ref = ""): SqlDraft {
  const valid = safeName.test(ref) || resource.test(ref);
  return {
    mode: "object",
    sql: valid ? "SELECT *\nFROM " + quoted(ref) + ";" : "",
    limit: 1000,
    sampleRows: null,
    versions: {},
  };
}
export function objectTable(tables: SqlObjectTable[], value: string) {
  return tables.find(
    (t) => t.rid === value || (t.kind === "object" && t.apiName === value),
  );
}
export function queryTable(tables: SqlObjectTable[], sql: string) {
  const first = Array.from(sql.matchAll(tablePattern))[0];
  return first && objectTable(tables, first[1] ?? first[2]);
}
export function objectSuggestions(
  text: string,
  cursor: number,
  objects: SqlObjectTable[],
  selected?: SqlObjectTable,
) {
  const before = text.slice(0, cursor);
  const quotedSource = before.match(
    /\b(?:FROM|JOIN)\s+(?:(?:\x60main\x60|main)\s*\.\s*)?(\x60[^\n\x60]{0,160})$/iu,
  )?.[1];
  const match = before.match(/(?:([\w]+)\.)?(\x60?[\p{L}\p{N}_-]*)$/u);
  const token = quotedSource ?? match?.[2] ?? "";
  const filter = token.replace(/^\x60/, "").toLowerCase();
  const alias = match?.[1]?.toLowerCase();
  const start = cursor - token.length;
  const qualified = /\b(?:FROM|JOIN)\s+(?:\x60main\x60|main)\s*\.\s*$/i.test(
    before.slice(0, start),
  );
  const source =
    qualified || /\b(?:FROM|JOIN)\s+$/i.test(before.slice(0, start));
  const used = Array.from(text.matchAll(tablePattern));
  const from = alias
    ? used.find((m) => (m[3] ?? m[1] ?? m[2])?.toLowerCase() === alias)
    : undefined;
  const bound = from
    ? objectTable(objects, from[1] ?? from[2])
    : (selected ?? queryTable(objects, text));
  const properties = Object.entries(bound?.columns ?? {}).map(
    ([name, type]) => ({ label: name, text: quoted(name), detail: type }),
  );
  const tables = objects
    .filter((t) => !qualified || t.kind === "object")
    .map((t) => ({
      label: t.apiName,
      search: [t.displayName, t.apiName, t.rid].join(" "),
      text: quoted(qualified ? t.apiName : t.rid),
      detail: t.kind === "relation" ? "연결표" : "객체",
    }));
  const options = source
    ? tables
    : alias
      ? properties
      : [...properties, ...tables];
  return {
    start,
    items: options
      .filter((item) =>
        ("search" in item ? String(item.search) : item.label)
          .toLowerCase()
          .includes(filter),
      )
      .slice(0, 40),
  };
}

export function suggestedJoins(
  catalog: SqlObjectCatalog,
  source: SqlObjectTable,
) {
  return catalog.joins.flatMap((link) => {
    if (link.leftRid !== source.rid && link.rightRid !== source.rid) return [];
    const reverse = link.leftRid !== source.rid;
    const target = objectTable(
      catalog.tables,
      reverse ? link.leftRid : link.rightRid,
    );
    if (!target) return [];
    return [{ link, target, reverse }];
  });
}
export function joinedScratch(
  left: SqlObjectTable,
  right: SqlObjectTable,
  link: SqlObjectJoin,
  reverse: boolean,
): SqlDraft {
  const a = reverse ? link.rightKey : link.leftKey;
  const b = reverse ? link.leftKey : link.rightKey;
  const existing = new Set(
    Object.keys(left.columns).map((c) => c.toLowerCase()),
  );
  const add = Object.keys(right.columns)
    .filter((k) => k !== b)
    .slice(0, 6)
    .map((k) => {
      let alias = right.apiName + "_" + k;
      while (existing.has(alias.toLowerCase())) alias += "_";
      existing.add(alias.toLowerCase());
      return ",\n       b." + quoted(k) + " AS " + quoted(alias);
    });
  if (!add.length)
    add.push(
      ",\n       b." + quoted(b) + " AS " + quoted(right.apiName + "_key"),
    );
  return {
    ...objectScratch(),
    sql:
      "SELECT a.*" +
      add.join("") +
      "\nFROM " +
      quoted(left.rid) +
      " AS a\nLEFT JOIN " +
      quoted(right.rid) +
      " AS b\n  ON a." +
      quoted(a) +
      " = b." +
      quoted(b) +
      ";",
  };
}

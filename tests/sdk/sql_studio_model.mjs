import assert from "node:assert/strict";
import {
  chartValues,
  datasetName,
  identifier,
  queriesToRun,
  scratch,
  statements,
  suggestionsFor,
  usedVersions,
} from "../../apps/foundry/src/features/sql-studio/sql-model.ts";

assert.equal(scratch("clean.orders").sql, "SELECT *\nFROM clean.orders;");
assert.deepEqual(scratch("clean.orders", "v1").versions, {
  "clean.orders": "v1",
});
assert.deepEqual(scratch("order.x; DROP TABLE t", "v1"), scratch());
assert.equal(datasetName("my-data.order"), '"my-data"."order"');
assert.equal(identifier('a"b'), '"a""b"');
assert.equal(identifier("amount"), "amount");
assert.equal(identifier("select"), '"select"');
const first = "SELECT 'a;''b', \"semi;colon\" FROM a.t";
const second = "/*a; /* b */ c; */ SELECT $$x;y$$, $tag$;a$tag$";
const tail = "-- ignore ;\nSELECT 3";
const text = [first, second, tail, " /* empty */", "-- ignored"].join(";");
const at = (n) => ({ start: n, end: n });
assert.deepEqual(queriesToRun(text, at(0), true), [first, second, tail]);
assert.deepEqual(queriesToRun(text, at(first.length)), [first]);
assert.deepEqual(queriesToRun(text, at(first.length + 1)), [second]);
assert.deepEqual(queriesToRun(text, at(text.length)), [tail]);
assert.deepEqual(
  queriesToRun(text, {
    start: text.indexOf("SELECT 3"),
    end: text.indexOf("SELECT 3") + 8,
  }),
  ["SELECT 3"],
);
assert.deepEqual(queriesToRun("-- none\n; /*hi*/", at(0)), []);
assert.equal(statements("SELECT 'unfinished; SELECT 3").length, 1);
assert.equal(statements("SELECT 1 /* ; SELECT 2").length, 1);

const tables = [
  { namespace: "clean", name: "orders" },
  { namespace: "raw", name: "erp_orders" },
];
const cols = [
  { name: "order", type: "number" },
  { name: "order_id", type: "string" },
];
const from = "SELECT * FROM clean.or";
assert.deepEqual(suggestionsFor(from, from.length, tables, cols), {
  start: 14,
  items: [{ label: "clean.orders", text: "clean.orders", detail: "데이터셋" }],
});
assert.equal(
  suggestionsFor("SELECT ord", 10, tables, cols).items[0].text,
  '"order"',
);
const data = {
  inputs: [{ datasetRef: "clean.orders", versionId: "v1" }],
  rows: [
    { k: "A", n: -4 },
    { k: "B", n: 0 },
    { k: "C", n: null },
    { k: "D", n: Infinity },
    { k: "E", n: "2" },
  ],
};
assert.deepEqual(usedVersions(data), { "clean.orders": "v1" });
assert.deepEqual(chartValues(data, "k", "n"), [
  { label: "A", value: -4 },
  { label: "B", value: 0 },
]);

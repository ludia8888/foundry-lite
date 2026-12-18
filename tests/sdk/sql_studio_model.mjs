import assert from "node:assert/strict";
import {
  joinedScratch,
  objectScratch,
  objectSuggestions,
  queryTable,
  suggestedJoins,
} from "../../apps/foundry/src/features/sql-studio/object-sql-model.ts";
import {
  acceptReceipt,
  changed,
  fromWorksheet,
  isLocked,
  isStale,
  matches,
  startTask,
} from "../../apps/foundry/src/features/sql-studio/worksheet-state.ts";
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

const definition = {
  worksheet: { id: "ws", name: "Orders", head: 1, canEdit: true },
  document: scratch("clean.orders", "v1"),
  draft: null,
};
const original = fromWorksheet(definition);
const typed = {
  ...original,
  draft: { ...original.draft, sql: "SELECT region FROM clean.orders" },
};
const auto = { key: "autosave", kind: "draft", document: typed.draft };
const request = startTask(typed, auto);
const late = {
  ...request,
  draft: { ...typed.draft, sql: "SELECT region, amount FROM clean.orders" },
};
assert.equal(changed(original), false);
assert.equal(changed(typed), true);
assert.equal(startTask(late, auto), late);
assert.equal(
  matches(
    { ...typed.draft, versions: { "foo.bar": "v1", "clean.orders": "v2" } },
    { ...typed.draft, versions: { "clean.orders": "v2", "foo.bar": "v1" } },
  ),
  true,
);
const receipt = { worksheetId: "ws", draftRevision: "d1", version: 1 };
assert.equal(acceptReceipt(late, { ...auto, key: "previous" }, receipt), late);
assert.equal(
  acceptReceipt(late, auto, { ...receipt, worksheetId: "different" }),
  late,
);
const accepted = acceptReceipt(late, auto, receipt);
assert.equal(accepted.file.synced, typed.draft);
assert.equal(accepted.file.revision, "d1");
assert.equal(accepted.draft, late.draft);
assert.equal(changed(accepted), true);
const manual = { key: "manual", kind: "save", document: late.draft };
const waiting = startTask(late, manual);
const queued = acceptReceipt(waiting, auto, receipt);
assert.equal(queued.file.busy.key, manual.key);
assert.equal(queued.file.busy.document, late.draft);
const finalReceipt = { worksheetId: "ws", draftRevision: null, version: 2 };
const saved = acceptReceipt(queued, manual, finalReceipt);
assert.equal(saved.file.info.head, 2);
assert.equal(saved.file.saved, late.draft);
assert.equal(changed(saved), false);
const stale = fromWorksheet({
  ...definition,
  worksheet: { ...definition.worksheet, head: 2 },
  draft: { baseVersion: 1, revision: "stale", document: typed.draft },
});
assert.equal(isStale(stale.file), true);
assert.equal(isLocked(stale.file), true);
assert.equal(startTask(stale, manual), stale);
const discard = { kind: "discard", key: "discard", document: stale.file.saved };
const cleared = acceptReceipt(startTask(stale, discard), discard, finalReceipt);
assert.equal(isStale(cleared.file), false);
assert.equal(cleared.draft.sql, original.draft.sql);
const viewer = fromWorksheet({
  ...definition,
  worksheet: { ...definition.worksheet, canEdit: false },
});
assert.equal(isLocked(viewer.file), true);
assert.equal(startTask(viewer, manual), viewer);

const orderTable = {
  kind: "object",
  rid: "ri.ontology.main.object-type.order_123",
  apiName: "Order",
  displayName: "Order",
  columns: {
    orderId: "string",
    customerId: "string",
    amount: "float",
    Customer_name: "string",
  },
  primaryKey: "orderId",
};
const customerTable = {
  kind: "object",
  rid: "ri.ontology.main.object-type.customer_456",
  apiName: "Customer",
  displayName: "Customer",
  columns: { customerId: "string", name: "string", region: "string" },
  primaryKey: "customerId",
};
const objectCatalog = {
  tables: [orderTable, customerTable],
  joins: [
    {
      leftRid: orderTable.rid,
      leftKey: "customerId",
      rightRid: customerTable.rid,
      rightKey: "customerId",
      linkName: "OrderCustomer",
    },
  ],
};
const objectDraft = objectScratch("Order");
assert.equal(objectDraft.mode, "object");
assert.equal(objectDraft.sql, "SELECT *\nFROM `Order`;");
assert.equal(objectScratch("Order`; delete").sql, "");
assert.equal(queryTable(objectCatalog.tables, objectDraft.sql), orderTable);
assert.equal(matches(scratch(), objectScratch()), false);
const forward = suggestedJoins(objectCatalog, orderTable);
const backward = suggestedJoins(objectCatalog, customerTable);
assert.equal(forward[0].reverse, false);
assert.equal(backward[0].reverse, true);
assert.equal(forward[0].target, customerTable);
const join = joinedScratch(orderTable, customerTable, forward[0].link, false);
assert.match(join.sql, /a\.`customerId` = b\.`customerId`/);
assert.match(join.sql, /AS `Customer_name_`/);
const aliasQuery = join.sql.replace("a.*", "b.re");
const completion = objectSuggestions(
  aliasQuery,
  aliasQuery.indexOf("b.re") + 4,
  objectCatalog.tables,
  orderTable,
);
assert.equal(completion.items[0].text, "`region`");
assert.equal(completion.start, aliasQuery.indexOf("b.re") + 2);
assert.deepEqual(
  statements("SELECT `a;b` FROM `Order`; SELECT 2").map((s) => s.text),
  ["SELECT `a;b` FROM `Order`", "SELECT 2"],
);
assert.equal(
  objectSuggestions(
    "SELECT * FROM Ord",
    17,
    objectCatalog.tables,
    customerTable,
  ).items[0].text,
  "`" + orderTable.rid + "`",
);

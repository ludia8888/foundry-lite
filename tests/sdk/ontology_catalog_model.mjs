import assert from "node:assert/strict";
import {
  catalogEntries,
  searchCatalog,
  highlighted,
  homeSection,
  targetOf,
  ontologyUrl,
  sectionOf,
  resultCounts,
  scopedMatches,
  objectIdentity,
} from "../../apps/foundry/src/features/ontology/lib/catalog-search.ts";
const demo = {
  ontologyVersionId: "ontology_1",
  objectTypes: [
    {
      apiName: "Order",
      displayName: "구매 주문",
      primaryKeyProperty: "id",
      properties: [
        {
          apiName: "customerId",
          displayName: "고객 코드",
          columnName: "customer_id",
          dataType: "string",
        },
      ],
      config: { aliases: ["접수"] },
      actions: [
        {
          apiName: "ApproveOrder",
          displayName: "주문 승인",
          target: "Order",
          enabled: true,
        },
      ],
    },
  ],
  linkTypes: [
    {
      apiName: "OrderCustomer",
      displayName: "주문 고객",
      fromObjectType: "Order",
      toObjectType: "Customer",
    },
  ],
  interfaces: [
    { apiName: "Asset", displayName: "Asset", implementedBy: ["Order"] },
  ],
  functionTypes: [
    { apiName: "Score", displayName: "Score", runtime: "python", version: "1" },
  ],
};
const id = "ri.ontology.main.object-type.example";
const tables = {
  ontologyVersionId: "ontology_1",
  tables: [{ apiName: "Order", kind: "object", rid: id }],
};
const list = catalogEntries(demo, tables);
assert.equal(list.length, 6);
function top(text) {
  return searchCatalog(list, text)[0];
}
assert.equal(top("Order.customerId").entry.property, "customerId");
assert.equal(top("Order.customerId").matched[0][0], "속성");
assert.equal(top("Order 고객").entry.property, "customerId");
assert.equal(top("customer_id").matched[0][0], "원본 열");
assert.equal(top("주문 승인").entry.apiName, "ApproveOrder");
assert.equal(top("접수").entry.apiName, "Order");
assert.equal(top(id).matched[0][0], "RID");
assert.equal(
  searchCatalog(
    catalogEntries(demo, { ...tables, ontologyVersionId: "old" }),
    id,
  ).length,
  0,
);
assert.equal(top("python").entry.apiName, "Score");
assert.equal(top("asset").entry.kind, "interface");
assert.equal(top("OrderCustomer").entry.kind, "linkType");
assert.equal(searchCatalog(list, "does not exist").length, 0);
assert.equal(highlighted("a[id]B", "[id]")[1].value, "[id]");
for (const t of list) {
  const url = ontologyUrl(t);
  const selected = targetOf(new URL(url, "https://example.com").searchParams);
  assert.equal(selected.kind, t.kind);
  assert.equal(selected.apiName, t.apiName);
  assert.equal(selected.property, t.property);
  assert.ok(homeSection(t));
}
console.log("Catalog matching, deep links and highlights checked");
const grouped = catalogEntries(demo, tables, {
  projects: [{ projectId: "project", displayName: "라임" }],
  groups: [
    {
      id: "group_1",
      displayName: "바다",
      description: "여름 주문",
      projectId: "project",
      objectTypes: ["Order"],
    },
  ],
});
const groupResults = searchCatalog(grouped, "바다 라임");
assert.deepEqual(
  groupResults.map((match) => match.entry.kind),
  ["group"],
);
assert.equal(resultCounts(groupResults).groups, 1);
assert.equal(scopedMatches(groupResults, "groups")[0].entry.apiName, "group_1");
assert.equal(scopedMatches(groupResults, "objectTypes").length, 0);
assert.equal(searchCatalog(list, "바다 라임").length, 0);

const matching = searchCatalog(list, "order");
assert.equal(resultCounts(matching).objectTypes, 2);
assert.deepEqual(
  scopedMatches(matching, "linkTypes").map(({ entry }) => entry.apiName),
  ["OrderCustomer"],
);
assert.equal(
  sectionOf(new URLSearchParams("section=interfaces")),
  "interfaces",
);
assert.equal(
  sectionOf(new URLSearchParams("section=objectTypes&actionType=ApproveOrder")),
  "actionTypes",
);
assert.equal(sectionOf(new URLSearchParams("section=unknown")), "objectTypes");
assert.deepEqual(objectIdentity(tables, "ontology_1", "Order"), {
  rid: id,
  id: "example",
});
assert.equal(objectIdentity(tables, "ontology_2", "Order"), undefined);
assert.equal(objectIdentity(tables, "ontology_1", "Customer"), undefined);
assert.equal(
  ontologyUrl({ kind: "actionType", apiName: "A & B", property: "foo" }),
  "/ontology?actionType=A+%26+B",
);

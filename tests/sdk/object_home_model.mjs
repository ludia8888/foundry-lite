import assert from "node:assert/strict";
import {
  explorerGroups,
  explorerTopology,
  explorerPositions,
  matchExplorerTypes,
  matchSets,
} from "../../apps/foundry/src/features/objects/lib/explorer-home.ts";

const objects = [
  "Order",
  "Customer",
  "Depot",
  "Line",
  "Ship",
  "Plain",
  "Other",
].map((apiName) => ({
  apiName,
  displayName: apiName,
  description: apiName === "Order" ? "발주" : "",
  properties:
    apiName === "Order"
      ? [
          {
            apiName: "customerId",
            displayName: "고객",
            columnName: "customer_id",
          },
          { apiName: "amount", columnName: "total", displayName: "금액" },
        ]
      : [],
}));
const groups = explorerGroups(objects, {
  projects: [{ projectId: "p", displayName: "운영" }],
  favoriteObjects: ["Order", "Hidden"],
  groups: [
    {
      id: "src",
      displayName: "출발",
      objectTypes: ["Order", "Hidden"],
      projectId: "p",
    },
    {
      id: "dst",
      displayName: "도착",
      objectTypes: ["Customer", "Line", "Hidden"],
      projectId: "p",
    },
    {
      id: "dst2",
      displayName: "고객",
      objectTypes: ["Customer"],
      projectId: "p",
    },
  ],
});
const [favorites, src, dst, , all] = groups;
assert.deepEqual(favorites.types, ["Order"]);
assert.deepEqual(src.types, ["Order"]);
assert.equal(src.project, "운영");
const links = [
  ["Order", "Customer"],
  ["Customer", "Order"],
  ["Line", "Order"],
  ["Order", "Order"],
  ["Hidden", "Order"],
  ["Customer", "Depot"],
  ["Ship", "Line"],
  ["Depot", "Ship"],
].map(([fromObjectType, toObjectType], i) => ({
  apiName: String(i),
  fromObjectType,
  toObjectType,
}));
const graph = (group, external = true) =>
  explorerTopology(objects, links, group, groups, external);
const external = graph(src);
assert.deepEqual(
  external.vertices.map((v) => v.key),
  ["type:Order", "group:dst", "group:dst2"],
);
assert.equal(external.edges.length, 3);
assert.deepEqual(
  external.edges.map((e) => e.links.length),
  [3, 2, 1],
);
assert.deepEqual(
  external.edges.map((e) => e.bidirectional),
  [true, true, false],
);
const incoming = explorerTopology(
  objects,
  [links[2], links[0]],
  src,
  groups,
  true,
);
assert.equal(incoming.edges[0].source, "group:dst");
assert.equal(incoming.edges[0].bidirectional, true);
assert.equal(incoming.edges[1].bidirectional, false);
assert.equal(graph(src, false).edges.length, 1);
assert.equal(graph(dst, false).edges.length, 0);
const joined = graph(all);
assert.equal(joined.edges.length, 6);
assert.equal(
  joined.edges.some((e) => e.external),
  false,
);
assert.equal(
  joined.edges
    .flatMap((e) => e.links)
    .some((x) => x.fromObjectType === "Hidden"),
  false,
);
for (const vertical of [true, false]) {
  for (const topology of [
    joined,
    external,
    graph(src, false),
    graph(dst, false),
  ]) {
    const positions = explorerPositions(topology, vertical);
    assert.equal(positions.size, topology.vertices.length);
    const coords = [...positions.values()];
    coords.forEach(({ x, y }, i) => {
      assert.ok(Number.isFinite(x) && Number.isFinite(y));
      assert.ok(
        coords
          .slice(i + 1)
          .every((p) => Math.abs(x - p.x) >= 176 || Math.abs(y - p.y) >= 36),
      );
    });
    assert.deepEqual(explorerPositions(topology, vertical), positions);
  }
}
assert.deepEqual(
  matchExplorerTypes(objects, " ＯＲＤＥＲ   customer_id ").map(
    (r) => r.matched,
  ),
  [["customerId"]],
);
assert.deepEqual(
  matchExplorerTypes(objects, "발주 금액").map((r) => r.matched),
  [["amount"]],
);
assert.deepEqual(matchExplorerTypes(objects, "고객 amount"), []);
const old = { objectType: "Order", name: "개인 목록", createdAt: "2026-08-02" };
const recent = { ...old, createdAt: "2026-10-10" };
const sets = [old, { ...old, objectType: "Hidden" }, recent];
assert.deepEqual(matchSets(sets, new Set(["Order"]), "목록 ORDER"), [
  recent,
  old,
]);
assert.deepEqual(matchSets(sets, new Set(), ""), []);
console.log(
  "Object Explorer group visibility, edge direction, layout, type and list search passed",
);

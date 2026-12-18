import type {
  OntologyCatalogObject,
  OntologyCatalogLink,
  OntologyDiscovery,
  ObjectSetSummary,
} from "@foundry-lite/sdk";

export type TypeGroup = {
  id: string;
  name: string;
  types: string[];
  project?: string;
};
export type ExplorerVertex = {
  key: string;
  kind: "object" | "group";
  ref: string;
  label: string;
};
export type ExplorerConnection = {
  key: string;
  source: string;
  target: string;
  links: OntologyCatalogLink[];
  external: boolean;
  bidirectional: boolean;
};
export type ExplorerTopology = {
  vertices: ExplorerVertex[];
  edges: ExplorerConnection[];
};
export const EXPLORER_LIMIT = 250;

export function explorerGroups(
  objects: OntologyCatalogObject[],
  home?: OntologyDiscovery | null,
): TypeGroup[] {
  const visible = new Set(objects.map((t) => t.apiName));
  const favorite = home?.favoriteObjects.filter((t) => visible.has(t)) ?? [];
  return [
    { id: "favorites", name: "즐겨찾기", types: favorite },
    ...(home?.groups ?? []).map((g) => ({
      id: g.id,
      name: g.displayName,
      project: home?.projects.find((p) => p.projectId === g.projectId)
        ?.displayName,
      types: g.objectTypes.filter((t) => visible.has(t)),
    })),
    { id: "all", name: "전체 객체 타입", types: [...visible] },
  ];
}

function matches(text: string, terms: string[]) {
  const normalized = text.normalize("NFKC").toLowerCase();
  return terms.every((term) => normalized.includes(term));
}
function tokens(query: string) {
  return query
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
}

export function matchExplorerTypes(
  objects: OntologyCatalogObject[],
  query: string,
) {
  const terms = tokens(query);
  return objects.flatMap((object) => {
    const title = [object.displayName, object.apiName, object.description].join(
      " ",
    );
    const fields = object.properties.filter((p) =>
      matches([title, p.apiName, p.displayName, p.columnName].join(" "), terms),
    );
    if (!matches(title, terms) && !fields.length) return [];
    return [
      {
        object,
        matched:
          terms.length && !matches(title, terms)
            ? fields.map((p) => p.apiName)
            : [],
      },
    ];
  });
}

export function matchSets(
  sets: ObjectSetSummary[],
  allowed: Set<string>,
  query: string,
) {
  const terms = tokens(query);
  return sets
    .filter(
      (s) =>
        allowed.has(s.objectType) &&
        matches(s.name + " " + s.objectType, terms),
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function explorerTopology(
  objects: OntologyCatalogObject[],
  links: OntologyCatalogLink[],
  group: TypeGroup,
  groups: TypeGroup[],
  includeExternal: boolean,
): ExplorerTopology {
  const wanted = new Set(group.types);
  const allowed = new Set(objects.map((t) => t.apiName));
  const vertices = new Map<string, ExplorerVertex>();
  const connections = new Map<string, ExplorerConnection>();
  const neighbors = new Map<string, TypeGroup[]>();
  for (const t of objects) {
    if (!wanted.has(t.apiName)) continue;
    const key = "type:" + t.apiName;
    vertices.set(key, {
      key,
      ref: t.apiName,
      label: t.displayName,
      kind: "object",
    });
  }
  if (includeExternal)
    for (const other of groups) {
      if (
        other.id === group.id ||
        other.id === "all" ||
        other.id === "favorites" ||
        other.id === "custom"
      )
        continue;
      for (const t of other.types)
        if (allowed.has(t) && !wanted.has(t)) {
          const list = neighbors.get(t) ?? [];
          list.push(other);
          neighbors.set(t, list);
        }
    }
  function edge(
    source: string,
    target: string,
    link: OntologyCatalogLink,
    external: boolean,
  ) {
    const key = JSON.stringify([source, target].sort());
    const row = connections.get(key) ?? {
      key,
      source,
      target,
      links: [],
      external,
      bidirectional: false,
    };
    if (row.source !== source) row.bidirectional = true;
    row.links.push(link);
    connections.set(key, row);
  }
  for (const link of links) {
    const a = "type:" + link.fromObjectType,
      b = "type:" + link.toObjectType;
    const from = vertices.has(a),
      to = vertices.has(b);
    if (from && to) {
      edge(a, b, link, false);
      continue;
    }
    if (!from && !to) continue;
    for (const outside of neighbors.get(
      from ? link.toObjectType : link.fromObjectType,
    ) ?? []) {
      const key = "group:" + outside.id;
      vertices.set(key, {
        key,
        ref: outside.id,
        label: outside.name,
        kind: "group",
      });
      edge(from ? a : key, from ? key : b, link, true);
    }
  }
  return { vertices: [...vertices.values()], edges: [...connections.values()] };
}

export function explorerPositions(graph: ExplorerTopology, vertical: boolean) {
  const sources = new Set(graph.edges.map((e) => e.source));
  const adjacent = new Map(
    graph.vertices.map((v) => [v.key, new Set<string>()]),
  );
  for (const edge of graph.edges) {
    adjacent.get(edge.source)?.add(edge.target);
    adjacent.get(edge.target)?.add(edge.source);
  }
  const seen = new Set<string>(),
    positions = new Map<string, { x: number; y: number }>();
  const ordered = [...graph.vertices].sort(
    (a, b) =>
      (adjacent.get(b.key)?.size ?? 0) - (adjacent.get(a.key)?.size ?? 0) ||
      Number(sources.has(b.key)) - Number(sources.has(a.key)),
  );
  let base = 0,
    isolated = 0;
  for (const root of ordered) {
    if (seen.has(root.key)) continue;
    if (!adjacent.get(root.key)?.size) {
      const col = isolated % 3,
        row = base + Math.floor(isolated / 3);
      positions.set(
        root.key,
        vertical
          ? { x: row * 220, y: col * 112 }
          : { x: col * 226, y: row * 84 },
      );
      isolated++;
      continue;
    }
    const bands: string[][] = [[root.key]];
    seen.add(root.key);
    for (let i = 0; i < bands.length; i++) {
      const more: string[] = [];
      for (const v of bands[i])
        for (const next of adjacent.get(v) ?? []) {
          if (!seen.has(next)) {
            more.push(next);
            seen.add(next);
          }
        }
      if (more.length) bands.push(more);
    }
    const width = Math.max(...bands.map((b) => b.length));
    bands.forEach((band, i) =>
      band.forEach((v, j) => {
        const offset = base + (width - band.length) / 2 + j;
        positions.set(
          v,
          vertical
            ? { x: offset * 220, y: i * 112 }
            : { x: i * 288, y: offset * 84 },
        );
      }),
    );
    base += width + 0.4;
  }
  return positions;
}

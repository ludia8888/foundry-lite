import type {
  OntologyCatalog,
  OntologyDiscovery,
  SqlObjectCatalog,
} from "@foundry-lite/sdk";
import type {
  OntologyResourceKind,
  OntologySection,
  OntologySearchMatchCounts,
} from "./ontology-view";

export type Target = {
  kind: OntologyResourceKind;
  apiName: string;
  property?: string;
};
export type SearchTarget =
  | Target
  | { kind: "group"; apiName: string; property?: never };
export type CatalogEntry = SearchTarget & {
  key: string;
  name: string;
  fields: Array<[string, string]>;
  summary: string;
};
export type MatchedEntry = {
  entry: CatalogEntry;
  matched: Array<[string, string]>;
  rank: number;
};
const kinds: Record<
  OntologyResourceKind,
  Exclude<OntologySection, "overview">
> = {
  objectType: "objectTypes",
  linkType: "linkTypes",
  interface: "interfaces",
  actionType: "actionTypes",
  functionType: "functionTypes",
};
export function homeSection(target?: Target) {
  return target ? kinds[target.kind] : "objectTypes";
}

export function targetOf(params: URLSearchParams): Target | undefined {
  for (const kind of Object.keys(kinds) as OntologyResourceKind[]) {
    const apiName = params.get(kind);
    if (apiName)
      return {
        kind,
        apiName,
        property:
          kind === "objectType"
            ? params.get("property") || undefined
            : undefined,
      };
  }
  return undefined;
}
export function ontologyUrl(target: Target, tab?: string) {
  const p = new URLSearchParams({ [target.kind]: target.apiName });
  if (target.kind === "objectType" && target.property)
    p.set("property", target.property);
  if (tab) p.set("tab", tab);
  return "/ontology?" + p.toString();
}

export function catalogEntries(
  catalog: OntologyCatalog,
  objects?: SqlObjectCatalog,
  home?: OntologyDiscovery | null,
) {
  const list: CatalogEntry[] = [];
  const ids = new Map(
    objects?.ontologyVersionId === catalog.ontologyVersionId
      ? objects.tables.map((t) => [t.kind + ":" + t.apiName, t.rid])
      : [],
  );
  const seen = new Set<string>();
  function append(
    target: Target,
    name: string,
    summary: string,
    meta: Array<[string, string | undefined | null]> = [],
  ) {
    const key =
      target.kind +
      ":" +
      target.apiName +
      (target.property ? "." + target.property : "");
    if (seen.has(key)) return;
    seen.add(key);
    const fields: Array<[string, string]> = [
      ["이름", name],
      ["API 이름", target.property ?? target.apiName],
    ];
    for (const [label, value] of meta) if (value) fields.push([label, value]);
    list.push({ ...target, key, name, summary, fields });
  }
  for (const t of catalog.objectTypes) {
    const apiName = t.apiName;
    const names = Array.isArray(t.config.aliases)
      ? t.config.aliases.filter((v) => typeof v === "string").join(" ")
      : "";
    append(
      { kind: "objectType", apiName },
      t.displayName,
      "속성 " + t.properties.length + "개 · 기본 키 " + t.primaryKeyProperty,
      [
        ["별칭", names],
        ["설명", t.description],
        ["RID", ids.get("object:" + apiName)],
      ],
    );
    for (const p of t.properties) {
      append(
        { kind: "objectType", apiName, property: p.apiName },
        p.displayName,
        t.displayName + " · " + p.dataType + (p.editable ? " · 편집 가능" : ""),
        [
          ["객체", apiName],
          ["속성", apiName + "." + p.apiName],
          ["원본 열", p.columnName],
          ["유형", p.dataType],
        ],
      );
    }
    for (const a of t.actions) {
      append(
        { kind: "actionType", apiName: a.apiName },
        a.displayName,
        "대상 " + a.target + (a.enabled ? " · 활성" : " · 사용 중지"),
        [["대상", a.target]],
      );
    }
  }
  for (const r of catalog.linkTypes) {
    append(
      { kind: "linkType", apiName: r.apiName },
      r.displayName,
      r.fromObjectType + " → " + r.toObjectType,
      [
        ["출발", r.fromObjectType],
        ["도착", r.toObjectType],
        ["RID", ids.get("relation:" + r.apiName)],
      ],
    );
  }
  for (const item of catalog.interfaces ?? []) {
    append(
      { kind: "interface", apiName: item.apiName },
      item.displayName,
      "구현 객체 " + item.implementedBy.length + "개",
      [["구현", item.implementedBy.join(" ")]],
    );
  }
  for (const f of catalog.functionTypes ?? []) {
    append(
      { kind: "functionType", apiName: f.apiName },
      f.displayName,
      f.runtime + " · " + f.version,
      [["런타임", f.runtime]],
    );
  }
  for (const group of home?.groups ?? []) {
    const project =
      home?.projects.find((p) => p.projectId === group.projectId)
        ?.displayName ?? "";
    const fields: Array<[string, string]> = [
      ["이름", group.displayName],
      ["프로젝트", project],
      ["그룹 ID", group.id],
    ];
    if (group.description) fields.push(["설명", group.description]);
    list.push({
      kind: "group",
      apiName: group.id,
      name: group.displayName,
      key: "group:" + group.id,
      fields,
      summary: project + " · 객체 타입 " + group.objectTypes.length + "개",
    });
  }
  return list;
}

function terms(query: string) {
  return [
    ...new Set(
      query.slice(0, 300).trim().toLowerCase().split(/\s+/).filter(Boolean),
    ),
  ].slice(0, 12);
}
export function searchCatalog(entries: CatalogEntry[], query: string) {
  const text = query.trim().slice(0, 300).toLowerCase();
  const words = terms(query);
  if (!text)
    return entries
      .filter((x) => !x.property)
      .map((entry) => ({ entry, matched: [], rank: 0 }) as MatchedEntry);
  const matches: MatchedEntry[] = [];
  for (const entry of entries) {
    const hits = new Map<string, string>();
    let score = 0;
    for (const word of words) {
      const pair = entry.fields.find(([, value]) =>
        value.toLowerCase().includes(word),
      );
      if (!pair) break;
      hits.set(...pair);
      const normalized = pair[1].toLowerCase();
      score += normalized === word ? 30 : normalized.startsWith(word) ? 15 : 5;
      if (pair[0] === "이름" || pair[0] === "API 이름") score += 2;
    }
    if (
      hits.size &&
      words.every((w) =>
        [...hits.values()].some((v) => v.toLowerCase().includes(w)),
      )
    ) {
      matches.push({
        entry,
        matched: [...hits.entries()],
        rank: score + (entry.property ? 0 : 1),
      });
    }
  }
  return matches.sort(
    (a, b) => b.rank - a.rank || a.entry.name.localeCompare(b.entry.name, "ko"),
  );
}

export function highlighted(text: string, query: string) {
  const words = terms(query).sort((a, b) => b.length - a.length);
  if (!words.length) return [{ value: text, matched: false }];
  const escaped = words.map((word) =>
    word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
  );
  const parts = text.split(new RegExp("(" + escaped.join("|") + ")", "ig"));
  return parts.map((value, i) => ({ value, matched: i % 2 === 1 }));
}

export function sectionOf(params: URLSearchParams): OntologySection {
  const target = targetOf(params);
  if (target) return homeSection(target);
  const section = params.get("section");
  if (section === "overview") return section;
  return (
    Object.values(kinds).find((value) => value === section) ?? "objectTypes"
  );
}
export function resultCounts(
  matches: MatchedEntry[],
): OntologySearchMatchCounts & { groups: number } {
  const counts = {
    objectTypes: 0,
    linkTypes: 0,
    actionTypes: 0,
    interfaces: 0,
    functionTypes: 0,
    groups: 0,
  };
  for (const { entry } of matches)
    counts[entry.kind === "group" ? "groups" : kinds[entry.kind]]++;
  return counts;
}
export function scopedMatches(
  matches: MatchedEntry[],
  section?: OntologySection | "groups",
) {
  if (!section) return matches;
  return matches.filter(
    ({ entry }) =>
      (entry.kind === "group" ? "groups" : kinds[entry.kind]) === section,
  );
}
export function objectIdentity(
  objects: SqlObjectCatalog | null | undefined,
  version: string,
  apiName: string,
) {
  if (!objects || objects.ontologyVersionId !== version) return;
  const rid = objects.tables.find(
    (x) => x.kind === "object" && x.apiName === apiName,
  )?.rid;
  const prefix = "ri.ontology.main.object-type.";
  if (rid?.startsWith(prefix) && rid.length > prefix.length)
    return { rid, id: rid.slice(prefix.length) };
}

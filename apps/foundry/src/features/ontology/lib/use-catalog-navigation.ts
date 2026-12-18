import { useState, useMemo } from "react";
import { useSearchParams } from "react-router";
import type { OntologyCatalog } from "@foundry-lite/sdk";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import { useScreenQuery } from "@/lib/use-screen-query";
import { ontologyResourceRowKey, type OntologySection } from "./ontology-view";
import {
  catalogEntries,
  targetOf,
  sectionOf,
  searchCatalog,
  scopedMatches,
  resultCounts,
  ontologyUrl,
  objectIdentity,
  type SearchTarget,
} from "./catalog-search";

import { useDiscovery } from "./use-discovery";

export function useCatalogNavigation(
  catalog: OntologyCatalog | null,
  onNavigate: () => void,
) {
  const [params, setParams] = useSearchParams();
  const client = useFoundryLiteClient();
  const [search, setSearch] = useState("");
  const requested = targetOf(params);
  const groupMode = !requested && params.get("section") === "groups";
  const groupId = groupMode ? params.get("groupId") : null;
  const section = groupMode ? "overview" : sectionOf(params);
  const discovery = useDiscovery(
    catalog,
    requested?.kind === "objectType"
      ? catalog?.objectTypes.find((t) => t.apiName === requested.apiName)
      : undefined,
  );
  const groupFilter =
    !requested && section === "objectTypes" ? params.get("groupFilter") : null;
  const members = groupFilter
    ? (discovery.home?.groups.find((g) => g.id === groupFilter)?.objectTypes ??
      [])
    : null;
  const objectVersion = catalog?.ontologyVersionId;
  const identifiers = useScreenQuery(
    ["ontology-search-identifiers", objectVersion],
    () => client.transforms.objectSqlCatalog(),
    { enabled: !!objectVersion },
  );
  const entries = useMemo(
    () =>
      catalog
        ? catalogEntries(catalog, identifiers.data ?? undefined, discovery.home)
        : [],
    [catalog, identifiers.data, discovery.home],
  );
  const matches = useMemo(
    () => (search ? searchCatalog(entries, search) : null),
    [entries, search],
  );
  const selectedRowKey = requested ? ontologyResourceRowKey(requested) : null;
  const showResults = !requested && !!matches;
  const scope = groupMode
    ? "groups"
    : params.has("section")
      ? section
      : undefined;
  const allResults = showResults && !scope;
  const counts = showResults && matches ? resultCounts(matches) : null;
  const visible = matches ? scopedMatches(matches, scope) : [];
  const identity =
    requested?.kind === "objectType" && objectVersion
      ? objectIdentity(identifiers.data, objectVersion, requested.apiName)
      : undefined;
  function go(next: URLSearchParams) {
    if (next.toString() !== params.toString()) setParams(next);
    onNavigate();
  }
  function showGroups(groupId?: string) {
    setSearch("");
    go(
      new URLSearchParams({
        section: "groups",
        ...(groupId ? { groupId } : {}),
      }),
    );
  }
  function filterByGroup(groupFilter: string) {
    setSearch("");
    go(
      new URLSearchParams({
        section: "objectTypes",
        ...(groupFilter ? { groupFilter } : {}),
      }),
    );
  }
  function scopeGroups() {
    go(new URLSearchParams({ section: "groups" }));
  }
  function open(target: SearchTarget) {
    if (target.kind === "group") return showGroups(target.apiName);
    const next = new URLSearchParams(ontologyUrl(target).split("?")[1]);
    if (groupId) next.set("fromGroup", groupId);
    else if (groupFilter) next.set("fromFilter", groupFilter);
    else if (section === "overview" && !search) next.set("from", "overview");
    go(next);
  }
  function filter(text: string) {
    setSearch(text);
    if (text) go(new URLSearchParams());
    else if (!requested)
      go(
        new URLSearchParams(
          params.has("section")
            ? { section: groupMode ? "groups" : section }
            : {},
        ),
      );
  }
  function select(next: OntologySection) {
    if (next === "overview") setSearch("");
    go(new URLSearchParams({ section: next }));
  }
  function back() {
    if (search) filter(search);
    else if (params.has("fromGroup"))
      showGroups(params.get("fromGroup") ?? undefined);
    else if (params.has("fromFilter"))
      filterByGroup(params.get("fromFilter") ?? "");
    else select(params.get("from") === "overview" ? "overview" : section);
  }
  return {
    requested,
    discovery,
    groupMode,
    groupId,
    showGroups,
    scopeGroups,
    groupFilter,
    members,
    filterByGroup,
    openObject: (apiName: string) => open({ kind: "objectType", apiName }),
    section,
    identity,
    initialSql: params.get("tab") === "sql",
    selectedRowKey,
    entries,
    search,
    visible,
    showResults,
    allResults,
    counts,
    open,
    filter,
    select,
    back,
  };
}

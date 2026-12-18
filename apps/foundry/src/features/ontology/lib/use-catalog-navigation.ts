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
  type Target,
} from "./catalog-search";

export function useCatalogNavigation(
  catalog: OntologyCatalog | null,
  onNavigate: () => void,
) {
  const [params, setParams] = useSearchParams();
  const client = useFoundryLiteClient();
  const [search, setSearch] = useState("");
  const requested = targetOf(params);
  const section = sectionOf(params);
  const objectVersion = catalog?.ontologyVersionId;
  const identifiers = useScreenQuery(
    ["ontology-search-identifiers", objectVersion],
    () => client.transforms.objectSqlCatalog(),
    { enabled: !!objectVersion },
  );
  const entries = useMemo(
    () =>
      catalog ? catalogEntries(catalog, identifiers.data ?? undefined) : [],
    [catalog, identifiers.data],
  );
  const matches = useMemo(
    () => (search ? searchCatalog(entries, search) : null),
    [entries, search],
  );
  const selectedRowKey = requested ? ontologyResourceRowKey(requested) : null;
  const showResults = !requested && !!matches;
  const scope = params.has("section") ? section : undefined;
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
  function open(target: Target) {
    go(new URLSearchParams(ontologyUrl(target).split("?")[1]));
  }
  function filter(text: string) {
    setSearch(text);
    if (text) go(new URLSearchParams());
    else if (!requested)
      go(new URLSearchParams(params.has("section") ? { section } : {}));
  }
  function select(next: OntologySection) {
    if (next === "overview") setSearch("");
    go(new URLSearchParams({ section: next }));
  }
  function back() {
    if (search) filter(search);
    else select(section);
  }
  return {
    requested,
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

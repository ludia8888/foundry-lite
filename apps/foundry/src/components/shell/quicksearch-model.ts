import type {
  QuicksearchCategory,
  QuicksearchHit,
  ResourceItem,
} from "@foundry-lite/sdk";
import {
  AppWindow,
  Boxes,
  Database,
  FileText,
  FolderClosed,
  type LucideIcon,
} from "lucide-react";
import { studioPath } from "@/lib/aip-paths";
import { SCREENS } from "@/lib/screens";
import type { RecentVisit } from "./recent-visits";

export const categories: Record<
  QuicksearchCategory,
  { label: string; icon: LucideIcon }
> = {
  apps: { label: "앱", icon: AppWindow },
  objects: { label: "객체", icon: Boxes },
  datasets: { label: "데이터셋", icon: Database },
  files: { label: "파일", icon: FileText },
};
export const tabs = Object.keys(categories) as QuicksearchCategory[];
export const kindNames: Record<string, string> = {
  application: "플랫폼 앱",
  aip_draft: "AIP 초안",
  aip_publication: "AIP 에이전트",
  object_type: "객체 유형",
  object: "객체",
  dataset: "데이터셋",
  source: "데이터 소스",
  project: "프로젝트",
  pipeline_branch: "파이프라인",
  ontology: "온톨로지",
  folder: "폴더",
  workshop_module: "Workshop 모듈",
  workshop_app: "Workshop 앱",
};
export type SearchTab = "top" | QuicksearchCategory;
export type SearchItem = QuicksearchHit & {
  route: string;
  icon: LucideIcon;
  isRecent?: boolean;
};
export type Refinements = {
  kind: string;
  owner: string;
  tag: string;
  project: string;
  onlyFavorites: boolean;
  onlyTrashed: boolean;
};
export const initialFacets: Refinements = {
  kind: "",
  owner: "",
  tag: "",
  project: "",
  onlyFavorites: false,
  onlyTrashed: false,
};

function projectUrl(hit: QuicksearchHit) {
  const params = new URLSearchParams();
  if (hit.projectId) params.set("projectId", hit.projectId);
  if (hit.rid) params.set("rid", hit.rid);
  if (hit.folderId) params.set("folderId", hit.folderId);
  if (hit.isTrashed) params.set("view", "trash");
  return "/projects?" + params;
}

function applicationPath(path?: string | null) {
  if (!path || !/^\/(?:apps|workshop)\/[a-zA-Z0-9_.-]+$/.test(path))
    return null;
  return path.includes("..") ? null : path;
}

/** Build a route from typed coordinates. Arbitrary registered paths are never navigation targets. */
export function routeFor(hit: QuicksearchHit) {
  if (hit.isTrashed) return projectUrl(hit);
  const workspace = studioPath(hit.kind, hit.ref, hit.operationsPath);
  if (workspace) return workspace;
  const ref = encodeURIComponent(hit.ref);
  if (hit.kind === "dataset") return "/datasets?ref=" + ref;
  if (hit.kind === "object_type" || hit.kind === "object") {
    return (
      "/objects?objectType=" +
      ref +
      (hit.objectId ? "&objectId=" + encodeURIComponent(hit.objectId) : "")
    );
  }
  if (hit.kind === "source" || hit.kind === "source_connection")
    return "/data/connections?source=" + ref;
  if (hit.kind === "pipeline_branch") {
    const id =
      hit.operationsPath?.match(/\/branches\/([^/?#]+)$/)?.[1] ?? hit.ref;
    return "/pipelines?branchId=" + encodeURIComponent(id);
  }
  if (hit.kind === "ontology" || hit.kind === "ontology_version")
    return "/ontology";
  if (hit.category === "apps")
    return applicationPath(hit.operationsPath) ?? projectUrl(hit);
  return projectUrl(hit);
}

export function resourceRoute(item: ResourceItem) {
  return routeFor({
    id: item.id,
    title: item.displayName,
    kind: item.resourceType,
    ref: item.sourceRef,
    category: item.resourceType.startsWith("workshop") ? "apps" : "files",
    rid: item.rid,
    projectId: item.projectId,
    folderId: item.folderId ?? undefined,
    operationsPath: item.operationsPath ?? undefined,
    isTrashed: item.status === "trashed",
  });
}

export function toSearchItem(hit: QuicksearchHit): SearchItem {
  return {
    ...hit,
    route: routeFor(hit),
    icon: hit.kind === "project" ? FolderClosed : categories[hit.category].icon,
  };
}

export function applicationMatches(query: string, full: boolean): SearchItem[] {
  const term = query.toLocaleLowerCase();
  return SCREENS.filter(
    (screen) =>
      screen.isImplemented &&
      (screen.title.toLocaleLowerCase().includes(term) ||
        (full && screen.description.toLocaleLowerCase().includes(term))),
  ).map((screen) => ({
    id: "app:" + screen.id,
    category: "apps",
    kind: "application",
    ref: screen.id,
    title: screen.title,
    route: screen.route,
    icon: screen.icon,
    description: screen.description,
  }));
}

export function quickItems(
  items: SearchItem[],
  recent: RecentVisit[],
  query: string,
) {
  const order = new Map(recent.map((visit, i) => [visit.route, i]));
  function score(item: SearchItem) {
    const rank = order.get(item.route);
    const title = item.title.toLowerCase();
    const term = query.toLowerCase();
    const match = !term
      ? 0
      : title === term
        ? 100
        : title.startsWith(term)
          ? 65
          : title.includes(term)
            ? 45
            : 15;
    return (
      match + (rank === undefined ? 0 : 30 - rank) + (item.isFavorite ? 12 : 0)
    );
  }
  return items
    .map((item) => ({ ...item, isRecent: order.has(item.route) }))
    .sort((a, b) => score(b) - score(a))
    .slice(0, 10);
}

export function refine(items: SearchItem[], filters: Refinements) {
  return items.filter(
    (item) =>
      (!filters.kind || item.kind === filters.kind) &&
      (!filters.owner || item.creator === filters.owner) &&
      (!filters.tag || item.tags?.includes(filters.tag)) &&
      (!filters.project || item.projectId === filters.project) &&
      (!filters.onlyFavorites || item.isFavorite) &&
      !!item.isTrashed === filters.onlyTrashed,
  );
}

export function groupItems(items: SearchItem[]) {
  return Object.fromEntries(
    tabs.map((tab) => [tab, items.filter((item) => item.category === tab)]),
  ) as Record<QuicksearchCategory, SearchItem[]>;
}

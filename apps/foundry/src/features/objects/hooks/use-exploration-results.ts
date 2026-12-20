import type { ObjectFilter } from "@foundry-lite/sdk";
import {
  useFoundryLiteClient,
  type FoundryLiteOntologyObjectView,
} from "@foundry-lite/sdk/react";
import { useMemo } from "react";

import { useScreenQuery } from "@/lib/use-screen-query";

import type { SortSpec } from "../components/ResultsRail";
import {
  buildObjectFilter,
  type Exploration,
  type LinkOrigin,
} from "../lib/explorer-model";
import {
  combineFilters,
  idFilter,
  snapshotFilter,
} from "../lib/exploration-filters";

type View = FoundryLiteOntologyObjectView;
export const PAGE_SIZE = 50;

export function useLinkedFilter(
  view: View | null,
  origin: LinkOrigin | null,
  version: number,
) {
  const client = useFoundryLiteClient();
  return useScreenQuery(
    ["linked-ids", view?.apiName, origin, version],
    async () => {
      if (!view || !origin) throw new Error("연결 대상이 없습니다.");
      const response = await client.objectSets.searchAround({
        fromObjectType: origin.fromTypeName,
        linkTypes: [origin.linkApiName],
        filter: origin.sourceFilter,
      });
      if (response.objectType !== view.apiName)
        throw new Error(
          "연결 대상의 유형이 바뀌었습니다. 원래 탐색에서 다시 열어 주세요.",
        );
      return idFilter(view, response.objectIds);
    },
    { enabled: !!view && !!origin },
  );
}

function useSavedFilter(
  view: View | null,
  id: string | undefined,
  version: number,
) {
  const client = useFoundryLiteClient();
  return useScreenQuery(
    ["saved-ids", view?.apiName, id, version],
    async () => {
      if (!view || !id) throw new Error("저장한 목록을 선택해 주세요.");
      const result = await client.objectSets.get(id);
      if (result.objectType !== view.apiName)
        throw new Error("이 목록은 다른 유형의 객체를 담고 있습니다.");
      return idFilter(view, result.objectIds);
    },
    { enabled: !!view && !!id },
  );
}

function useResultCount(
  view: View | null,
  where: ObjectFilter | undefined,
  version: number,
  enabled: boolean,
) {
  const client = useFoundryLiteClient();
  return useScreenQuery(
    ["object-count", view?.apiName, where, version],
    async () => {
      if (!view) throw new Error("객체 유형을 선택해 주세요.");
      const result = await client.objects.generic.aggregate(view.apiName, {
        filter: where,
        select: [{ function: "count" }],
      });
      return result.groups[0]?.metrics.count ?? 0;
    },
    { enabled: enabled && !!view },
  );
}

export function useExplorationResults(
  view: View | null,
  current: Exploration | null,
  sort: SortSpec | null,
  cursor: string | null,
  version: number,
  fixedScope?: ObjectFilter,
) {
  const client = useFoundryLiteClient();
  const compare = current?.comparison;
  const link = useLinkedFilter(view, current?.linkOrigin ?? null, version);
  const scope = useSavedFilter(view, current?.savedScope?.id, version);
  const peer = useSavedFilter(
    view,
    compare?.target.kind === "saved" ? compare.target.id : undefined,
    version,
  );
  const issue = [link, scope, peer].find((q) => q.error);
  const ready =
    !!view &&
    !!current &&
    !issue &&
    !link.isLoading &&
    !scope.isLoading &&
    !peer.isLoading;

  const primary = useMemo(
    () =>
      view && ready
        ? combineFilters(
            link.data ?? undefined,
            scope.data ?? undefined,
            fixedScope,
            snapshotFilter(view, compare?.base),
            snapshotFilter(view, current),
          )
        : undefined,
    [view, ready, link.data, scope.data, fixedScope, current, compare?.base],
  );
  const secondary = useMemo(
    () =>
      view && ready && compare
        ? combineFilters(
            peer.data ?? undefined,
            compare.target.kind === "condition"
              ? buildObjectFilter([compare.target.pill])
              : undefined,
            snapshotFilter(view, current),
          )
        : undefined,
    [view, ready, peer.data, compare, current],
  );
  const where = compare?.side === "secondary" ? secondary : primary;
  const left = useResultCount(view, primary, version, ready);
  const right = useResultCount(view, secondary, version, ready && !!compare);
  const page = useScreenQuery(
    ["object-page", view?.apiName, where, sort, cursor, version],
    () => {
      if (!view) throw new Error("객체 유형을 선택해 주세요.");
      return client.objects.generic.query(view.apiName, {
        filter: where,
        orderBy: sort
          ? [{ property: sort.property, direction: sort.direction }]
          : undefined,
        limit: PAGE_SIZE,
        cursor,
      });
    },
    { enabled: ready },
  );
  return {
    ready,
    issue,
    primary,
    secondary,
    where,
    left,
    right,
    total: (compare?.side === "secondary" ? right : left).data,
    page: {
      ...page,
      items: page.data?.items ?? [],
      nextCursor: page.data?.nextCursor ?? null,
    },
  };
}

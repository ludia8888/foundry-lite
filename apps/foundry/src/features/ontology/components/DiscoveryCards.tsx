import type {
  OntologyCatalog,
  OntologyCatalogObject,
  OntologyTypeGroup,
} from "@foundry-lite/sdk";
import { ArrowUpRight, Grid2X2 } from "lucide-react";
import { useId } from "react";
import { Link } from "react-router";
import type { DiscoveryModel } from "../lib/use-discovery";
import { FavoriteButton, GroupBadge, projectName } from "./DiscoveryPins";
import { ResourceKindIcon } from "./ResourceTable";

export type HomeContent = {
  model: DiscoveryModel;
  catalog: OntologyCatalog;
  openGroup: (id?: string) => void;
  openObject: (name: string) => void;
};
export function ObjectCard({
  model,
  catalog,
  object,
  openGroup,
  openObject,
}: HomeContent & { object: OntologyCatalogObject }) {
  const name = object.apiName;
  const groups =
    model.home?.groups.filter((g) => g.objectTypes.includes(name)) ?? [];
  const links = catalog.linkTypes.filter(
    (r) => r.fromObjectType === name || r.toObjectType === name,
  );
  return (
    <article className="flex min-w-0 flex-col rounded-sm border bg-card px-3 py-3 text-xs shadow-xs">
      <div className="flex items-center gap-1">
        <button
          onClick={() => openObject(name)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left hover:text-primary"
        >
          <ResourceKindIcon
            kind="objectType"
            className="size-7 shrink-0 rounded-sm"
          />
          <span className="min-w-0">
            <span className="block truncate font-medium">
              {object.displayName}
            </span>
            <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
              {object.properties.length}개 속성
            </span>
          </span>
        </button>
        <FavoriteButton
          model={model}
          object={name}
          label={object.displayName}
        />
      </div>
      <div className="mt-3 flex items-center justify-between gap-2 border-b pb-2 text-[11px] text-muted-foreground">
        <span className="truncate">
          링크 {links.length}개 · 액션 {object.actions.length}개
        </span>
        <Link
          className="inline-flex shrink-0 items-center gap-0.5 hover:text-primary"
          to={"/objects?objectType=" + encodeURIComponent(name)}
        >
          객체 탐색
          <ArrowUpRight size={12} />
        </Link>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1">
        {groups.slice(0, 3).map((g) => (
          <GroupBadge key={g.id} group={g} open={openGroup} />
        ))}
        {groups.length > 3 ? <span>+{groups.length - 3}</span> : null}
        {!groups.length ? (
          <span className="truncate font-mono text-[11px] text-muted-foreground">
            {object.apiName}
          </span>
        ) : null}
      </div>
      <p className="mt-1.5 line-clamp-2 break-words leading-4 text-muted-foreground">
        {object.description || "기본 키 · " + object.primaryKeyProperty}
      </p>
    </article>
  );
}

/** Only draw links present in the active ontology. The compact preview shows at most six members. */
export function GroupPreview({
  group,
  catalog,
}: {
  group: OntologyTypeGroup;
  catalog: OntologyCatalog;
}) {
  const arrow = useId();
  const members = group.objectTypes.slice(0, 6);
  const columns = Math.min(members.length, 3);
  const coords = members.map((api, i) => {
    const col = i % columns;
    const row = Math.floor(i / columns);
    const width = Math.min(columns, members.length - row * columns);
    return {
      api,
      x: 150 + 100 * (col - (width - 1) / 2),
      y: members.length <= 3 ? 52 : row ? 79 : 26,
    };
  });
  const links = catalog.linkTypes.flatMap((link) => {
    const a = coords.find((c) => c.api === link.fromObjectType),
      b = coords.find((c) => c.api === link.toObjectType);
    if (!a || !b || a === b) return [];
    const dx = b.x - a.x,
      dy = b.y - a.y;
    const fraction = Math.min(
      dx ? 43 / Math.abs(dx) : 1,
      dy ? 12 / Math.abs(dy) : 1,
    );
    const bend = dy === 0 && Math.abs(dx) > 120 ? (a.y > 54 ? -35 : 35) : 0;
    const x = b.x - fraction * dx,
      y = b.y - fraction * dy;
    return [
      <path
        key={link.apiName}
        fill="none"
        stroke="#7c95ab"
        strokeWidth={1.25}
        markerEnd={"url(#" + arrow + ")"}
        d={
          "M" +
          a.x +
          " " +
          a.y +
          " Q " +
          (a.x + x) / 2 +
          " " +
          ((a.y + y) / 2 + bend) +
          " " +
          x +
          " " +
          y
        }
      >
        <title>{link.displayName}</title>
      </path>,
    ];
  });
  return (
    <svg
      aria-label="그룹 객체와 링크 미리보기"
      role="img"
      viewBox="0 0 300 104"
      className="h-28 w-full bg-[#edf3f6]"
    >
      <defs>
        <marker
          id={arrow}
          orient="auto"
          markerWidth="5"
          markerHeight="6"
          refX="4"
          refY="3"
        >
          <path d="M0 0 L5 3 L0 6z" fill="#7c95ab" />
        </marker>
      </defs>
      {links}
      {coords.map(({ api, x, y }) => (
        <g key={api} transform={"translate(" + x + " " + y + ")"}>
          <title>{api}</title>
          <rect
            x="-40"
            y="-10"
            width="80"
            height="20"
            rx="3"
            fill="white"
            stroke="#cad7e1"
          />
          <rect x="-35" y="-5" width="10" height="10" rx="2" fill="#407eca" />
          <text x="-21" y="3.2" fontSize="9" fill="#25354a">
            {api.length > 9 ? api.slice(0, 8) + "…" : api}
          </text>
        </g>
      ))}
      {!members.length ? (
        <text x="150" y="54" textAnchor="middle" fontSize="11" fill="#5c7080">
          객체 타입 없음
        </text>
      ) : null}
      {group.objectTypes.length > 6 ? (
        <text x="290" y="99" textAnchor="end" fontSize="10" fill="#5c7080">
          +{group.objectTypes.length - 6}
        </text>
      ) : null}
    </svg>
  );
}

export function GroupCard({
  model,
  catalog,
  group,
  openGroup,
}: HomeContent & { group: OntologyTypeGroup }) {
  return (
    <article className="relative min-w-0 rounded-sm border bg-card text-xs shadow-xs">
      <button
        onClick={() => openGroup(group.id)}
        className="block w-full overflow-hidden rounded-sm text-left hover:text-primary"
      >
        <GroupPreview group={group} catalog={catalog} />
        <span className="flex items-center gap-1.5 px-3 pt-3 pr-10 font-medium">
          <Grid2X2 size={15} className="shrink-0 text-teal-600" />
          <span className="truncate">{group.displayName}</span>
          <span className="rounded-sm bg-muted px-1.5 text-[11px]">
            {group.objectTypes.length}
          </span>
        </span>
        <span className="block truncate px-3 pt-1 pb-3 text-muted-foreground">
          {projectName(model, group.projectId)}
        </span>
      </button>
      <div className="absolute top-30 right-2">
        <FavoriteButton model={model} group={group} label={group.displayName} />
      </div>
    </article>
  );
}

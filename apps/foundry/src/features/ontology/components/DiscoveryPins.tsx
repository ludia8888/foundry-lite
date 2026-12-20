import type { OntologyTypeGroup } from "@foundry-lite/sdk";
import { Grid2X2, Pencil, Star } from "lucide-react";
import type { DiscoveryModel } from "../lib/use-discovery";

type PinProps = { model: DiscoveryModel; label: string } & (
  | { object: string; group?: never }
  | { object?: never; group: OntologyTypeGroup }
);
export function FavoriteButton({ model, label, object, group }: PinProps) {
  const { home } = model;
  if (!home || (!group && !model.selectable.has(object))) return null;
  const pinned = group
    ? home.favoriteGroups.includes(group.id)
    : home.favoriteObjects.includes(object);
  const title = label + (pinned ? " 즐겨찾기 해제" : " 즐겨찾기에 추가");
  return (
    <button
      type="button"
      aria-label={title}
      title={title}
      disabled={model.busy}
      aria-pressed={pinned}
      className="inline-grid size-7 shrink-0 place-items-center rounded-sm text-slate-400 hover:bg-amber-50 hover:text-amber-500 aria-pressed:text-amber-500 disabled:opacity-60"
      onClick={() =>
        void model.save(
          group
            ? {
                operation: "favoriteGroup",
                groupId: group.id,
                isFavorite: !pinned,
              }
            : {
                operation: "favoriteObject",
                objectType: object,
                isFavorite: !pinned,
              },
        )
      }
    >
      <Star size={16} fill={pinned ? "currentColor" : "none"} />
    </button>
  );
}

export function GroupBadge({
  group,
  open,
}: {
  group: OntologyTypeGroup;
  open: (id: string) => void;
}) {
  return (
    <button
      type="button"
      className="inline-flex max-w-full items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-[11px] hover:bg-blue-100"
      onClick={() => open(group.id)}
    >
      <Grid2X2 size={13} className="shrink-0 text-teal-600" />
      <span className="truncate">{group.displayName}</span>
      <span className="rounded-sm bg-card px-1 font-mono text-[10px]">
        {group.objectTypes.length}
      </span>
    </button>
  );
}

export function ObjectGroups({
  model,
  object,
  open,
}: {
  model: DiscoveryModel;
  object: string;
  open: (id: string) => void;
}) {
  const { home } = model;
  if (!home)
    return model.error ? (
      <button
        onClick={() => void model.refresh()}
        className="text-xs text-primary"
      >
        그룹 다시 불러오기
      </button>
    ) : null;
  if (!model.selectable.has(object)) return null;
  const groups = home.groups.filter((g) => g.objectTypes.includes(object));
  return (
    <>
      {groups.map((group) => (
        <GroupBadge key={group.id} group={group} open={open} />
      ))}
      <button
        type="button"
        disabled={model.busy}
        className="inline-flex items-center gap-1 rounded p-1 text-[11px] text-primary hover:bg-accent"
        onClick={() => model.show({ type: "membership", object })}
      >
        <Pencil size={12} />
        그룹 관리
      </button>
    </>
  );
}

export function projectName(model: DiscoveryModel, id: string) {
  return (
    model.home?.projects.find((p) => p.projectId === id)?.displayName ?? ""
  );
}
export function sections(model: DiscoveryModel) {
  return new Map([
    ["recent", "최근 본 객체 타입"],
    ["favorites", "즐겨찾는 객체 타입"],
    ["groups", "즐겨찾는 그룹"],
    ...(model.home?.groups ?? []).map(
      (g) => ["group:" + g.id, g.displayName] as [string, string],
    ),
  ]);
}

import type {
  OntologyCatalogLink,
  OntologyCatalogObject,
  ObjectSetSummary,
} from "@foundry-lite/sdk";
import {
  ArrowRight,
  ArrowUpRight,
  Box,
  ChevronRight,
  Info,
  Layers,
  List,
  Network,
  Search,
} from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import type { DiscoveryModel } from "../../ontology/lib/use-discovery";
import { FavoriteButton } from "../../ontology/components/DiscoveryPins";
import { objectTypeIconClass } from "../lib/explorer-model";
import { type TypeGroup } from "../lib/explorer-home";
import { ExplorerGroupGraph } from "./ExplorerGroupGraph";

export type ExplorerContext = {
  objects: OntologyCatalogObject[];
  links: OntologyCatalogLink[];
  groups: TypeGroup[];
  discovery: DiscoveryModel;
  onOpen: (name: string) => void;
  onPreview: (name: string) => void;
  onGroup: (id: string) => void;
};
export function TypeGlyph({ name }: { name: string }) {
  return (
    <span
      className={cn(
        "grid size-7 shrink-0 place-items-center rounded-sm",
        objectTypeIconClass(name),
      )}
    >
      <Box size={16} className="text-white" />
    </span>
  );
}
export function TypeCard({
  item,
  fields,
  context,
}: {
  item: OntologyCatalogObject;
  fields?: string[];
  context: ExplorerContext;
}) {
  return (
    <article className="flex min-w-0 items-center gap-0.5 rounded-sm border bg-card py-2 pr-1.5 pl-2.5 text-xs shadow-xs hover:border-slate-400">
      <button
        type="button"
        aria-label={item.displayName + " 탐색 시작"}
        onClick={() => context.onOpen(item.apiName)}
        className="flex min-w-0 flex-1 items-center gap-2 text-left hover:text-primary"
      >
        <TypeGlyph name={item.apiName} />
        <span className="min-w-0">
          <span className="block truncate font-medium">{item.displayName}</span>
          <span className="block truncate text-[11px] text-muted-foreground">
            {fields?.length
              ? "속성 · " + fields.join(", ")
              : item.properties.length + "개 속성"}
          </span>
        </span>
      </button>
      <button
        onClick={() => context.onPreview(item.apiName)}
        aria-label={item.displayName + " 미리보기"}
        title="미리보기"
        className="grid size-7 shrink-0 place-items-center rounded-sm text-slate-500 hover:bg-accent"
      >
        <Info size={15} />
      </button>
      <FavoriteButton
        model={context.discovery}
        object={item.apiName}
        label={item.displayName}
      />
    </article>
  );
}
export const grid = "grid gap-2 sm:grid-cols-2 lg:grid-cols-3";
export function TypeBlock({
  context,
  group,
}: {
  context: ExplorerContext;
  group: TypeGroup;
}) {
  const [graph, showGraph] = useState(false);
  const [count, show] = useState(36);
  const lookup = new Map(context.objects.map((t) => [t.apiName, t]));
  return (
    <section aria-label={group.name} className="min-w-0 space-y-2.5">
      <div className="flex min-w-0 items-center gap-2 text-xs text-slate-600">
        <h2 className="min-w-0 truncate font-semibold" title={group.project}>
          {group.name}
        </h2>
        <span className="rounded-sm bg-slate-200 px-1.5 font-mono text-[11px]">
          {group.types.length}
        </span>
        <div className="ml-auto inline-flex shrink-0 gap-1">
          <button
            className="flex items-center gap-1 rounded-sm px-2 py-1 hover:bg-accent aria-pressed:bg-blue-100 aria-pressed:text-blue-700"
            aria-pressed={!graph}
            onClick={() => showGraph(false)}
          >
            <List size={13} />
            목록
          </button>
          <button
            disabled={!group.types.length}
            className="flex items-center gap-1 rounded-sm px-2 py-1 hover:bg-accent aria-pressed:bg-blue-100 aria-pressed:text-blue-700"
            aria-pressed={graph}
            onClick={() => showGraph(true)}
          >
            <Network size={13} />
            그래프
          </button>
        </div>
      </div>
      {group.types.length === 0 ? (
        <p className="rounded border border-dashed bg-card/60 p-4 text-xs text-muted-foreground">
          {group.id === "favorites"
            ? "관심 있는 객체 타입의 별표를 눌러 여기에 추가하세요."
            : "표시할 수 있는 객체 타입이 없습니다."}
        </p>
      ) : graph ? (
        <ExplorerGroupGraph {...context} group={group} />
      ) : (
        <>
          <div className={grid}>
            {group.types.slice(0, count).map((t) => {
              const obj = lookup.get(t);
              return obj ? (
                <TypeCard key={t} item={obj} context={context} />
              ) : null;
            })}
          </div>
          {group.types.length > count ? (
            <button
              className="text-xs text-primary"
              onClick={() => show(count + 36)}
            >
              객체 타입 더 보기
            </button>
          ) : null}
        </>
      )}
    </section>
  );
}

export function SavedCards({ items }: { items: ObjectSetSummary[] }) {
  return (
    <div className={grid}>
      {items.map((s) => (
        <Link
          key={s.id}
          to={"/objects?objectSet=" + encodeURIComponent(s.id)}
          className="flex min-w-0 items-center gap-2 rounded-sm border bg-card p-2.5 text-xs shadow-xs hover:border-slate-400"
        >
          {s.setType === "dynamic" ? (
            <Search className="shrink-0 text-purple-600" size={18} />
          ) : (
            <Layers className="shrink-0 text-blue-600" size={18} />
          )}
          <span className="min-w-0">
            <span className="block truncate font-medium">{s.name}</span>
            <span className="block truncate text-[11px] text-muted-foreground">
              {s.objectType} ·{" "}
              {s.setType === "dynamic"
                ? "동적"
                : s.setType === "static"
                  ? "고정"
                  : "연결"}{" "}
              목록 · {s.accessScope === "private" ? "비공개" : "공유"}
            </span>
          </span>
        </Link>
      ))}
    </div>
  );
}

export function TypePreview({
  item,
  context,
  close,
}: {
  item: OntologyCatalogObject;
  context: ExplorerContext;
  close: () => void;
}) {
  const linked = new Set(
    context.links.flatMap((l) =>
      l.fromObjectType === item.apiName
        ? [l.toObjectType]
        : l.toObjectType === item.apiName
          ? [l.fromObjectType]
          : [],
    ),
  );
  const neighbors = context.objects.filter((t) => linked.has(t.apiName));
  const [all, expand] = useState(false);
  const url = "/ontology?objectType=" + encodeURIComponent(item.apiName);
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <SheetContent className="gap-0 sm:max-w-md">
        <SheetHeader className="border-b">
          <SheetTitle className="flex items-center gap-2 pr-5">
            <TypeGlyph name={item.apiName} />
            <span className="truncate text-sm">{item.displayName}</span>
            <FavoriteButton
              model={context.discovery}
              object={item.apiName}
              label={item.displayName}
            />
          </SheetTitle>
          <SheetDescription className="break-all text-xs">
            객체 타입 · {item.apiName}
          </SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 divide-y overflow-auto px-4 text-xs">
          <section className="space-y-2 py-4">
            <h3 className="font-semibold">설명</h3>
            <p className="whitespace-pre-line text-muted-foreground">
              {item.description || "등록된 설명이 없습니다."}
            </p>
            <Link
              className="inline-flex items-center gap-1 text-primary"
              to={url}
            >
              온톨로지에서 열기
              <ArrowUpRight size={13} />
            </Link>
          </section>
          <section className="py-4">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="font-semibold">속성 ({item.properties.length})</h3>
              {item.properties.length > 6 && (
                <button className="text-primary" onClick={() => expand(!all)}>
                  {all ? "접기" : "전체 보기"}
                </button>
              )}
            </div>
            {item.properties.slice(0, all ? undefined : 6).map((p) => (
              <Link
                key={p.apiName}
                to={url + "&property=" + encodeURIComponent(p.apiName)}
                className="flex min-w-0 items-center gap-2 rounded py-1.5 hover:bg-accent"
              >
                <span className="min-w-0 truncate">{p.displayName}</span>
                {item.primaryKeyProperty === p.apiName ? (
                  <span className="shrink-0 rounded bg-indigo-100 px-1 text-[10px] text-indigo-700">
                    기본 키
                  </span>
                ) : null}
                {item.titleProperty === p.apiName ? (
                  <span className="shrink-0 rounded bg-teal-100 px-1 text-[10px] text-teal-700">
                    제목
                  </span>
                ) : null}
                <span className="ml-auto truncate font-mono text-[10px] text-muted-foreground">
                  {p.dataType}
                </span>
                <ChevronRight size={12} />
              </Link>
            ))}
          </section>
          <section className="py-4">
            <h3 className="mb-2 font-semibold">
              연결된 객체 타입 ({neighbors.length})
            </h3>
            {neighbors.map((t) => (
              <button
                key={t.apiName}
                onClick={() => context.onPreview(t.apiName)}
                className="flex w-full items-center gap-2 rounded py-1.5 text-left hover:bg-accent"
              >
                <TypeGlyph name={t.apiName} />
                <span className="truncate">{t.displayName}</span>
                <ChevronRight size={13} className="ml-auto" />
              </button>
            ))}
          </section>
        </div>
        <SheetFooter className="border-t">
          <button
            className="flex items-center justify-center gap-2 text-sm font-medium text-primary"
            onClick={() => context.onOpen(item.apiName)}
          >
            탐색 시작 <ArrowRight size={15} />
          </button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

import { ArrowRight, PanelsTopLeft, RefreshCw } from "lucide-react";
import { useState, type ReactNode } from "react";
import { LoadingState } from "@/components/shared/LoadingState";
import { ErrorState } from "@/components/shared/ErrorState";
import type { DiscoveryModel } from "../lib/use-discovery";
import { ObjectCard, GroupCard, type HomeContent } from "./DiscoveryCards";
import { sections } from "./DiscoveryPins";

export function DiscoveryState({
  model,
  reload,
  children,
}: {
  model: DiscoveryModel;
  reload: () => void;
  children: ReactNode;
}) {
  if (model.error)
    return (
      <ErrorState error={model.error} onRetry={() => void model.refresh()} />
    );
  if (model.stale)
    return (
      <div role="alert" className="rounded border bg-card p-4 text-sm">
        활성 온톨로지 버전이 변경되었습니다.{" "}
        <button
          className="text-primary"
          onClick={() => {
            reload();
            void model.refresh();
          }}
        >
          다시 불러오기
        </button>
      </div>
    );
  return model.home ? <>{children}</> : <LoadingState rowCount={6} />;
}

function sectionItems(model: DiscoveryModel, id: string) {
  const home = model.home;
  if (!home) return [];
  if (id === "recent") return home.recentObjects;
  if (id === "favorites") return home.favoriteObjects;
  if (id === "groups") return home.favoriteGroups;
  return home.groups.find((g) => "group:" + g.id === id)?.objectTypes ?? [];
}
type HomeProps = HomeContent & { openCatalog: () => void };
function DiscoverySection({ id, ...props }: HomeProps & { id: string }) {
  const { model, catalog, openGroup, openCatalog } = props;
  const { home } = model;
  const [expanded, expand] = useState(false);
  const title = sections(model).get(id);
  if (!home) return null;
  const all = sectionItems(model, id);
  const more = all.length > home.itemsPerSection;
  const visible = expanded ? all : all.slice(0, home.itemsPerSection);
  const showGroups = id === "groups";
  const groupId = id.startsWith("group:") ? id.slice(6) : undefined;
  const label = showGroups
    ? "그룹 목록"
    : groupId
      ? "그룹 열기"
      : "객체 타입 목록";
  function browse() {
    if (showGroups || groupId) openGroup(groupId);
    else openCatalog();
  }
  return (
    <section aria-label={title} className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h2 className="inline-flex min-w-0 items-center gap-2 text-[13px] font-semibold">
          <span className="truncate">{title}</span>
          <span className="rounded-sm bg-slate-200/70 px-1.5 py-0.5 font-mono text-[11px] font-normal">
            {all.length}
          </span>
        </h2>
        <div className="flex items-center gap-4 text-xs text-primary">
          <button
            className="inline-flex items-center gap-1 hover:underline"
            disabled={model.busy}
            onClick={() => model.show({ type: "settings" })}
          >
            <PanelsTopLeft size={14} />
            설정
          </button>
          {more ? (
            <button
              className="inline-flex items-center gap-1 hover:underline"
              aria-expanded={expanded}
              onClick={() => expand(!expanded)}
            >
              {expanded ? "접기" : "모두 보기"}
              <ArrowRight size={14} />
            </button>
          ) : (
            <button
              className="inline-flex items-center gap-1 hover:underline"
              onClick={browse}
            >
              {label}
              <ArrowRight size={14} />
            </button>
          )}
        </div>
      </div>
      {!visible.length ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-dashed bg-card/70 px-4 py-6 text-xs text-muted-foreground">
          <p>
            {id === "recent"
              ? "상세 화면을 열어 본 객체 타입이 여기에 표시됩니다."
              : groupId
                ? "이 그룹에 표시할 객체가 없습니다."
                : showGroups
                  ? "그룹에 별표를 눌러 여기에 추가하세요."
                  : "객체 타입에 별표를 눌러 여기에 추가하세요."}
          </p>
          <button className="text-primary hover:underline" onClick={browse}>
            {showGroups
              ? "그룹 찾아보기"
              : groupId
                ? "그룹 관리"
                : "객체 타입 찾아보기"}
          </button>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-2 xl:grid-cols-3">
          {visible.map((name) => {
            if (showGroups) {
              const group = home.groups.find((g) => g.id === name);
              return group ? (
                <GroupCard {...props} key={name} group={group} />
              ) : null;
            }
            const object = catalog.objectTypes.find((t) => t.apiName === name);
            return object ? (
              <ObjectCard {...props} key={name} object={object} />
            ) : null;
          })}
        </div>
      )}
    </section>
  );
}
export function DiscoveryHome(props: HomeProps) {
  const { model } = props;
  return (
    <div className="space-y-6 pb-2 sm:px-3">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <h1 className="mr-auto text-sm font-medium text-foreground">
          Discover
        </h1>
        <button
          className="flex items-center gap-1 hover:text-primary"
          disabled={model.busy || model.refreshing}
          onClick={() => void model.refresh()}
        >
          <RefreshCw
            size={13}
            className={model.refreshing ? "animate-spin" : ""}
          />
          새로고침
        </button>
        <button
          className="flex items-center gap-1 rounded-sm border bg-card px-2 py-1 text-foreground hover:bg-accent"
          disabled={model.busy}
          onClick={() => model.show({ type: "settings" })}
        >
          <PanelsTopLeft size={14} />홈 화면 설정
        </button>
      </div>
      {model.home?.sections.map((id) => (
        <DiscoverySection key={id} id={id} {...props} />
      ))}
    </div>
  );
}

import type { OntologyTypeGroup } from "@foundry-lite/sdk";
import { Box, Grid2X2, Pencil, Plus, RefreshCw, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatDateTime } from "../lib/ontology-view";
import { GroupPreview, type HomeContent } from "./DiscoveryCards";
import { FavoriteButton, projectName } from "./DiscoveryPins";

function GroupInspector({
  group,
  model,
  catalog,
  openGroup,
  openObject,
}: HomeContent & { group: OntologyTypeGroup }) {
  const [tab, setTab] = useState("구성");
  return (
    <section
      aria-label="그룹 상세"
      className="min-w-0 rounded-sm border bg-card text-xs xl:w-[310px] xl:shrink-0"
    >
      <div className="flex items-center gap-1 p-3">
        <Grid2X2 size={16} className="shrink-0 text-teal-600" />
        <h2 className="ml-1 min-w-0 flex-1 truncate text-sm font-semibold">
          {group.displayName}
        </h2>
        <FavoriteButton group={group} model={model} label={group.displayName} />
        <button
          aria-label="그룹 상세 닫기"
          onClick={() => openGroup()}
          className="rounded-sm p-1.5 hover:bg-accent"
        >
          <X size={14} />
        </button>
      </div>
      <div className="flex gap-4 border-b px-3">
        {["구성", "표시 정보", "권한"].map((name) => (
          <button
            className="border-b-2 border-transparent py-2 aria-pressed:border-primary aria-pressed:text-primary"
            key={name}
            aria-pressed={name === tab}
            onClick={() => setTab(name)}
          >
            {name}
          </button>
        ))}
      </div>
      {tab === "구성" ? (
        <>
          <GroupPreview group={group} catalog={catalog} />
          <div className="flex items-center justify-between p-3">
            <span className="font-medium">
              객체 타입 {group.objectTypes.length}개
            </span>
            {group.canEdit ? (
              <button
                disabled={model.busy}
                onClick={() => model.show({ type: "group", group })}
                className="inline-flex items-center gap-1 rounded border px-2 py-1 text-primary"
              >
                <Pencil size={12} />
                구성 편집
              </button>
            ) : null}
          </div>
          <div className="mx-3 mb-3 divide-y rounded border">
            {group.objectTypes.map((name) => (
              <button
                key={name}
                className="flex w-full items-center gap-2 p-2.5 text-left hover:bg-accent"
                onClick={() => openObject(name)}
              >
                <Box size={14} className="shrink-0 text-primary" />
                <span className="truncate">
                  {catalog.objectTypes.find((t) => t.apiName === name)
                    ?.displayName ?? name}
                </span>
              </button>
            ))}
            {!group.objectTypes.length ? (
              <p className="p-3 text-muted-foreground">
                등록된 객체가 없습니다.
              </p>
            ) : null}
          </div>
        </>
      ) : tab === "표시 정보" ? (
        <div className="space-y-3 break-words p-3">
          <p className="whitespace-pre-line">
            {group.description || "등록된 설명이 없습니다."}
          </p>
          <p>
            버전 {group.version} · {formatDateTime(group.updatedAt)}
          </p>
          <p className="select-all break-all font-mono text-[11px] text-muted-foreground">
            {group.id}
          </p>
          {group.canEdit ? (
            <Button
              size="sm"
              variant="outline"
              disabled={model.busy}
              onClick={() => model.show({ type: "group", group })}
            >
              그룹 편집
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="space-y-2 p-3">
          <p className="break-words font-medium">
            {projectName(model, group.projectId)}
          </p>
          <p>내 권한 · {group.canEdit ? "편집 가능" : "보기 전용"}</p>
          <p className="leading-5 text-muted-foreground">
            그룹에 대한 권한은 프로젝트에서 관리합니다. 각 객체의 데이터는 별도
            권한에 따라 표시됩니다.
          </p>
        </div>
      )}
    </section>
  );
}

export function TypeGroups(props: HomeContent & { selected: string | null }) {
  const { model, openGroup, selected } = props;
  const [search, filter] = useState("");
  const home = model.home;
  if (!home) return null;
  const group = home.groups.find((g) => g.id === selected);
  const canCreate = home.projects.some((p) => p.canEdit);
  const groups = home.groups.filter((g) =>
    [
      g.displayName,
      g.description,
      projectName(model, g.projectId),
      ...g.objectTypes,
    ].some((text) => text.toLowerCase().includes(search.trim().toLowerCase())),
  );
  return (
    <div className="flex items-start gap-3 max-xl:flex-col-reverse max-xl:items-stretch">
      <section
        aria-label="객체 타입 그룹"
        className="min-w-0 flex-1 rounded-sm border bg-card"
      >
        <div className="flex flex-wrap items-center gap-2 border-b p-3">
          <h2 className="mr-auto flex items-center gap-1 text-sm font-medium">
            그룹{" "}
            <span className="rounded bg-muted px-1.5 font-mono text-xs">
              {groups.length}
            </span>
          </h2>
          <button
            type="button"
            className="rounded p-1.5 hover:bg-accent"
            aria-label="그룹 새로고침"
            disabled={model.busy}
            onClick={() => void model.refresh()}
          >
            <RefreshCw size={14} />
          </button>
          <Button
            size="sm"
            variant="outline"
            disabled={!canCreate || model.busy}
            onClick={() => model.show({ type: "group" })}
          >
            <Plus size={14} />새 그룹
          </Button>
          <Input
            aria-label="그룹 검색"
            value={search}
            onChange={(e) => filter(e.target.value)}
            placeholder="이름, 프로젝트, 객체 타입으로 검색"
          />
        </div>
        {!canCreate ? (
          <p className="p-3 text-xs text-muted-foreground">
            그룹을 만들려면 프로젝트 편집 권한이 필요합니다.
          </p>
        ) : null}
        <table
          aria-label="그룹 목록"
          className="w-full table-fixed text-left text-xs"
        >
          <thead className="bg-muted/60 text-[11px] text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-medium">이름</th>
              <th className="w-1/3 px-1 py-2 font-medium">프로젝트</th>
              <th className="w-16 py-2 text-center font-medium">객체 타입</th>
              <th className="w-10">
                <span className="sr-only">즐겨찾기</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <tr
                key={g.id}
                data-selected={selected === g.id}
                className="border-t hover:bg-accent data-[selected=true]:bg-blue-50"
              >
                <td>
                  <button
                    onClick={() => openGroup(g.id)}
                    className="flex w-full items-center gap-2 px-3 py-3 text-left hover:text-primary"
                  >
                    <Grid2X2 size={14} className="shrink-0 text-teal-600" />
                    <span className="truncate">{g.displayName}</span>
                  </button>
                </td>
                <td className="truncate px-1 text-muted-foreground">
                  {projectName(model, g.projectId)}
                </td>
                <td className="text-center font-mono">
                  {g.objectTypes.length}
                </td>
                <td>
                  <FavoriteButton
                    model={model}
                    group={g}
                    label={g.displayName}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!groups.length ? (
          <p className="p-6 text-center text-xs text-muted-foreground">
            표시할 그룹이 없습니다.
          </p>
        ) : null}
      </section>
      {group ? (
        <GroupInspector {...props} key={group.id} group={group} />
      ) : selected ? (
        <p role="alert" className="rounded border bg-card p-3 text-xs">
          그룹을 볼 수 없습니다.{" "}
          <button className="text-primary" onClick={() => openGroup()}>
            목록으로
          </button>
        </p>
      ) : null}
    </div>
  );
}

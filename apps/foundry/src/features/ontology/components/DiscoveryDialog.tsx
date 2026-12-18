import type {
  OntologyCatalog,
  OntologyDiscovery,
  OntologyTypeGroup,
} from "@foundry-lite/sdk";
import { Check, Grid2X2, Plus } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { isDiscoverable, type DiscoveryModel } from "../lib/use-discovery";
import { ConfigureDiscovery } from "./ConfigureDiscovery";
import { projectName } from "./DiscoveryPins";

type View = { model: DiscoveryModel; home: OntologyDiscovery };
type EditProps = View & {
  catalog: OntologyCatalog;
  group?: OntologyTypeGroup;
  initial?: string;
  onSaved: (id: string) => void;
};
function EditTypeGroup({
  model,
  home,
  catalog,
  group,
  initial,
  onSaved,
}: EditProps) {
  const editors = home.projects.filter((p) => p.canEdit);
  const [project, setProject] = useState(
    group?.projectId ?? editors[0]?.projectId ?? "",
  );
  const [name, setName] = useState(group?.displayName ?? "");
  const [summary, setSummary] = useState(group?.description ?? "");
  const [members, select] = useState(
    group?.objectTypes ?? (initial ? [initial] : []),
  );
  const [search, filter] = useState("");
  const [onlySelected, restrict] = useState(false);
  const current = group
    ? home.groups.find((g) => g.id === group.id)
    : undefined;
  if (group && !current)
    return (
      <>
        <DialogHeader>
          <DialogTitle>그룹을 볼 수 없습니다</DialogTitle>
          <DialogDescription>
            프로젝트 접근 권한이나 그룹 상태를 다시 확인하세요.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button onClick={() => model.show(null)}>닫기</Button>
        </DialogFooter>
      </>
    );
  const stale = !!group && current?.version !== group.version;
  const editable =
    editors.some((p) => p.projectId === project) &&
    (!group || current?.canEdit);
  const normalized = search.trim().toLowerCase();
  const types = catalog.objectTypes.filter(
    (t) =>
      isDiscoverable(t) &&
      (!onlySelected || members.includes(t.apiName)) &&
      [t.displayName, t.apiName].some((label) =>
        label.toLowerCase().includes(normalized),
      ),
  );
  function toggle(key: string) {
    select(
      members.includes(key)
        ? members.filter((n) => n !== key)
        : [...members, key],
    );
  }
  async function submit() {
    const result = await model.group(
      {
        projectId: project,
        displayName: name.trim(),
        description: summary.trim(),
        objectTypes: members,
        expectedVersion: group?.version ?? 0,
      },
      group?.id,
    );
    if (result) {
      model.show(null);
      onSaved(result.id);
    }
  }
  const changed =
    !group ||
    group.displayName !== name.trim() ||
    group.description !== summary.trim() ||
    members.join(",") !== group.objectTypes.join(",");
  return (
    <>
      <DialogHeader>
        <DialogTitle>{group ? "그룹 편집" : "새 그룹"}</DialogTitle>
        <DialogDescription>
          그룹 이름과 구성은 프로젝트 접근 권한에 따라 공유됩니다. 객체의 데이터
          접근 권한은 바뀌지 않습니다.
        </DialogDescription>
      </DialogHeader>
      <fieldset className="grid min-w-0 gap-3 text-xs" disabled={model.busy}>
        <div className="grid min-w-0 gap-3 sm:grid-cols-2">
          <label className="grid min-w-0 gap-1.5">
            프로젝트
            <select
              className="h-9 min-w-0 rounded-md border bg-background px-2"
              disabled={!!group}
              value={project}
              onChange={(e) => setProject(e.target.value)}
            >
              {editors.map((p) => (
                <option value={p.projectId} key={p.projectId}>
                  {p.displayName}
                </option>
              ))}
            </select>
          </label>
          <label className="grid min-w-0 gap-1.5">
            그룹 이름
            <Input
              value={name}
              autoFocus
              maxLength={120}
              onChange={(e) => setName(e.target.value)}
              placeholder="주문 관리"
            />
          </label>
        </div>
        <label className="grid gap-1.5">
          설명
          <textarea
            className="min-h-16 rounded border bg-background p-2"
            rows={2}
            maxLength={2000}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder="이 그룹이 다루는 업무를 설명하세요."
          />
        </label>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-medium">
            객체 타입 · {members.length} / 200
          </span>
          <label className="inline-flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={onlySelected}
              onChange={(e) => restrict(e.target.checked)}
            />
            선택 항목만
          </label>
        </div>
        <Input
          value={search}
          aria-label="객체 타입 필터"
          onChange={(e) => filter(e.target.value)}
          placeholder="이름 또는 API 이름 검색"
        />
        <div className="max-h-48 min-h-20 divide-y overflow-auto rounded-sm border">
          {types.map((t) => (
            <label
              key={t.apiName}
              className="flex items-center gap-2 px-3 py-2.5 hover:bg-accent"
            >
              <input
                type="checkbox"
                aria-label={t.apiName}
                checked={members.includes(t.apiName)}
                disabled={members.length >= 200 && !members.includes(t.apiName)}
                onChange={() => toggle(t.apiName)}
              />
              <span className="min-w-0 flex-1 truncate">{t.displayName}</span>
              <span className="max-w-1/2 truncate font-mono text-[11px] text-muted-foreground">
                {t.apiName}
              </span>
            </label>
          ))}
          {!types.length ? (
            <p className="p-3 text-muted-foreground">
              조건에 맞는 객체 타입이 없습니다.
            </p>
          ) : null}
        </div>
      </fieldset>
      {stale ? (
        <p role="alert" className="text-xs text-destructive">
          저장된 그룹이 변경되었습니다. 이 창을 닫고 최신 그룹에서 변경 사항을
          확인하세요.
        </p>
      ) : !editable ? (
        <p role="alert" className="text-xs text-destructive">
          그룹을 저장하려면 프로젝트 편집 권한이 필요합니다.
        </p>
      ) : null}
      <DialogFooter>
        <Button variant="outline" size="sm" onClick={() => model.show(null)}>
          취소
        </Button>
        <Button
          size="sm"
          disabled={
            !editable || stale || !name.trim() || model.busy || !changed
          }
          onClick={() => void submit()}
        >
          {group ? "변경 저장" : "그룹 만들기"}
        </Button>
      </DialogFooter>
    </>
  );
}

function Membership({ model, home, object }: View & { object: string }) {
  const [search, filter] = useState("");
  const groups = home.groups.filter((g) =>
    [g.displayName, projectName(model, g.projectId)].some((v) =>
      v.toLowerCase().includes(search.trim().toLowerCase()),
    ),
  );
  const canCreate = home.projects.some((p) => p.canEdit);
  async function change(g: OntologyTypeGroup) {
    const members = g.objectTypes.includes(object)
      ? g.objectTypes.filter((v) => v !== object)
      : [...g.objectTypes, object];
    await model.group(
      {
        projectId: g.projectId,
        displayName: g.displayName,
        description: g.description,
        objectTypes: members,
        expectedVersion: g.version,
      },
      g.id,
    );
  }
  return (
    <>
      <DialogHeader>
        <DialogTitle>그룹 관리</DialogTitle>
        <DialogDescription>
          {object}의 그룹을 선택해 바로 추가하거나 제외하세요. 변경은 해당
          프로젝트에 저장됩니다.
        </DialogDescription>
      </DialogHeader>
      <Input
        value={search}
        onChange={(e) => filter(e.target.value)}
        aria-label="그룹 찾기"
        placeholder="그룹 또는 프로젝트 검색"
      />
      <div className="max-h-72 divide-y overflow-auto rounded-sm border">
        {groups.map((g) => {
          const member = g.objectTypes.includes(object);
          return (
            <button
              key={g.id}
              className="flex w-full items-center gap-2.5 p-3 text-left text-xs hover:bg-accent disabled:text-muted-foreground"
              aria-pressed={member}
              disabled={
                model.busy ||
                !g.canEdit ||
                (!member && g.objectTypes.length >= 200)
              }
              onClick={() => void change(g)}
            >
              <Grid2X2 size={16} className="shrink-0 text-teal-600" />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">
                  {g.displayName}
                </span>
                <span className="mt-1 block truncate text-muted-foreground">
                  {projectName(model, g.projectId)} · 객체 타입{" "}
                  {g.objectTypes.length}개
                </span>
              </span>
              {member ? <Check size={14} /> : null}
              {!g.canEdit
                ? "보기 전용"
                : member
                  ? "그룹에서 제외"
                  : g.objectTypes.length >= 200
                    ? "정원 초과"
                    : "그룹에 추가"}
            </button>
          );
        })}
        {!groups.length ? (
          <p className="p-3 text-xs text-muted-foreground">
            표시할 그룹이 없습니다.
          </p>
        ) : null}
      </div>
      {!canCreate ? (
        <p className="text-xs text-muted-foreground">
          저장할 프로젝트의 편집 권한이 필요합니다.
        </p>
      ) : null}
      <DialogFooter>
        <Button
          variant="outline"
          size="sm"
          disabled={!canCreate || model.busy}
          onClick={() => model.show({ type: "group", initial: object })}
        >
          <Plus size={13} />새 그룹
        </Button>
        <Button size="sm" onClick={() => model.show(null)}>
          닫기
        </Button>
      </DialogFooter>
    </>
  );
}
export function DiscoveryDialog({
  model,
  catalog,
  onSaved,
}: {
  model: DiscoveryModel;
  catalog: OntologyCatalog;
  onSaved: (id: string) => void;
}) {
  const { home, editor } = model;
  if (!home || !editor) return null;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) model.show(null);
      }}
    >
      <DialogContent
        className="max-h-[90dvh] overflow-y-auto sm:max-w-lg"
        showCloseButton={!model.busy}
      >
        {editor.type === "settings" ? (
          <ConfigureDiscovery model={model} home={home} />
        ) : editor.type === "membership" ? (
          <Membership model={model} home={home} object={editor.object} />
        ) : (
          <EditTypeGroup
            model={model}
            home={home}
            group={editor.group}
            initial={editor.initial}
            catalog={catalog}
            onSaved={onSaved}
          />
        )}
        {model.warning ? (
          <p role="alert" className="text-xs text-destructive">
            {model.warning}
          </p>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

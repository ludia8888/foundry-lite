import type {
  GenericObject,
  ObjectFilter,
  ObjectSetCreateRequest,
  ObjectSetSummary,
} from "@foundry-lite/sdk";
import {
  useFoundryLiteClient,
  useFoundryLiteMutation,
  type FoundryLiteOntologyObjectView,
} from "@foundry-lite/sdk/react";
import { Layers } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { useCreateObjectSet } from "../hooks/use-create-object-set";
import { useScreenQuery } from "@/lib/use-screen-query";
import { EmptyState } from "@/components/shared/EmptyState";
import { ErrorState } from "@/components/shared/ErrorState";
import { LoadingState } from "@/components/shared/LoadingState";
import { StatusPill } from "@/components/shared/StatusPill";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";

import {
  parseObjectFilterToPills,
  type FilterPill,
  type SavedScope,
} from "../lib/explorer-model";

type SetKind = "dynamic" | "static";

interface ObjectSetDialogProps {
  objectView: FoundryLiteOntologyObjectView | null;
  pills: FilterPill[];
  where: ObjectFilter | undefined;
  objects: GenericObject[];
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  onApplyPills: (pills: FilterPill[]) => void;
  onOpenScope: (scope: SavedScope) => void;
}

function SavedSetRow({
  set,
  onApplyPills,
  onOpenScope,
}: {
  set: ObjectSetSummary;
  onApplyPills: (pills: FilterPill[]) => void;
  onOpenScope: (scope: SavedScope) => void;
}) {
  const isDynamic = set.setType === "dynamic";
  const client = useFoundryLiteClient();
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const load = useFoundryLiteMutation(
    async (id: string) => {
      const detail = await client.objectSets.get(id);
      if (detail.objectType !== set.objectType || detail.setType !== "dynamic")
        return [];
      return (
        parseObjectFilterToPills(
          (detail.definition as { filter?: unknown }).filter ?? null,
        ) ?? []
      );
    },
    {
      lockKey: (id) => id,
      onSuccess: (filters) => {
        if (active.current && filters.length) onApplyPills(filters);
      },
    },
  );
  return (
    <div className="flex items-center gap-2 border-b px-3 py-2 text-xs last:border-b-0">
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium">{set.name}</div>
        <div className="truncate font-mono text-[10px] text-muted-foreground">
          {set.id} · {set.accessScope === "private" ? "비공개" : "공유"}
        </div>
        {load.error || load.result?.length === 0 ? (
          <p role="status" className="text-muted-foreground">
            {load.error
              ? "필터를 불러오지 못했습니다. 다시 시도해 주세요."
              : "적용할 단일 필터가 없습니다. 목록 열기로 확인해 주세요."}
          </p>
        ) : null}
      </div>
      <StatusPill intent={isDynamic ? "info" : "neutral"}>
        {isDynamic ? "동적" : set.setType === "static" ? "정적" : "연결"}
      </StatusPill>
      {isDynamic ? (
        <Button
          size="sm"
          variant="outline"
          disabled={load.isRunning}
          onClick={() => void load.execute(set.id)}
        >
          필터 적용
        </Button>
      ) : null}
      <Button
        size="sm"
        variant="outline"
        onClick={() => onOpenScope({ id: set.id, name: set.name })}
      >
        목록 열기
      </Button>
    </div>
  );
}

/** ObjectSet 저장/재사용 다이얼로그: 현재 필터(동적) 또는 결과 ID(정적) 저장. */
export function ObjectSetDialog({
  objectView,
  pills,
  where,
  objects,
  isOpen,
  onOpenChange,
  onApplyPills,
  onOpenScope,
}: ObjectSetDialogProps) {
  const client = useFoundryLiteClient();
  const apiName = objectView?.apiName ?? null;
  const [name, setName] = useState("");
  const [setKind, setSetKind] = useState<SetKind>("dynamic");

  const loadSets = useCallback(() => {
    return client.objectSets.summaries(apiName ? { objectType: apiName } : {});
  }, [apiName, client]);
  const listQuery = useScreenQuery(["object-sets", apiName], loadSets, {
    enabled: isOpen,
  });

  const createSet = useCreateObjectSet();
  const createMutation = useFoundryLiteMutation(
    async (payload: ObjectSetCreateRequest) => (await createSet(payload)).item,
    {
      lockKey: () => "object-sets.create",
      onSuccess: () => {
        setName("");
        void listQuery.reload();
      },
    },
  );

  const canSaveDynamic = !!where;
  const canSaveStatic = objects.length > 0;
  const canSubmit =
    apiName !== null &&
    name.trim().length > 0 &&
    (setKind === "dynamic" ? canSaveDynamic : canSaveStatic);

  const handleCreate = () => {
    if (!apiName || !canSubmit) return;
    const payload: ObjectSetCreateRequest =
      setKind === "dynamic"
        ? {
            name: name.trim(),
            objectType: apiName,
            setType: "dynamic",
            filter: (where ?? null) as Record<string, unknown> | null,
          }
        : {
            name: name.trim(),
            objectType: apiName,
            setType: "static",
            ids: objects.map((object) => object.objectId),
          };
    void createMutation.execute(payload);
  };

  const sets = listQuery.data?.items ?? [];

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-1.5 text-sm">
            <Layers className="size-4" />
            ObjectSet
          </DialogTitle>
          <DialogDescription className="text-xs">
            선택한 쪽의 결과를 저장합니다. 연결된 객체나 불러온 목록은 저장
            시점의 식별자로 고정됩니다.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-2 rounded border p-3">
            <div className="section-label">새 ObjectSet 저장</div>
            <Input
              className="h-8 text-xs"
              placeholder="ObjectSet 이름"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
            <RadioGroup
              value={setKind}
              onValueChange={(next) => setSetKind(next as SetKind)}
              className="gap-1.5"
            >
              <Label className="flex items-start gap-2 text-xs font-normal">
                <RadioGroupItem value="dynamic" disabled={!canSaveDynamic} />
                <span>
                  동적 · 선택한 결과의 검색 조건 저장{" "}
                  {pills.length ? `(필터 ${pills.length}개)` : ""}
                  {!canSaveDynamic ? (
                    <span className="block text-[10px] text-muted-foreground">
                      조건이나 검색어를 먼저 지정해 주세요.
                    </span>
                  ) : null}
                </span>
              </Label>
              <Label className="flex items-start gap-2 text-xs font-normal">
                <RadioGroupItem value="static" disabled={!canSaveStatic} />
                <span>
                  정적 · 현재 페이지에 표시된 {objects.length}개만 고정
                </span>
              </Label>
            </RadioGroup>
            {createMutation.error ? (
              <ErrorState error={createMutation.error} />
            ) : null}
            {createMutation.result ? (
              <div className="space-y-0.5 rounded border border-success/40 bg-success/5 p-2 font-mono text-[11px] text-muted-foreground">
                <div className="flex items-center gap-2 font-sans">
                  <StatusPill intent="success">저장됨</StatusPill>
                  <span>{createMutation.result.name}</span>
                </div>
                <div>set_id={createMutation.result.id}</div>
                {createMutation.requestId ? (
                  <div>request_id={createMutation.requestId}</div>
                ) : null}
              </div>
            ) : null}
            <Button
              size="sm"
              className="w-full"
              disabled={!canSubmit || createMutation.isRunning}
              onClick={handleCreate}
            >
              {createMutation.isRunning ? "저장 중..." : "저장"}
            </Button>
          </div>
          <div className="rounded border">
            <div className="section-label border-b px-3 py-2">
              저장된 ObjectSet
              {objectView ? ` · ${objectView.displayName}` : null}
            </div>
            {listQuery.isLoading ? (
              <LoadingState rowCount={3} className="p-3" />
            ) : listQuery.error ? (
              <ErrorState
                error={listQuery.error}
                onRetry={() => void listQuery.reload()}
                className="m-3"
              />
            ) : sets.length === 0 ? (
              <EmptyState
                title="저장된 ObjectSet이 없습니다"
                description="필터를 구성한 뒤 위에서 저장하면 목록에 나타납니다."
                className="m-3 border-none p-4"
              />
            ) : (
              <div className="max-h-52 overflow-auto">
                {sets.map((set) => (
                  <SavedSetRow
                    key={set.id}
                    set={set}
                    onOpenScope={(scope) => {
                      onOpenScope(scope);
                      onOpenChange(false);
                    }}
                    onApplyPills={(nextPills) => {
                      onApplyPills(nextPills);
                      onOpenChange(false);
                    }}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

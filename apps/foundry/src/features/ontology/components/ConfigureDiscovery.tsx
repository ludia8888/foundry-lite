import type { OntologyDiscovery } from "@foundry-lite/sdk";
import { ArrowDown, ArrowUp, GripVertical, Plus, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { DiscoveryModel } from "../lib/use-discovery";
import { projectName, sections } from "./DiscoveryPins";

export function ConfigureDiscovery({
  model,
  home,
}: {
  model: DiscoveryModel;
  home: OntologyDiscovery;
}) {
  const [version] = useState(home.version);
  const [count, setCount] = useState(home.itemsPerSection);
  const [list, setList] = useState(home.sections);
  const [choice, choose] = useState("");
  const [dragged, drag] = useState<number | null>(null);
  const names = sections(model);
  const available = [...names].filter(([id]) => !list.includes(id));
  function move(from: number, to: number) {
    if (to < 0 || to >= list.length || from === to) return;
    const next = list.slice();
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    setList(next);
  }
  async function submit() {
    const done = await model.save({
      operation: "configure",
      expectedVersion: version,
      sections: list,
      itemsPerSection: count,
    });
    if (done) model.show(null);
  }
  const changed =
    count !== home.itemsPerSection ||
    list.join(",") !== home.sections.join(",");
  return (
    <>
      <DialogHeader>
        <DialogTitle>홈 화면 설정</DialogTitle>
        <DialogDescription>
          내 홈에 표시할 항목을 고르세요. 끌어 놓거나 화살표로 순서를 바꿀 수
          있습니다.
        </DialogDescription>
      </DialogHeader>
      <div className="flex flex-wrap items-end justify-between gap-2 text-xs">
        <label className="grid gap-1.5">
          섹션당 항목 수
          <select
            className="h-8 rounded-sm border bg-background px-2"
            value={count}
            onChange={(e) => setCount(Number(e.target.value))}
          >
            {[3, 6, 9, 12].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <div className="flex min-w-0 flex-wrap items-end gap-1">
          <label className="grid min-w-0 gap-1.5">
            섹션 추가
            <select
              aria-label="섹션 추가"
              className="h-8 w-56 max-w-full min-w-0 rounded-sm border bg-background px-2"
              value={choice}
              onChange={(e) => choose(e.target.value)}
            >
              <option value="">섹션 또는 그룹 선택</option>
              {available.map(([id, name]) => {
                const group = home.groups.find((g) => "group:" + g.id === id);
                return (
                  <option key={id} value={id}>
                    {group ? projectName(model, group.projectId) + " / " : ""}
                    {name}
                  </option>
                );
              })}
            </select>
          </label>
          <Button
            variant="outline"
            size="sm"
            disabled={!choice || list.length >= 12}
            onClick={() => {
              setList([...list, choice]);
              choose("");
            }}
          >
            <Plus size={13} />
            추가
          </Button>
        </div>
      </div>
      <ol aria-label="홈 섹션 순서" className="space-y-1.5">
        {list.map((key, i) => (
          <li
            key={key}
            draggable
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = "move";
              drag(i);
            }}
            onDragEnd={() => drag(null)}
            onDragOver={(e) => {
              if (dragged !== null) e.preventDefault();
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (dragged !== null) move(dragged, i);
              drag(null);
            }}
            className="flex cursor-grab items-center gap-1 rounded-sm border bg-background p-2 text-xs"
          >
            <GripVertical className="mr-1 text-muted-foreground" size={14} />
            <span className="min-w-0 flex-1 truncate">{names.get(key)}</span>
            <button
              className="rounded p-1.5 hover:bg-accent disabled:opacity-30"
              aria-label={names.get(key) + " 위로"}
              disabled={!i}
              onClick={() => move(i, i - 1)}
            >
              <ArrowUp size={14} />
            </button>
            <button
              className="rounded p-1.5 hover:bg-accent disabled:opacity-30"
              aria-label={names.get(key) + " 아래로"}
              disabled={i === list.length - 1}
              onClick={() => move(i, i + 1)}
            >
              <ArrowDown size={14} />
            </button>
            <button
              className="rounded p-1.5 hover:bg-accent disabled:opacity-30"
              aria-label={names.get(key) + " 제외"}
              disabled={list.length === 1}
              onClick={() => setList(list.filter((v) => v !== key))}
            >
              <X size={14} />
            </button>
          </li>
        ))}
      </ol>
      {version !== home.version ? (
        <p role="alert" className="text-xs text-destructive">
          다른 화면에서 개인 설정이 바뀌었습니다. 이 창을 닫고 최신 설정으로
          다시 시작하세요.
        </p>
      ) : null}
      <DialogFooter>
        <Button size="sm" variant="outline" onClick={() => model.show(null)}>
          취소
        </Button>
        <Button
          size="sm"
          onClick={() => void submit()}
          disabled={!changed || model.busy || version !== home.version}
        >
          적용
        </Button>
      </DialogFooter>
    </>
  );
}

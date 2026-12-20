import type { WorkshopModule, WorkshopVersionInfo } from "@foundry-lite/sdk";
import {
  BadgeCheck,
  Ellipsis,
  Eye,
  GitCompareArrows,
  History,
  Pencil,
  RotateCcw,
  Upload,
} from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";

import type { WorkshopEditor } from "../lib/use-workshop-module";
import type { VersionIntent } from "./VersionsDialog";

type Props = {
  editor: WorkshopEditor;
  module: WorkshopModule;
  onOpen: (intent: VersionIntent) => void;
  onView: (version: number) => void;
  onMore: () => void;
  canLoad: boolean;
  busy: boolean;
  rows: WorkshopVersionInfo[];
};

function time(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "저장 시각 기록 없음"
    : date.toLocaleString("ko-KR", {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
}

export function VersionHistory({
  editor,
  module,
  onOpen,
  onView,
  onMore,
  canLoad,
  busy,
  rows,
}: Props) {
  const [openMenu, setMenu] = useState<number | null>(null);
  const prefs = {
    autoPublish: module.autoPublish,
    promptDescription: module.promptDescription,
  };
  const changeSetting = (key: keyof typeof prefs, value: boolean) =>
    void editor.send({
      kind: "settings",
      preferences: { ...prefs, [key]: value },
    });
  const locked = busy || !module.headVersion || editor.blocked;
  return (
    <>
      <div className="space-y-4">
        {(
          [
            [
              "autoPublish",
              "저장할 때 자동 게시",
              "새 버전을 저장하거나 복원하면 사용자가 보는 화면도 바뀝니다.",
            ],
            [
              "promptDescription",
              "저장할 때마다 버전 설명 요청",
              "저장하기 전에 변경한 내용을 선택적으로 기록할 수 있습니다.",
            ],
          ] as const
        ).map(([key, title, explanation]) => (
          <label className="flex cursor-pointer items-start gap-3" key={key}>
            <Switch
              disabled={locked}
              checked={prefs[key]}
              aria-label={title}
              className="mt-0.5 data-[state=checked]:bg-[#215db0]"
              onCheckedChange={(v) => changeSetting(key, v)}
            />
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-[#1c2127]">
                {title}
              </span>
              <span className="mt-0.5 block text-xs leading-5 text-[#5f6b7c]">
                {explanation}
              </span>
            </span>
          </label>
        ))}
      </div>
      {!rows.length ? (
        <div className="rounded border bg-white px-4 py-10 text-center text-xs text-slate-600">
          <History className="mx-auto mb-3 size-7 text-slate-400" />
          <p className="mb-1 text-sm font-medium text-slate-800">
            아직 저장한 버전이 없습니다.
          </p>
          초안을 처음 저장하면 이력과 설정을 사용할 수 있습니다.
        </div>
      ) : (
        <div
          className="divide-y rounded border border-[#d8dfe6] bg-white"
          aria-label="저장한 버전 목록"
        >
          {rows.map((row, index) => {
            const current = row.version === module.publishedVersion;
            const previous = rows[index + 1]?.version;
            return (
              <section
                key={row.version}
                aria-label={"버전 " + row.version}
                className="p-3 sm:p-4"
              >
                <div className="flex items-center gap-1.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2">
                      <button
                        type="button"
                        className="text-sm font-semibold text-slate-900 hover:underline"
                        aria-label={"버전 " + row.version + " 보기"}
                        onClick={() => onView(row.version)}
                        disabled={busy}
                      >
                        v{row.version}
                      </button>
                      <span
                        className="truncate text-[13px] text-[#215db0]"
                        title={row.editor ?? undefined}
                      >
                        {row.editor ?? "편집자 기록 없음"}
                      </span>
                      {row.version === module.headVersion ? (
                        <span className="whitespace-nowrap text-[11px] text-slate-500">
                          최신
                        </span>
                      ) : null}
                    </div>
                    <time
                      className="mt-0.5 block text-[11px] text-[#5f6b7c]"
                      dateTime={row.createdAt}
                    >
                      {time(row.createdAt)}
                    </time>
                  </div>
                  {current ? (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-sm bg-[#e0edfc] px-1.5 py-1 text-xs text-[#1f58a7]">
                      <BadgeCheck className="size-4" />
                      게시됨
                    </span>
                  ) : null}
                  <DropdownMenu
                    open={openMenu === row.version}
                    onOpenChange={(open) => setMenu(open ? row.version : null)}
                  >
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={"버전 " + row.version + " 작업"}
                        disabled={busy}
                      >
                        <Ellipsis />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="min-w-44">
                      <DropdownMenuItem onSelect={() => onView(row.version)}>
                        <Eye />이 버전 보기
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        disabled={locked || current}
                        onSelect={() =>
                          onOpen({ kind: "publish", version: row.version })
                        }
                      >
                        <Upload />이 버전 게시
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        disabled={locked || editor.dirty}
                        onSelect={() =>
                          onOpen({ kind: "restore", version: row.version })
                        }
                      >
                        <RotateCcw />이 버전으로 복원
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        disabled={locked}
                        onSelect={() =>
                          onOpen({
                            kind: "describe",
                            version: row.version,
                            note: row.description,
                          })
                        }
                      >
                        <Pencil />
                        버전 설명 편집
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        disabled={!previous && rows.length < 2}
                        onSelect={() =>
                          onOpen({
                            kind: "changes",
                            start: previous ?? row.version,
                            end: previous ? row.version : module.headVersion,
                          })
                        }
                      >
                        <GitCompareArrows />
                        변경 내역 보기
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
                {row.description ? (
                  <p className="mt-3 whitespace-pre-wrap break-words rounded-sm bg-[#f5f7f9] px-3 py-2 text-[13px] leading-5 text-slate-800">
                    {row.description}
                  </p>
                ) : null}
              </section>
            );
          })}
          {canLoad ? (
            <div className="p-2 text-center">
              <Button variant="ghost" disabled={busy} onClick={onMore}>
                이전 버전 더 보기
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </>
  );
}

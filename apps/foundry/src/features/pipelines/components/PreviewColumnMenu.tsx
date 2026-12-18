import {
  ArrowDown,
  ArrowUp,
  ChartBar,
  ChevronDown,
  Copy,
  Filter,
  Pin,
  X,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import type { SampleFilter, SampleOrder } from "../preview-table-model";

interface ColumnMenuProps {
  field: string;
  type: string;
  pinned: boolean;
  active: boolean;
  sort: SampleOrder["direction"] | undefined;
  changeSort: (sort: SampleOrder | null) => void;
  changePin: (field: string | null) => void;
  changeFilter: (filter: SampleFilter) => void;
  showStats: (field: string) => void;
}

async function copyColumn(field: string) {
  try {
    await navigator.clipboard.writeText(field);
    toast.success("열 이름을 복사했습니다.");
  } catch {
    toast.error("클립보드에 접근하지 못했습니다.");
  }
}

export function PreviewColumnMenu({
  field,
  type,
  pinned,
  active,
  sort,
  changeSort,
  changePin,
  changeFilter,
  showStats,
}: ColumnMenuProps) {
  const [open, setOpen] = useState(false);
  return (
    <DropdownMenu modal={false} open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={field + " 열 메뉴"}
          onContextMenu={(event) => {
            event.preventDefault();
            setOpen(true);
          }}
          className={cn(
            "block w-full min-w-32 px-2 py-1 text-left font-medium hover:bg-slate-200",
            active && "bg-blue-100 text-blue-900",
          )}
        >
          <span className="flex items-center gap-1">
            {pinned && <Pin className="size-3 shrink-0" />}
            <span className="min-w-0 flex-1 truncate" title={field}>
              {field}
            </span>
            {sort === "ascending" && <ArrowUp className="size-3 shrink-0" />}
            {sort === "descending" && <ArrowDown className="size-3 shrink-0" />}
            <ChevronDown className="size-3 shrink-0 text-slate-500" />
          </span>
          <span className="block text-[10px] font-normal text-slate-500">
            {type}
          </span>
        </button>
      </DropdownMenuTrigger>
      {open && (
        <DropdownMenuContent
          align="start"
          className="[&_[role=menuitem]]:text-xs"
          aria-label={field + " 열 작업"}
        >
          <DropdownMenuItem onSelect={() => changePin(pinned ? null : field)}>
            <Pin />
            {pinned ? "열 고정 해제" : "열 고정"}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={() => changeFilter({ field, mode: "contains", text: "" })}
          >
            <Filter />
            필터
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => changeSort({ field, direction: "ascending" })}
          >
            <ArrowUp />
            오름차순 정렬
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => changeSort({ field, direction: "descending" })}
          >
            <ArrowDown />
            내림차순 정렬
          </DropdownMenuItem>
          {sort && (
            <DropdownMenuItem onSelect={() => changeSort(null)}>
              <X />
              정렬 해제
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => showStats(field)}>
            <ChartBar />
            통계 보기
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void copyColumn(field)}>
            <Copy />열 이름 복사
          </DropdownMenuItem>
        </DropdownMenuContent>
      )}
    </DropdownMenu>
  );
}

export function PreviewFilter({
  filter,
  change,
}: {
  filter: SampleFilter;
  change: (next: SampleFilter | null) => void;
}) {
  return (
    <div className="flex items-center gap-1">
      <Filter className="size-3" />
      <span className="max-w-32 truncate font-medium" title={filter.field}>
        {filter.field}
      </span>
      <select
        aria-label="표본 비교 조건"
        value={filter.mode}
        className="h-6 rounded-sm border px-1"
        onChange={(event) =>
          change({
            ...filter,
            mode: event.target.value as SampleFilter["mode"],
          })
        }
      >
        <option value="contains">포함</option>
        <option value="equals">일치</option>
        <option value="empty">NULL 또는 누락</option>
        <option value="present">값 있음</option>
      </select>
      {(filter.mode === "contains" || filter.mode === "equals") && (
        <input
          aria-label="표본 필터 값"
          className="h-6 w-32 rounded-sm border px-1"
          placeholder="값 입력"
          value={filter.text}
          onChange={(event) => change({ ...filter, text: event.target.value })}
        />
      )}
      <button
        type="button"
        aria-label="표본 필터 해제"
        className="p-1 hover:bg-slate-100"
        onClick={() => change(null)}
      >
        <X className="size-3" />
      </button>
    </div>
  );
}

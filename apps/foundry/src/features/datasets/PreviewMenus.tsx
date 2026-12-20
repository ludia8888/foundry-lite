import type {
  DatasetPreviewFilter,
  DatasetPreviewOperator,
  DatasetPreviewSort,
} from "@foundry-lite/sdk";
import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  ChevronDown,
  Copy,
  Filter,
  ListFilter,
  ListX,
} from "lucide-react";
import {
  cloneElement,
  useState,
  type ReactElement,
  type ComponentProps,
} from "react";
import { toast } from "sonner";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import {
  formatCellValue,
  formatColumnType,
  type SchemaColumn,
} from "./dataset-schema";

export const labels: Record<DatasetPreviewOperator, string> = {
  eq: "같음",
  neq: "같지 않음",
  contains: "포함",
  gt: "초과",
  gte: "이상",
  lt: "미만",
  lte: "이하",
  isNull: "비어 있음",
  isNotNull: "값 있음",
};

export function isNumeric(type: string) {
  return /^(integer|long|float|number|double|decimal)$/.test(type);
}

export function cellFilter(
  column: string,
  value: unknown,
  include: boolean,
): DatasetPreviewFilter | null {
  if (value == null)
    return { column, operator: include ? "isNull" : "isNotNull" };
  if (
    typeof value !== "string" &&
    typeof value !== "boolean" &&
    typeof value !== "number"
  )
    return null;
  return { column, operator: include ? "eq" : "neq", value };
}

const action =
  "flex h-8 w-full items-center gap-2 rounded px-2 text-left text-xs hover:bg-accent focus-visible:bg-accent disabled:opacity-40";
const input = "min-w-0 rounded border bg-background px-2 py-1.5 text-xs";

function operators(type: string): DatasetPreviewOperator[] {
  const result: DatasetPreviewOperator[] = ["eq", "neq"];
  if (isNumeric(type) || /date|time/.test(type))
    result.push("gt", "gte", "lt", "lte");
  if (type === "string" || type === "text") result.push("contains");
  return [...result, "isNull", "isNotNull"];
}

function FilterForm({
  column,
  onApply,
}: {
  column: SchemaColumn;
  onApply: (filter: DatasetPreviewFilter) => void;
}) {
  const [operator, setOperator] = useState<DatasetPreviewOperator>("eq");
  const [text, setText] = useState(column.type === "boolean" ? "true" : "");
  const noValue = operator === "isNull" || operator === "isNotNull";
  const isTime = /date|time/.test(column.type);
  const valid =
    noValue ||
    (text.trim() !== "" &&
      (!isNumeric(column.type) || Number.isFinite(Number(text))));
  return (
    <form
      className="mt-1 grid gap-2 border-t px-2 pt-3 pb-1"
      onSubmit={(event) => {
        event.preventDefault();
        if (!valid) return;
        const value = isNumeric(column.type)
          ? Number(text)
          : column.type === "boolean"
            ? text === "true"
            : text;
        onApply({
          column: column.name,
          operator,
          ...(noValue ? {} : { value }),
        });
      }}
    >
      <label className="text-xs font-semibold" htmlFor="preview-operator">
        필터 조건
      </label>
      <select
        id="preview-operator"
        className={input}
        value={operator}
        onChange={(event) =>
          setOperator(event.target.value as DatasetPreviewOperator)
        }
      >
        {operators(column.type).map((key) => (
          <option key={key} value={key}>
            {labels[key]}
          </option>
        ))}
      </select>
      {!noValue &&
        (column.type === "boolean" ? (
          <select
            aria-label="필터 값"
            className={input}
            value={text}
            onChange={(e) => setText(e.target.value)}
          >
            <option value="true">true</option>
            <option value="false">false</option>
          </select>
        ) : (
          <input
            aria-label="필터 값"
            maxLength={4096}
            className={input}
            value={text}
            placeholder="값 입력"
            type={
              isNumeric(column.type)
                ? "number"
                : isTime
                  ? "datetime-local"
                  : "text"
            }
            step="any"
            onChange={(e) => setText(e.target.value)}
          />
        ))}
      <button
        disabled={!valid}
        className="rounded bg-primary py-1.5 text-xs text-primary-foreground disabled:opacity-40"
      >
        필터 적용
      </button>
    </form>
  );
}

interface ColumnMenuProps {
  column: SchemaColumn;
  sort: DatasetPreviewSort | null;
  hasFilter: boolean;
  onFilter: (filter: DatasetPreviewFilter) => void;
  onSort: (sort: DatasetPreviewSort | null) => void;
  onProfile: (name: string) => void;
}

function copyText(text: string) {
  if (!navigator.clipboard) {
    toast.error("이 브라우저에서는 클립보드 복사를 사용할 수 없습니다.");
    return;
  }
  void navigator.clipboard.writeText(text).then(
    () => toast.success("복사했습니다."),
    () => toast.error("클립보드 접근 권한을 확인하세요."),
  );
}

export function ColumnMenu({
  column,
  sort,
  hasFilter,
  onFilter,
  onSort,
  onProfile,
}: ColumnMenuProps) {
  const [open, setOpen] = useState(false);
  const sorted = sort?.column === column.name;
  const Icon = sorted
    ? sort.direction === "asc"
      ? ArrowUp
      : ArrowDown
    : hasFilter
      ? Filter
      : ChevronDown;
  return (
    <th
      scope="col"
      className="border-r border-b bg-secondary text-left align-middle font-normal"
      aria-sort={
        sorted
          ? sort.direction === "asc"
            ? "ascending"
            : "descending"
          : undefined
      }
    >
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={`${column.name} 컬럼 필터 및 정렬`}
            className={cn(
              "flex min-h-11 w-full min-w-32 items-start justify-between gap-2 px-2 py-1 text-left hover:bg-accent",
              (sorted || hasFilter) && "bg-accent text-primary",
            )}
          >
            <span>
              <span
                className="block max-w-64 truncate font-semibold"
                title={column.name}
              >
                {column.name}
              </span>
              <span className="block text-[11px] text-muted-foreground">
                {formatColumnType(column.type)}
              </span>
            </span>
            <Icon className="mt-0.5 size-3.5 shrink-0" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-60 p-1.5">
          <div className="truncate px-2 py-1 text-xs font-semibold">
            {column.name}
          </div>
          {(["asc", "desc"] as const).map((direction) => (
            <button
              key={direction}
              type="button"
              className={action}
              onClick={() => {
                onSort({ column: column.name, direction });
                setOpen(false);
              }}
            >
              {direction === "asc" ? (
                <ArrowUp className="size-3.5" />
              ) : (
                <ArrowDown className="size-3.5" />
              )}
              {direction === "asc" ? "오름차순 정렬" : "내림차순 정렬"}
            </button>
          ))}
          {sorted && (
            <button
              type="button"
              className={action}
              onClick={() => {
                onSort(null);
                setOpen(false);
              }}
            >
              정렬 해제
            </button>
          )}
          <button
            type="button"
            className={action}
            onClick={() => {
              onProfile(column.name);
              setOpen(false);
            }}
          >
            <BarChart3 className="size-3.5" />값 분포 및 통계
          </button>
          <button
            type="button"
            className={action}
            onClick={() => {
              copyText(column.name);
              setOpen(false);
            }}
          >
            <Copy className="size-3.5" />
            컬럼 이름 복사
          </button>
          <FilterForm
            column={column}
            onApply={(filter) => {
              onFilter(filter);
              setOpen(false);
            }}
          />
        </PopoverContent>
      </Popover>
    </th>
  );
}

export function CellMenu({
  column,
  value,
  children,
  onFilter,
}: {
  column: string;
  value: unknown;
  children: ReactElement<ComponentProps<"button">>;
  onFilter: (filter: DatasetPreviewFilter) => void;
}) {
  const [open, setOpen] = useState(false);
  if (!open)
    return cloneElement(children, {
      "aria-haspopup": "dialog",
      onClick: () => setOpen(true),
    });
  const formatted = formatCellValue(value);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align="start" className="w-60 p-1.5">
        <div className="max-h-36 overflow-auto border-b px-2 py-1.5 text-xs whitespace-pre-wrap break-all">
          {formatted}
        </div>
        {[true, false].map((include) => {
          const filter = cellFilter(column, value, include);
          if (!filter || value === "***MASKED***") return null;
          return (
            <button
              key={String(include)}
              type="button"
              className={action}
              onClick={() => {
                onFilter(filter);
                setOpen(false);
              }}
            >
              {include ? (
                <ListFilter className="size-3.5" />
              ) : (
                <ListX className="size-3.5" />
              )}
              {include ? "이 값만 포함" : "이 값 제외"}
            </button>
          );
        })}
        <button
          type="button"
          className={action}
          onClick={() => {
            copyText(formatted);
            setOpen(false);
          }}
        >
          <Copy className="size-3.5" />값 복사
        </button>
      </PopoverContent>
    </Popover>
  );
}

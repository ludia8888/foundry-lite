import type { CheckedObjects } from "../hooks/use-checked-objects";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import type { SortSpec } from "./ResultsRail";
import type { FoundryLiteApiError, GenericObject } from "@foundry-lite/sdk";
import type { FoundryLiteOntologyObjectView } from "@foundry-lite/sdk/react";

import { DataTable, type DataTableColumn } from "@/components/shared/DataTable";
import { ErrorState } from "@/components/shared/ErrorState";
import { LoadingState } from "@/components/shared/LoadingState";
import { StatusPill } from "@/components/shared/StatusPill";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import {
  formatPropertyValue,
  isNumericDataType,
  objectTitle,
  objectTypeIconClass,
  statusIntentFor,
  type ObjectRef,
} from "../lib/explorer-model";
import { InlineActionCell, inlineActionBinding } from "./InlineActionCell";

interface ResultsTableProps {
  hidden: string[];
  setHidden: (names: string[]) => void;
  checked: CheckedObjects;
  objectView: FoundryLiteOntologyObjectView;
  objects: GenericObject[];
  isLoading: boolean;
  error: FoundryLiteApiError | null;
  onRetry: () => void;
  selectedObjectId: string | null;
  nextCursor: string | null;
  pageIndex: number;
  onPrevPage: () => void;
  sort: SortSpec | null;
  onSortChange: (sort: SortSpec | null) => void;
  total: number | null;
  onNextPage: () => void;
  onFirstPage: () => void;
  onOpenObject: (ref: ObjectRef) => void;
  onObjectsChanged: () => void;
}

function buildColumns(
  objectView: FoundryLiteOntologyObjectView,
  onObjectsChanged: () => void,
  hidden: string[],
  sort: SortSpec | null,
  onSortChange: (sort: SortSpec | null) => void,
): DataTableColumn<GenericObject>[] {
  const titleColumn: DataTableColumn<GenericObject> = {
    key: "__title",
    header: "제목",
    render: (object) => (
      <span className="flex items-center gap-1.5">
        <span
          className={cn(
            "flex size-4 items-center justify-center rounded-sm text-[8px] font-bold text-white",
            objectTypeIconClass(object.objectType),
          )}
        >
          {object.objectType.slice(0, 1).toUpperCase()}
        </span>
        <span className="font-medium text-primary">
          {objectTitle(object, objectView)}
        </span>
      </span>
    ),
  };
  const propertyColumns = objectView.properties
    .filter((p) => !hidden.includes(p.apiName))
    .map<DataTableColumn<GenericObject>>((property) => ({
      key: property.apiName,
      header: (
        <button
          type="button"
          className="flex w-full items-center gap-1 text-left hover:text-primary"
          aria-label={property.displayName + " 정렬"}
          onClick={() => {
            const direction =
              sort?.property === property.apiName ? sort.direction : null;
            onSortChange(
              direction === "desc"
                ? null
                : {
                    property: property.apiName,
                    direction: direction ? "desc" : "asc",
                  },
            );
          }}
        >
          {property.displayName}
          {sort?.property === property.apiName
            ? sort.direction === "asc"
              ? " ↑"
              : " ↓"
            : " ↕"}
        </button>
      ),
      isMono: property.isPrimaryKey || isNumericDataType(property.dataType),
      className: isNumericDataType(property.dataType)
        ? "text-right"
        : undefined,
      render: (object) => {
        const value = object.properties[property.apiName];
        const rendered =
          property.apiName === "status" && typeof value === "string" ? (
            <StatusPill intent={statusIntentFor(value)}>{value}</StatusPill>
          ) : (
            formatPropertyValue(value)
          );
        const choices = objectView.actions
          .map((actionView) => ({
            actionView,
            binding: inlineActionBinding(actionView),
          }))
          .filter(({ actionView, binding }) =>
            Boolean(
              actionView.isEnabled &&
                binding?.propertyApiName === property.apiName,
            ),
          )
          .sort((left, right) =>
            left.actionView.apiName.localeCompare(right.actionView.apiName),
          );
        const inlineAction = choices[0];
        if (property.isEditable && inlineAction?.binding) {
          return (
            <InlineActionCell
              actionView={inlineAction.actionView}
              binding={inlineAction.binding}
              choices={choices.map((c) => c.actionView)}
              object={object}
              property={property}
              onApplied={onObjectsChanged}
            >
              {rendered}
            </InlineActionCell>
          );
        }
        return rendered;
      },
    }));
  const versionColumn: DataTableColumn<GenericObject> = {
    key: "__version",
    header: "버전",
    isMono: true,
    className: "text-right",
    render: (object) => `v${object.objectVersion}`,
  };
  return [titleColumn, ...propertyColumns, versionColumn];
}

/** Results 탭: 전체 폭 객체 테이블 + 커서 페이지네이션 증거. */
export function ResultsTable({
  hidden,
  setHidden,
  checked,
  objectView,
  objects,
  isLoading,
  error,
  onRetry,
  selectedObjectId,
  nextCursor,
  pageIndex,
  onPrevPage,
  total,
  sort,
  onSortChange,
  onNextPage,
  onFirstPage,
  onOpenObject,
  onObjectsChanged,
}: ResultsTableProps) {
  const ids = objects.map((row) => row.objectId);
  const selected = ids.filter((key) => checked.ids.has(key)).length;
  if (isLoading) return <LoadingState rowCount={8} />;
  if (error) return <ErrorState error={error} onRetry={onRetry} />;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between rounded border bg-white px-3 py-1 text-xs">
        <span className="font-semibold">
          {objectView.displayName} · {total?.toLocaleString("ko-KR") ?? "…"}개
        </span>
        {checked.ids.size > 0 && (
          <button
            type="button"
            className="ml-auto mr-2 flex items-center gap-1 rounded-sm bg-[#e6e1fa] px-2 py-1 text-xs font-medium text-[#6245aa]"
            aria-label="선택 해제"
            onClick={checked.clear}
          >
            {checked.ids.size.toLocaleString("ko-KR")}개 선택 ×
          </button>
        )}
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm">
              표시할 속성 {objectView.properties.length - hidden.length}개
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            className="max-h-72 w-56 overflow-auto p-2"
          >
            <button
              className="mb-1 p-1 text-xs text-primary"
              onClick={() => setHidden([])}
            >
              모두 표시
            </button>
            {objectView.properties.map((p) => (
              <label
                key={p.apiName}
                className="flex items-center gap-2 rounded p-1.5 text-xs hover:bg-accent"
              >
                <input
                  type="checkbox"
                  checked={!hidden.includes(p.apiName)}
                  onChange={(e) =>
                    setHidden(
                      e.target.checked
                        ? hidden.filter((name) => name !== p.apiName)
                        : [...hidden, p.apiName],
                    )
                  }
                />
                {p.displayName}
              </label>
            ))}
          </PopoverContent>
        </Popover>
      </div>
      <DataTable
        columns={[
          {
            key: "__selected",
            className: "w-9 px-2",
            header: (
              <input
                type="checkbox"
                aria-label="현재 페이지 전체 선택"
                disabled={!ids.length}
                className="size-3.5 cursor-pointer align-middle accent-[#2d72d2]"
                ref={(element) => {
                  if (element)
                    element.indeterminate =
                      selected > 0 && selected < ids.length;
                }}
                checked={!!ids.length && selected === ids.length}
                onChange={(event) =>
                  checked.change(ids, event.currentTarget.checked)
                }
              />
            ),
            render: (object) => (
              <input
                type="checkbox"
                aria-label={object.objectId + " 선택"}
                className="size-3.5 cursor-pointer align-middle accent-[#2d72d2]"
                checked={checked.ids.has(object.objectId)}
                onClick={(event) => event.stopPropagation()}
                onChange={(event) =>
                  checked.change([object.objectId], event.currentTarget.checked)
                }
              />
            ),
          },
          ...buildColumns(
            objectView,
            onObjectsChanged,
            hidden,
            sort,
            onSortChange,
          ),
        ]}
        rows={objects}
        rowKey={(object) => object.objectId}
        selectedKey={selectedObjectId}
        onRowClick={(object) =>
          onOpenObject({
            objectType: object.objectType,
            objectId: object.objectId,
          })
        }
        emptyMessage="조건에 맞는 객체가 없습니다. 필터를 조정해 보세요."
      />
      <div className="flex flex-wrap items-center gap-2 rounded border bg-card px-3 py-1.5">
        <span className="font-mono text-[11px] text-muted-foreground">
          {pageIndex + 1}페이지 · {objects.length}행
        </span>
        {nextCursor ? (
          <span className="max-w-64 truncate font-mono text-[10px] text-muted-foreground">
            다음 결과가 있습니다
          </span>
        ) : (
          <span className="font-mono text-[10px] text-muted-foreground">
            마지막 페이지
          </span>
        )}
        <div className="ml-auto flex items-center gap-1.5">
          {pageIndex > 0 ? (
            <>
              <Button size="sm" variant="outline" onClick={onPrevPage}>
                이전 페이지
              </Button>
              <Button size="sm" variant="outline" onClick={onFirstPage}>
                첫 페이지로
              </Button>
            </>
          ) : null}
          <Button
            size="sm"
            variant="outline"
            disabled={!nextCursor}
            onClick={onNextPage}
          >
            다음 페이지
          </Button>
        </div>
      </div>
    </div>
  );
}

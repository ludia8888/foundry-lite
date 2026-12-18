import type { GenericObject } from "@foundry-lite/sdk";
import type { FoundryLiteOntologyActionView as Action } from "@foundry-lite/sdk/react";
import { ChevronDown, ExternalLink, Zap } from "lucide-react";
import { useState } from "react";
import {
  DropdownMenu,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { objectTypeIconClass, objectTitle } from "../lib/explorer-model";
import type { PreviewData } from "../lib/selection-preview";
import { ActionTargetPicker } from "./ActionTargetPicker";
import { SelectionMenu } from "./SelectionMenu";

function ObjectMark({
  name,
  large = false,
}: {
  name: string;
  large?: boolean;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex shrink-0 items-center justify-center rounded-sm font-bold text-white",
        large ? "size-8 text-sm" : "size-5 text-[11px]",
        objectTypeIconClass(name),
      )}
    >
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

type Props = {
  data: PreviewData;
  objects: GenericObject[];
  selected: GenericObject;
  onSelect: (id: string) => void;
  label: string;
};

export function SelectionCards({
  data,
  objects,
  selected,
  onSelect,
  label,
}: Props) {
  const [action, setAction] = useState<Action | null>(null);
  const { view, onOpen, version, where } = data;
  const title = objectTitle(selected, view);
  return (
    <div className="@container min-w-0" role="group" aria-label={label}>
      {objects.length > 1 && (
        <div className="@container border-b bg-slate-50 p-2">
          <label className="flex min-w-0 items-center gap-1.5 rounded-sm border border-blue-300 bg-blue-50 p-1.5 @[245px]:hidden">
            <ObjectMark name={view.apiName} />
            <select
              aria-label={label + " 선택"}
              className="min-w-0 flex-1 bg-transparent text-[12px] text-blue-800 outline-offset-1"
              value={selected.objectId}
              onChange={(event) => onSelect(event.currentTarget.value)}
            >
              {objects.map((row) => {
                const name = objectTitle(row, view);
                return (
                  <option key={row.objectId} value={row.objectId}>
                    {name === row.objectId ? name : name + " · " + row.objectId}
                  </option>
                );
              })}
            </select>
          </label>
          <div className="hidden max-h-24 gap-1.5 overflow-auto @[245px]:grid @[245px]:grid-cols-2 @[390px]:grid-cols-3">
            {objects.map((row) => {
              const name = objectTitle(row, view);
              const active = selected.objectId === row.objectId;
              return (
                <button
                  type="button"
                  key={row.objectId}
                  className={cn(
                    "flex min-w-0 items-center gap-1.5 rounded-sm border p-1.5 text-left text-[11px] focus-visible:outline-offset-[-2px]",
                    active
                      ? "border-blue-400 bg-blue-50 text-blue-800"
                      : "bg-white text-slate-800 hover:border-blue-300",
                  )}
                  title={name + " · " + row.objectId}
                  aria-label={
                    name === row.objectId ? name : name + " · " + row.objectId
                  }
                  aria-pressed={active}
                  onClick={() => onSelect(row.objectId)}
                >
                  <ObjectMark name={view.apiName} />
                  <span className="truncate">{name}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2 p-2 @[215px]:min-h-16 @[215px]:p-2.5">
        <button
          type="button"
          className="group flex min-w-0 flex-1 items-center gap-2 text-left"
          onClick={() => onOpen(selected)}
          title={title + " 새 탭에서 열기"}
          aria-label={title + " 새 탭에서 열기"}
        >
          <span className="hidden @[190px]:inline">
            <ObjectMark name={view.apiName} large />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[11px] text-slate-500">
              {view.displayName} · v{selected.objectVersion}
            </span>
            <span className="flex items-center gap-1 text-[13px] font-semibold group-hover:text-blue-700">
              <span className="truncate">{title}</span>
              <ExternalLink className="size-3 shrink-0 opacity-60" />
            </span>
          </span>
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger
            className="flex items-center gap-1 rounded-sm border bg-white px-2 py-1 text-xs hover:bg-accent"
            aria-label={title + " 작업"}
            title={title + " 작업"}
          >
            <Zap className="size-3.5 @[210px]:hidden" />
            <span className="hidden @[210px]:inline">작업</span>{" "}
            <ChevronDown className="hidden size-3.5 @[210px]:inline" />
          </DropdownMenuTrigger>
          <SelectionMenu
            count={1}
            selected
            actions={view.actions}
            version={version}
            onSelect={(item) => {
              data.onAction();
              setAction(item);
            }}
            onReload={data.onCatalog}
          />
        </DropdownMenu>
      </div>
      {action && (
        <ActionTargetPicker
          view={view}
          action={action}
          version={version}
          ids={new Set([selected.objectId])}
          where={where}
          total={1}
          onClose={() => setAction(null)}
          onChanged={() => {
            setAction(null);
            data.onCatalog();
            data.onReload();
          }}
        />
      )}
    </div>
  );
}

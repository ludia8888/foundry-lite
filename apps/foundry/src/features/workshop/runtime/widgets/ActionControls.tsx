import type { FoundryLiteOntologyActionView as Action } from "@foundry-lite/sdk/react";
import {
  Check,
  ChevronDown,
  Pencil,
  Play,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { useHeaderPosition } from "../module-header-context";
import type { WidgetConfig } from "../../lib/app-model";

function actionButtonStyle(apiName: string): { bg: string; icon: LucideIcon } {
  const name = apiName.toLowerCase();
  if (/approve|resolve|confirm|complete|activate|accept|assign/.test(name))
    return { bg: "bg-[#238551] hover:bg-[#1c7048]", icon: Check };
  if (/reject|delete|cancel|remove|deactivate|purge|discard/.test(name))
    return { bg: "bg-[#cd4246] hover:bg-[#b83a3e]", icon: X };
  if (/adjust|edit|modify|update|change|revise/.test(name))
    return { bg: "bg-[#c87619] hover:bg-[#ad6614]", icon: Pencil };
  return { bg: "bg-[#2d72d2] hover:bg-[#215db0]", icon: Play };
}

export type ButtonOption = {
  action: Action;
  name: string;
  reason: string | null;
};
type Props = {
  options: ButtonOption[];
  layout: WidgetConfig["actionLayout"];
  onClick: (action: Action) => void;
};

function DirectButton({
  option,
  onClick,
}: {
  option: ButtonOption;
  onClick: Props["onClick"];
}) {
  const icons = useHeaderPosition() === "icons";
  const { action, name, reason } = option;
  const { icon: Icon, bg } = actionButtonStyle(action.apiName);
  return (
    <button
      type="button"
      disabled={!!reason}
      title={reason ?? name}
      aria-label={name}
      onClick={() => onClick(action)}
      className={cn(
        "inline-flex min-h-9 max-w-full items-center gap-2 rounded px-3 py-1.5 text-xs font-semibold text-white shadow-sm disabled:cursor-not-allowed disabled:opacity-50",
        bg,
        icons && "size-9 justify-center gap-0 p-0",
      )}
    >
      <Icon className="size-3.5 shrink-0" />
      {!icons && <span className="truncate">{name}</span>}
    </button>
  );
}

export function ActionControls({ options, layout, onClick }: Props) {
  const icons = useHeaderPosition() === "icons";
  const inline =
    layout === "menu" ? [] : layout === "split" ? options.slice(0, 1) : options;
  const menu = options.slice(inline.length);
  return (
    <div
      className={cn("flex flex-wrap items-center gap-1.5", icons && "flex-col")}
    >
      {inline.map((option) => (
        <DirectButton
          key={option.action.apiName}
          option={option}
          onClick={onClick}
        />
      ))}
      {menu.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label={inline.length ? "다른 작업" : "작업 선택"}
              className={cn(
                "inline-flex min-h-9 items-center gap-2 rounded border bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50",
                icons && "size-9 justify-center p-0",
              )}
            >
              {!icons && (inline.length ? "다른 작업" : "작업 선택")}
              <ChevronDown className="size-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            className="max-w-[min(340px,90vw)]"
          >
            {menu.map(({ action, reason, name }) => (
              <DropdownMenuItem
                key={action.apiName}
                onSelect={() => onClick(action)}
                disabled={!!reason}
                className="flex-col items-start gap-1 text-xs"
              >
                <span>{name}</span>
                {reason && (
                  <span className="text-[11px] text-slate-500">{reason}</span>
                )}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

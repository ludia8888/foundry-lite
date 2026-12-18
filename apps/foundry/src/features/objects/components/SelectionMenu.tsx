import {
  useFoundryLiteClient,
  type FoundryLiteOntologyActionView as Action,
} from "@foundry-lite/sdk/react";
import { useScreenQuery } from "@/lib/use-screen-query";
import { ListPlus, Zap } from "lucide-react";
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import {
  describeAction,
  groupActionReason,
  MAX_ACTION_TARGETS,
  resultLabel,
} from "../lib/action-selection";

type MenuProps = {
  count: number;
  selected: boolean;
  actions: Action[];
  version: string | undefined;
  onReload: () => void;
  onSelect: (action: Action) => void;
  onSaveList?: () => void;
};

export function SelectionMenu(props: MenuProps) {
  const { count, selected, onSaveList } = props;
  return (
    <DropdownMenuContent
      align="end"
      className="w-[min(320px,calc(100vw-24px))] p-1.5"
    >
      <DropdownMenuLabel className="px-2 py-1.5 text-xs text-slate-600">
        {resultLabel(count, selected)}
      </DropdownMenuLabel>
      {count > MAX_ACTION_TARGETS && (
        <p className="mx-1 my-1.5 rounded bg-amber-50 p-2 text-xs text-amber-900">
          1,000개 이하로 필터를 좁히거나 결과에서 직접 선택하세요.
        </p>
      )}
      <AvailableActions {...props} />
      {onSaveList && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            className="gap-2 p-2 text-xs"
            onSelect={onSaveList}
            disabled={count < 1 || count > 5000}
          >
            <ListPlus size={14} />
            목록으로 저장
          </DropdownMenuItem>
        </>
      )}
    </DropdownMenuContent>
  );
}

function AvailableActions({
  actions: configured,
  count,
  onSelect,
  version,
  onReload,
}: MenuProps) {
  const client = useFoundryLiteClient();
  const access = useScreenQuery(["selection-access", version], async () => {
    const allowed = new Set<string>();
    const seen = new Set<string>();
    let cursor: string | undefined;
    do {
      const page = await client.actions.list({ limit: 200, cursor });
      for (const item of page.items) {
        if (!version || item.ontologyVersionId !== version)
          return { stale: true, allowed };
        if (item.enabled && item.access.canView && item.access.canApply)
          allowed.add(item.apiName);
      }
      cursor = page.nextCursor ?? undefined;
      if (cursor && seen.has(cursor))
        throw new Error("작업 목록을 확인할 수 없습니다.");
      if (cursor) seen.add(cursor);
    } while (cursor);
    return { stale: false, allowed };
  });
  if (access.error || access.data?.stale)
    return (
      <DropdownMenuItem className="gap-2 p-2 text-xs" onSelect={onReload}>
        {access.data?.stale
          ? "작업 설정이 바뀌었습니다. 새로고침"
          : "권한을 확인하지 못했습니다. 새로고침"}
      </DropdownMenuItem>
    );
  if (!access.data)
    return (
      <p role="status" className="p-2 text-xs text-slate-500">
        실행할 수 있는 작업 확인 중…
      </p>
    );
  const actions = configured.filter((a) => access.data?.allowed.has(a.apiName));
  const tooMany = count > MAX_ACTION_TARGETS;
  const usable = actions.filter(
    (action) => action.isEnabled && (count === 1 || !groupActionReason(action)),
  );
  const single = actions.filter(
    (action) => action.isEnabled && count > 1 && groupActionReason(action),
  );

  return (
    <>
      {usable.map((action) => (
        <DropdownMenuItem
          key={action.apiName}
          onSelect={() => onSelect(action)}
          disabled={tooMany || count === 0}
          className="items-start gap-2 p-2"
        >
          <Zap size={14} className="mt-0.5 shrink-0 text-blue-600" />
          <div className="space-y-0.5 text-xs">
            <p className="font-medium">{action.displayName}</p>
            <p className="line-clamp-2 break-words text-slate-500">
              {describeAction(action)}
            </p>
          </div>
        </DropdownMenuItem>
      ))}
      {!usable.length && !single.length && (
        <p className="p-2 text-xs text-slate-600">
          실행할 수 있는 작업이 없습니다.
        </p>
      )}
      {single.length > 0 && (
        <p className="px-2 py-1.5 text-[11px] text-slate-500">
          한 건만 선택하면 개별 작업 {single.length}개도 사용할 수 있습니다.
        </p>
      )}
    </>
  );
}

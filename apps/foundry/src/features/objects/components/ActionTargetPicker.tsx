import type { ObjectFilter } from "@foundry-lite/sdk";
import {
  useFoundryLiteClient,
  type FoundryLiteOntologyActionView as Action,
  type FoundryLiteOntologyObjectView as View,
} from "@foundry-lite/sdk/react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogHeader,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { useScreenQuery } from "@/lib/use-screen-query";
import {
  groupActionReason,
  resolveSelection,
  resultLabel,
} from "../lib/action-selection";
import { ActionFormDialog } from "./ActionFormDialog";
import { GroupActionForm } from "./GroupActionForm";

type Props = {
  view: View;
  action: Action;
  version?: string;
  ids: ReadonlySet<string>;
  where?: ObjectFilter;
  total: number | null;
  onClose: () => void;
  onChanged: () => void;
};

/** Capture the chosen group once, then authorize every target at its current version. */
export function ActionTargetPicker({
  view,
  action,
  version,
  ids,
  where,
  total,
  onClose,
  onChanged,
}: Props) {
  const client = useFoundryLiteClient();
  const [selection] = useState(() => ({
    version,
    ids: new Set(ids),
    where,
    count: ids.size || total || 0,
  }));
  const reason = selection.count > 1 ? groupActionReason(action) : null;
  const query = useScreenQuery(
    ["action-selection", view.apiName, action.apiName, selection.count],
    () => resolveSelection(client, view, selection),
    { enabled: !reason },
  );
  const rows = query.data;
  const close = (refresh: boolean) => {
    onClose();
    if (refresh) onChanged();
  };
  if (rows?.length === 1)
    return (
      <ActionFormDialog
        actionView={action}
        targetObject={rows[0]}
        isOpen
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        onApplied={() => {
          void query.reload();
          onChanged();
        }}
      />
    );
  if (rows?.length && !reason)
    return (
      <GroupActionForm
        action={action}
        version={selection.version}
        rows={rows}
        view={view}
        selected={!!selection.ids.size}
        close={close}
      />
    );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{action.displayName}</DialogTitle>
          <DialogDescription>
            {resultLabel(selection.count, !!selection.ids.size)}
          </DialogDescription>
        </DialogHeader>
        {reason || query.error ? (
          <p role="alert" className="text-sm text-amber-800">
            {reason ??
              "대상이나 열람 권한이 달라졌습니다. 새로고침한 뒤 선택을 확인하세요."}
          </p>
        ) : (
          <p role="status" className="text-sm text-slate-500">
            대상별 현재 버전을 확인하는 중…
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="outline" onClick={onClose}>
            취소
          </Button>
          {query.error && (
            <Button size="sm" onClick={() => close(true)}>
              닫고 새로고침
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

import type { GenericObject } from "@foundry-lite/sdk";
import type { FoundryLiteOntologyObjectView as View } from "@foundry-lite/sdk/react";
import {
  Dialog,
  DialogHeader,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { objectTitle } from "../lib/explorer-model";

export function ActionTargetPicker({
  objects,
  view,
  action,
  onSelect,
  onClose,
}: {
  objects: GenericObject[];
  view: View | null;
  action: string;
  onSelect: (o: GenericObject) => void;
  onClose: () => void;
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{action} 대상 선택</DialogTitle>
          <DialogDescription>
            현재 페이지에서 액션을 적용할 객체를 선택하세요.
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-80 overflow-auto">
          {objects.map((object) => (
            <button
              key={object.objectId}
              type="button"
              className="flex w-full items-center justify-between gap-3 rounded border-b p-2 text-left text-sm hover:bg-accent"
              onClick={() => onSelect(object)}
            >
              <span className="truncate">{objectTitle(object, view)}</span>
              <span className="font-mono text-xs text-muted-foreground">
                {object.objectId}
              </span>
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

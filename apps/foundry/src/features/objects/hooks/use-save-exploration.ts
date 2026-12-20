import {
  idempotencyKey,
  type SavedExplorationCreate,
  type SavedExplorationSave,
  type SavedExplorationReceipt,
} from "@foundry-lite/sdk";
import {
  useFoundryLiteClient,
  useFoundryLiteMutation,
} from "@foundry-lite/sdk/react";
import { useEffect, useRef } from "react";
import { useBrowserSession } from "@/features/auth/BrowserAuthGate";

export type ExplorationCommand =
  | { type: "create"; payload: SavedExplorationCreate }
  | { type: "save"; id: string; payload: SavedExplorationSave }
  | { type: "favorite"; id: string; payload: { active: boolean } };

export function useSaveExploration(
  onSuccess: (response: SavedExplorationReceipt) => void,
) {
  const client = useFoundryLiteClient();
  const { context } = useBrowserSession();
  const attempt = useRef<{ body: string; key: string } | null>(null);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  return useFoundryLiteMutation(
    async (command: ExplorationCommand) => {
      const body = JSON.stringify([context.tenantId, context.userId, command]);
      if (attempt.current?.body !== body)
        attempt.current = {
          body,
          key: idempotencyKey("exploration", command.type),
        };
      const options = { idempotencyKey: attempt.current.key };
      if (command.type === "create")
        return client.explorations.create(command.payload, options);
      if (command.type === "save")
        return client.explorations.save(command.id, command.payload, options);
      return client.explorations.favorite(command.id, command.payload, options);
    },
    {
      lockKey: () => "explorations.write",
      onSuccess: (receipt) => {
        attempt.current = null;
        if (active.current) onSuccess(receipt);
      },
    },
  );
}

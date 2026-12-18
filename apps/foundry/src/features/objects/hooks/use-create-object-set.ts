import { idempotencyKey, type ObjectSetCreateRequest } from "@foundry-lite/sdk";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import { useRef } from "react";
import { useBrowserSession } from "@/features/auth/BrowserAuthGate";

/** Reuse the key after a dropped response. Never put a list name or its membership into a header. */
export function useCreateObjectSet() {
  const client = useFoundryLiteClient();
  const { context } = useBrowserSession();
  const pending = useRef<{ body: string; key: string } | null>(null);
  return async (payload: ObjectSetCreateRequest) => {
    const body = JSON.stringify([context.tenantId, context.userId, payload]);
    if (pending.current?.body !== body) {
      pending.current = { body, key: idempotencyKey("objects", "set") };
    }
    const attempt = pending.current;
    const item = await client.objectSets.create(payload, {
      idempotencyKey: attempt.key,
    });
    if (pending.current === attempt) pending.current = null;
    return { item, key: attempt.key };
  };
}

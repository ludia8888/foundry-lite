import { useMemo } from "react";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import { useScreenQuery } from "@/lib/use-screen-query";

type ActionAccess = { stale: boolean; allowed: Set<string> };

async function permittedActions(
  client: ReturnType<typeof useFoundryLiteClient>,
  version?: string,
): Promise<ActionAccess> {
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
}

/** Only share an in-flight read inside this mounted page or menu. A later reload must obtain fresh permissions. */
export function useActionAccess(
  version?: string,
  enabled = true,
  revision: number | [number, string] = 0,
) {
  const client = useFoundryLiteClient();
  const scope = JSON.stringify([version, revision, enabled]);
  const query = useMemo(() => {
    let pending: Promise<ActionAccess> | null = null;
    return {
      scope,
      load: () => {
        pending ??= permittedActions(client, version).finally(() => {
          pending = null;
        });
        return pending;
      },
    };
  }, [client, scope, version]);
  return useScreenQuery(["selection-access", query.scope], query.load, {
    enabled,
  });
}

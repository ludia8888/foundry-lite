import {
  idempotencyKey,
  normalizeFoundryLiteError,
  retryWithBackoff,
} from "@foundry-lite/sdk";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { toast } from "sonner";

import { useScreenQuery } from "@/lib/use-screen-query";

const favoritesChanged = "foundry-favorites-changed";
export function notifyFavorites() {
  window.dispatchEvent(new Event(favoritesChanged));
}

export function useShellResources(isEnabled: boolean) {
  const client = useFoundryLiteClient();
  const pending = useRef(new Set<string>());
  const { data, isLoading, error, reload } = useScreenQuery(
    ["sidebar-resources"],
    () => retryWithBackoff(() => client.resources.items.search()),
    { enabled: isEnabled },
  );
  useEffect(() => {
    if (!isEnabled) return;
    const refresh = () => void reload();
    window.addEventListener(favoritesChanged, refresh);
    return () => window.removeEventListener(favoritesChanged, refresh);
  }, [isEnabled, reload]);
  const resources = useMemo(() => data?.items ?? [], [data]);
  const favorites = useMemo(
    () => resources.filter((r) => r.isFavorite),
    [resources],
  );
  const toggleFavorite = useCallback(
    async (rid: string) => {
      const target = resources.find((item) => item.rid === rid);
      if (!target || pending.current.has(rid)) return;
      pending.current.add(rid);
      try {
        const options = {
          idempotencyKey: idempotencyKey(
            target.isFavorite
              ? "resource_favorite_delete"
              : "resource_favorite_set",
            rid,
          ),
        };
        if (target.isFavorite)
          await client.resources.favorites.delete(rid, options);
        else await client.resources.favorites.set(rid, options);
        notifyFavorites();
      } catch (caught) {
        const problem = normalizeFoundryLiteError(caught);
        toast.error("즐겨찾기를 변경하지 못했습니다.", {
          description: problem.requestId ?? problem.message,
        });
      } finally {
        pending.current.delete(rid);
      }
    },
    [client, resources],
  );
  return { resources, favorites, isLoading, error, reload, toggleFavorite };
}

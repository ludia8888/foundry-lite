import {
  type ResourceBrowserSnapshot,
  idempotencyKey,
  normalizeFoundryLiteError,
  retryWithBackoff,
} from "@foundry-lite/sdk";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { useBrowserSession } from "@/features/auth/BrowserAuthGate";
import { useScreenQuery } from "@/lib/use-screen-query";

const favoritesChanged = "foundry-favorites-changed";
export function notifyFavorites() {
  window.dispatchEvent(new Event(favoritesChanged));
}

export function useShellResources(isEnabled: boolean, withLocations = false) {
  const client = useFoundryLiteClient();
  const pending = useRef(new Set<string>());
  const [saving, save] = useState(false);
  const { context } = useBrowserSession();
  const { data, isLoading, error, reload } = useScreenQuery(
    ["sidebar-resources", context, withLocations],
    () =>
      retryWithBackoff(async (): Promise<ResourceBrowserSnapshot> => {
        if (withLocations) return client.resources.items.browse();
        const { items } = await client.resources.items.search();
        return { items, projects: [], folders: [] };
      }),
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
      save(true);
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
        save(false);
      }
    },
    [client, resources],
  );
  async function favoriteMany(ids: string[]) {
    if (pending.current.size) return;
    const targets = resources
      .filter(
        (r) => !r.isFavorite && r.status === "active" && ids.includes(r.rid),
      )
      .slice(0, 10);
    if (!targets.length) return;
    save(true);
    for (const target of targets) pending.current.add(target.rid);
    let failed = 0;
    try {
      for (const target of targets) {
        const options = {
          idempotencyKey: idempotencyKey("resource_favorite_set", target.rid),
        };
        try {
          await retryWithBackoff(() =>
            client.resources.favorites.set(target.rid, options),
          );
        } catch {
          failed++;
        }
      }
      if (failed)
        toast.error(
          "파일 " +
            failed +
            "개의 저장을 확인하지 못했습니다. 새로 불러온 목록을 확인하세요.",
        );
      notifyFavorites();
    } finally {
      for (const item of targets) pending.current.delete(item.rid);
      save(false);
    }
  }
  return {
    resources,
    projects: data?.projects ?? [],
    folders: data?.folders ?? [],
    favorites,
    isLoading,
    error,
    reload,
    toggleFavorite,
    saving,
    favoriteMany,
  };
}

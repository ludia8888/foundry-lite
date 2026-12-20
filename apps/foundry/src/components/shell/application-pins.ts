import {
  createContext,
  useContext,
  useEffect,
  useCallback,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import {
  idempotencyKey,
  normalizeFoundryLiteError,
  retryWithBackoff,
  type WorkspaceBookmark,
  type ShortcutChange,
} from "@foundry-lite/sdk";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import { useBrowserSession } from "@/features/auth/BrowserAuthGate";
import { useScreenQuery } from "@/lib/use-screen-query";
import { SCREENS, type ScreenGroup } from "@/lib/screens";

export const appGroups: Record<ScreenGroup, string> = {
  data: "데이터 연결과 처리",
  ontology: "온톨로지와 탐색",
  apps: "업무 앱과 분석",
  operations: "플랫폼 관리",
};
export const appOrder = Object.keys(appGroups) as ScreenGroup[];
export const appTints: Record<string, string> = {
  "data-connection": "bg-orange-50 text-orange-700",
  pipelines: "bg-emerald-50 text-emerald-700",
  lineage: "bg-teal-50 text-teal-700",
  objects: "bg-blue-50 text-blue-700",
  ontology: "bg-violet-50 text-violet-700",
  actions: "bg-pink-50 text-pink-700",
  datasets: "bg-sky-50 text-sky-700",
  workshop: "bg-indigo-50 text-indigo-700",
  aip: "bg-purple-50 text-purple-700",
  approvals: "bg-green-50 text-green-700",
  analytics: "bg-fuchsia-50 text-fuchsia-700",
  marketplace: "bg-amber-50 text-amber-700",
  security: "bg-cyan-50 text-cyan-700",
};
export const portalEvent = "foundry-applications-open";
export const manageEvent = "foundry-manage-favorites";
export function manageFavorites() {
  window.dispatchEvent(new Event(manageEvent));
}
export function openApplications() {
  window.dispatchEvent(new Event(portalEvent));
}
function readPinned(key: string) {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (Array.isArray(raw))
      return SCREENS.filter((s) => s.isImplemented && raw.includes(s.id));
  } catch {
    /* A blocked storage area must not prevent navigation. */
  }
  return [];
}

export function objectRoute(ref: WorkspaceBookmark) {
  return (
    "/objects?" +
    new URLSearchParams({
      objectType: ref.objectType,
      objectId: ref.objectId,
    }).toString()
  );
}
function sameObject(a: WorkspaceBookmark, b: WorkspaceBookmark) {
  return a.objectId === b.objectId && a.objectType === b.objectType;
}

export function useNavigationModel() {
  const client = useFoundryLiteClient();
  const session = useBrowserSession();
  const { tenantId, userId } = session.context;
  const identity = JSON.stringify(session.context);
  const enabled = session.status === "ready" && !!tenantId && !!userId;
  const { data, error, reload, isRefreshing } = useScreenQuery(
    ["workspace-shortcuts", identity],
    () => client.shortcuts.get(),
    { enabled },
  );
  const busy = useRef(false);
  const [writing, setWriting] = useState(false);
  const channel = useRef<BroadcastChannel | null>(null);
  const refresh = useCallback(() => {
    if (enabled) return reload();
  }, [enabled, reload]);
  const latestRefresh = useRef(refresh);
  latestRefresh.current = refresh;
  useEffect(() => {
    if (!enabled) return;
    window.addEventListener("focus", refresh);
    // Notify other tabs without transmitting identifiers, labels or access tokens.
    if (typeof BroadcastChannel !== "undefined") {
      try {
        channel.current = new BroadcastChannel(
          "foundry-workspace-navigation-v1",
        );
        channel.current.onmessage = refresh;
      } catch {
        channel.current = null;
      }
    }
    return () => {
      window.removeEventListener("focus", refresh);
      channel.current?.close();
      channel.current = null;
    };
  }, [enabled, refresh]);

  // A null list means the user has never saved an app preference. Never upload
  // browser-only pins on a read or infer that an explicitly cleared list is new.
  const legacyKey =
    "foundry.pinned-apps.v1:" +
    [tenantId, userId].map((v) => encodeURIComponent(v ?? "")).join(":");
  const ids =
    data?.appIds ??
    (data && enabled ? readPinned(legacyKey).map((a) => a.id) : []);
  const pins = ids.flatMap((id) =>
    SCREENS.filter((s) => s.id === id && s.isImplemented),
  );
  const objects = data && !error && !isRefreshing ? data.objects : [];
  const isPinned = (id: string) => ids.includes(id);
  const isFavorite = (ref: WorkspaceBookmark) =>
    objects.some((r) => sameObject(r, ref));
  const disabled = writing || !data || !!error || isRefreshing;
  async function save(change: ShortcutChange) {
    if (disabled || busy.current) return;
    busy.current = true;
    setWriting(true);
    const options = {
      idempotencyKey: idempotencyKey("workspace-shortcuts", change.operation),
    };
    try {
      await retryWithBackoff(() => client.shortcuts.save(change, options));
      channel.current?.postMessage("refresh");
    } catch (e) {
      const failure = normalizeFoundryLiteError(e);
      toast.error(
        failure.status === 409
          ? "다른 창에서 목록을 수정했습니다. 최신 목록을 확인하고 다시 선택하세요."
          : failure.status === 404
            ? "현재 열 수 없는 항목입니다."
            : "즐겨찾기 변경을 확인할 수 없어 다시 불러옵니다.",
        {
          description: failure.requestId ?? undefined,
        },
      );
    } finally {
      await latestRefresh.current();
      busy.current = false;
      setWriting(false);
    }
  }
  function setApps(appIds: string[]) {
    if (data)
      return save({ operation: "apps", appIds, expectedVersion: data.version });
  }
  function toggle(id: string) {
    return setApps(isPinned(id) ? ids.filter((i) => i !== id) : [...ids, id]);
  }
  function toggleObject({ objectType, objectId }: WorkspaceBookmark) {
    if (data)
      return save({
        operation: isFavorite({ objectType, objectId })
          ? "unfavorite"
          : "favorite",
        objectType,
        objectId,
        expectedVersion: data.version,
      });
  }
  return {
    pins,
    objects,
    isPinned,
    isFavorite,
    disabled,
    toggle,
    setApps,
    toggleObject,
    error,
    refresh,
    writing,
    legacy: data?.appIds === null && ids.length > 0,
  };
}
export const NavigationContext = createContext<ReturnType<
  typeof useNavigationModel
> | null>(null);

export function usePinnedApps() {
  const navigation = useContext(NavigationContext);
  if (!navigation) throw new Error("Missing application navigation context");
  return navigation;
}

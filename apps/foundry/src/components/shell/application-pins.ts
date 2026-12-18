import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useBrowserSession } from "@/features/auth/BrowserAuthGate";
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
const pinsEvent = "foundry-applications-changed";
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
export function usePinnedApps() {
  const { context } = useBrowserSession();
  const key =
    "foundry.pinned-apps.v1:" +
    [context.tenantId, context.userId]
      .map((v) => encodeURIComponent(v ?? ""))
      .join(":");
  const [stored, setStored] = useState(() => ({ key, apps: readPinned(key) }));
  useEffect(() => {
    const refresh = () => setStored({ key, apps: readPinned(key) });
    refresh();
    window.addEventListener("storage", refresh);
    window.addEventListener(pinsEvent, refresh);
    return () => {
      window.removeEventListener("storage", refresh);
      window.removeEventListener(pinsEvent, refresh);
    };
  }, [key]);
  function toggle(id: string) {
    const ids = new Set(readPinned(key).map((app) => app.id));
    if (ids.has(id)) ids.delete(id);
    else ids.add(id);
    try {
      localStorage.setItem(key, JSON.stringify([...ids]));
      window.dispatchEvent(new Event(pinsEvent));
    } catch {
      toast.error("브라우저에서 저장을 허용해야 앱을 고정할 수 있습니다.");
    }
  }
  const pins = stored.key === key ? stored.apps : [];
  return {
    pins,
    toggle,
    isPinned: (id: string) => pins.some((x) => x.id === id),
  };
}

import { useEffect, useState } from "react";
import { browserSession } from "@/features/auth/browser-session";
import { getScreenByRoute } from "@/lib/screens";

const MAX_ENTRIES = 20;
const eventName = "foundry-lite-recent-change";

export interface RecentVisit {
  screenId: string;
  title: string;
  route: string;
  visitedAt: string;
}

function historyKey() {
  const session = browserSession.getSnapshot();
  const { tenantId, userId } = session.context;
  if (session.status !== "ready" || !tenantId || !userId) return null;
  return [
    "foundry.recent-visits.v2",
    encodeURIComponent(tenantId),
    encodeURIComponent(userId),
  ].join(":");
}

/** Only keep known resource coordinates. Search phrases, shared fragments and object IDs stay out of storage. */
function recentTarget(pathname: string, search: string) {
  const screen = getScreenByRoute(pathname);
  if (!screen) return null;
  const query = new URLSearchParams(search);
  const key =
    screen.route === "/datasets"
      ? "ref"
      : screen.route === "/objects"
        ? "objectType"
        : null;
  const id = key && query.get(key);
  const valid = id && id.length <= 200 && !/[\\/#?\x00-\x1f]/.test(id);
  return {
    screenId: screen.id,
    title: valid ? id : screen.title,
    route: valid
      ? screen.route + "?" + key + "=" + encodeURIComponent(id)
      : screen.route,
  };
}

function isRecentVisit(value: unknown): value is RecentVisit {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<RecentVisit>;
  if (typeof item.route !== "string" || typeof item.visitedAt !== "string")
    return false;
  const [path, query] = item.route.split("?");
  const target = recentTarget(path, query ?? "");
  return (
    !!target &&
    target.route === item.route &&
    target.title === item.title &&
    target.screenId === item.screenId
  );
}

export function getRecentVisits(): RecentVisit[] {
  try {
    const key = historyKey();
    if (!key) return [];
    const parsed: unknown = JSON.parse(
      window.localStorage.getItem(key) ?? "[]",
    );
    return Array.isArray(parsed)
      ? parsed.filter(isRecentVisit).slice(0, MAX_ENTRIES)
      : [];
  } catch {
    return [];
  }
}

function storeVisits(visits: RecentVisit[]) {
  try {
    const key = historyKey();
    if (!key) return false;
    if (visits.length)
      window.localStorage.setItem(
        key,
        JSON.stringify(visits.slice(0, MAX_ENTRIES)),
      );
    else window.localStorage.removeItem(key);
    window.dispatchEvent(new Event(eventName));
    return true;
  } catch {
    /* Browsers may disable persistent history. */
    return false;
  }
}

export function createRecentVisit(pathname: string, search: string) {
  const visit = recentTarget(pathname, search);
  if (!visit) return;
  const previous = getRecentVisits();
  if (
    previous[0]?.route === visit.route &&
    Date.now() - Date.parse(previous[0].visitedAt) < 1500
  )
    return;
  storeVisits([
    { ...visit, visitedAt: new Date().toISOString() },
    ...previous.filter((v) => v.route !== visit.route),
  ]);
}
export function clearRecentVisits() {
  return storeVisits([]);
}

export function useRecentVisits() {
  const [view, setView] = useState(() => ({
    key: historyKey(),
    items: getRecentVisits(),
  }));
  useEffect(() => {
    const update = () =>
      setView({ key: historyKey(), items: getRecentVisits() });
    const unsubscribe = browserSession.subscribe(update);
    update();
    window.addEventListener(eventName, update);
    window.addEventListener("storage", update);
    return () => {
      unsubscribe();
      window.removeEventListener(eventName, update);
      window.removeEventListener("storage", update);
    };
  }, []);
  return view.key === historyKey() ? view.items : [];
}

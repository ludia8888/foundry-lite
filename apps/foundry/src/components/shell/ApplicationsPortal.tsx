import { ArrowUpRight, Grid3x3, Search, Star } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { SCREENS, type ScreenGroup } from "@/lib/screens";
import { cn } from "@/lib/utils";
import {
  appGroups,
  appOrder,
  appTints,
  usePinnedApps,
  manageFavorites,
} from "./application-pins";

export function ApplicationsPortal({ onClose }: { onClose: () => void }) {
  const [term, setTerm] = useState("");
  const [section, select] = useState<"all" | "pinned" | ScreenGroup>("all");
  const { toggle, isPinned, disabled, error, refresh, legacy } =
    usePinnedApps();
  const [info, showInfo] = useState(true);
  const matches = SCREENS.filter(
    (s) =>
      s.isImplemented &&
      [s.title, s.description, appGroups[s.group]]
        .join(" ")
        .toLowerCase()
        .includes(term.trim().toLowerCase()),
  );
  const groups = [
    { key: "all" as const, label: "전체 앱", count: matches.length },
    ...appOrder.map((key) => ({
      key,
      label: appGroups[key],
      count: matches.filter((s) => s.group === key).length,
    })),
    {
      key: "pinned" as const,
      label: "고정한 앱",
      count: matches.filter((s) => isPinned(s.id)).length,
    },
  ];
  const shown = matches.filter(
    (s) =>
      section === "all" ||
      (section === "pinned" ? isPinned(s.id) : section === s.group),
  );
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) onClose();
      }}
    >
      <DialogContent className="flex h-[min(740px,90dvh)] flex-col gap-0 overflow-hidden rounded-sm bg-card p-0 sm:max-w-[min(1060px,95vw)]">
        <DialogTitle className="flex h-12 shrink-0 items-center gap-2 border-b px-4 text-sm">
          <Grid3x3 size={15} /> Applications Portal
        </DialogTitle>
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <nav
            aria-label="앱 분류"
            className="flex shrink-0 gap-1 overflow-auto border-b bg-muted/50 p-2 md:w-52 md:flex-col md:border-r md:border-b-0"
          >
            {groups.map((g) => (
              <button
                key={g.key}
                onClick={() => select(g.key)}
                aria-pressed={g.key === section}
                className={cn(
                  "flex shrink-0 items-center gap-2 rounded-sm px-2 py-2 text-left text-xs hover:bg-muted",
                  section === g.key &&
                    "bg-blue-50 text-blue-800 ring-1 ring-inset ring-blue-300",
                  g.key === "pinned" && "md:mt-2 md:border-t",
                )}
              >
                {g.key === "pinned" && <Star size={13} />}
                <span className="flex-1">{g.label}</span>
                <span className="rounded bg-black/5 px-1 text-[11px] tabular-nums">
                  {g.count}
                </span>
              </button>
            ))}
            <button
              type="button"
              onClick={manageFavorites}
              className="mt-auto hidden shrink-0 items-center justify-center gap-2 rounded-sm border bg-white px-2 py-2 text-xs font-medium text-blue-800 hover:bg-blue-50 md:flex"
            >
              <Star size={14} />
              즐겨찾기 관리
            </button>
          </nav>
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="flex flex-wrap items-center gap-2 border-b p-3">
              <label className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-sm border bg-background px-2 focus-within:ring-1 focus-within:ring-primary md:max-w-[410px]">
                <Search size={14} className="text-muted-foreground" />
                <input
                  autoFocus
                  type="search"
                  value={term}
                  onChange={(e) => setTerm(e.target.value)}
                  aria-label="앱 찾기"
                  placeholder="앱 이름이나 작업으로 검색"
                  className="min-w-0 flex-1 bg-transparent text-xs outline-none"
                />
              </label>
              <DialogDescription className="sr-only">
                앱 이름이나 업무로 검색하고 별표로 고정할 수 있습니다.
              </DialogDescription>
              <button
                type="button"
                className="ml-auto flex shrink-0 items-center gap-1 rounded-sm border bg-card px-2 py-1.5 text-xs hover:bg-blue-50 md:hidden"
                onClick={manageFavorites}
              >
                <Star size={13} />
                관리
              </button>
              <div className="ml-auto hidden items-center gap-1 lg:flex">
                {appOrder.map((g) => (
                  <button
                    key={g}
                    onClick={() => select(g === section ? "all" : g)}
                    aria-pressed={g === section}
                    className="rounded-sm px-2 py-1.5 text-[11px] hover:bg-slate-100 aria-pressed:bg-[#e2efff] aria-pressed:text-blue-800"
                  >
                    {appGroups[g]}
                  </button>
                ))}
              </div>
            </div>
            {error ? (
              <div
                role="alert"
                className="flex items-center justify-between bg-amber-50 p-3 text-xs text-amber-900"
              >
                고정한 앱을 불러올 수 없습니다.
                <button className="underline" type="button" onClick={refresh}>
                  다시 시도
                </button>
              </div>
            ) : info ? (
              <div className="flex items-center gap-2 border-b border-teal-100 bg-[#dcf6f5] px-3 py-2.5 text-xs leading-5 text-[#183a43]">
                <Star
                  size={14}
                  className="shrink-0 fill-teal-200 text-teal-700"
                />
                <span className="flex-1">
                  {legacy
                    ? "기존 브라우저에 고정한 앱입니다. 목록을 바꾸면 내 계정에 저장됩니다."
                    : "자주 쓰는 앱의 별표를 누르면 왼쪽 메뉴에 고정됩니다. 즐겨찾기 관리에서 순서를 바꿀 수 있습니다."}
                </span>
                <button
                  aria-label="앱 안내 숨기기"
                  className="rounded p-1 hover:bg-teal-100"
                  onClick={() => showInfo(false)}
                >
                  ×
                </button>
              </div>
            ) : null}
            <div className="min-h-0 flex-1 overflow-auto" key={section + term}>
              {shown.length ? (
                <h2 className="px-4 py-3 text-base font-semibold tracking-tight">
                  {section === "pinned"
                    ? "고정한 앱"
                    : section === "all"
                      ? "플랫폼 앱"
                      : appGroups[section]}
                </h2>
              ) : null}
              {shown.length === 0 && (
                <p role="status" className="p-6 text-sm text-muted-foreground">
                  {section === "pinned" && !term
                    ? "아직 고정한 앱이 없습니다."
                    : "일치하는 앱이 없습니다."}
                </p>
              )}
              {appOrder.map((key) => {
                const items = shown.filter((s) => s.group === key);
                if (!items.length) return null;
                return (
                  <section key={key}>
                    <h3 className="flex items-center gap-2 bg-muted/65 px-4 py-1.5 text-[11px] font-semibold text-muted-foreground">
                      {appGroups[key]} <span>{items.length}</span>
                    </h3>
                    <div className="grid grid-cols-1 gap-x-2 p-2 lg:grid-cols-2">
                      {items.map((s) => (
                        <div
                          key={s.id}
                          className="group flex items-center rounded-sm hover:bg-muted focus-within:bg-muted"
                        >
                          <Link
                            to={s.route}
                            onClick={onClose}
                            className="flex min-w-0 flex-1 items-center gap-3 p-2.5"
                          >
                            <span
                              className={cn(
                                "grid size-11 md:size-14 shrink-0 place-items-center rounded",
                                appTints[s.id] ?? "bg-slate-100 text-slate-600",
                              )}
                            >
                              <s.icon size={21} />
                            </span>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1 text-[13px] font-semibold">
                                {s.title}
                                <ArrowUpRight
                                  size={12}
                                  className="opacity-0 group-hover:opacity-80"
                                />
                              </div>
                              <div className="mt-0.5 text-xs leading-4 text-muted-foreground">
                                {s.description}
                              </div>
                            </div>
                          </Link>
                          <button
                            disabled={disabled}
                            onClick={() => void toggle(s.id)}
                            aria-label={
                              s.title +
                              (isPinned(s.id) ? " 고정 해제" : " 고정")
                            }
                            aria-pressed={isPinned(s.id)}
                            className="mr-2 grid size-8 shrink-0 place-items-center rounded-sm text-slate-400 hover:bg-white hover:text-amber-600 disabled:opacity-50 md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100 md:aria-pressed:opacity-100"
                          >
                            <Star
                              size={15}
                              className={
                                isPinned(s.id)
                                  ? "fill-amber-400 text-amber-600"
                                  : ""
                              }
                            />
                          </button>
                        </div>
                      ))}
                    </div>
                  </section>
                );
              })}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

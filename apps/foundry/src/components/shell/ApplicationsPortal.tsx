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
} from "./application-pins";

export function ApplicationsPortal({ onClose }: { onClose: () => void }) {
  const [term, setTerm] = useState("");
  const [section, select] = useState<"all" | "pinned" | ScreenGroup>("all");
  const { toggle, isPinned } = usePinnedApps();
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
            className="flex shrink-0 gap-1 overflow-auto border-b bg-muted/50 p-2 md:w-48 md:flex-col md:border-r md:border-b-0"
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
          </nav>
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="flex flex-wrap items-center gap-2 border-b p-3">
              <label className="flex h-8 min-w-0 grow items-center gap-2 rounded-sm border bg-background px-2 focus-within:ring-1 focus-within:ring-primary md:max-w-[410px]">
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
              <DialogDescription className="text-xs md:ml-auto">
                별표로 이 브라우저의 왼쪽 메뉴에 앱을 고정하세요.
              </DialogDescription>
            </div>
            <div className="min-h-0 flex-1 overflow-auto" key={section + term}>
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
                                "grid size-11 shrink-0 place-items-center rounded",
                                appTints[s.id] ?? "bg-slate-100 text-slate-600",
                              )}
                            >
                              <s.icon size={19} />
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
                            onClick={() => toggle(s.id)}
                            aria-label={
                              s.title +
                              (isPinned(s.id) ? " 고정 해제" : " 고정")
                            }
                            aria-pressed={isPinned(s.id)}
                            className="mr-2 grid size-7 place-items-center rounded-sm text-slate-400 hover:bg-white hover:text-amber-600"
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

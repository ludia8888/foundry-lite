import { History, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { clearRecentVisits, useRecentVisits } from "./recent-visits";
import { SCREENS } from "@/lib/screens";
import { appTints } from "./application-pins";

export function RecentMenu() {
  const visits = useRecentVisits();
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="최근 방문 열기"
          title="최근 방문"
          className="grid size-9 shrink-0 place-items-center rounded text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-foreground aria-expanded:bg-sidebar-accent aria-expanded:text-sidebar-foreground"
        >
          <History className="size-[17px]" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="right"
        align="start"
        sideOffset={8}
        collisionPadding={8}
        aria-label="최근 방문 목록"
        className="flex max-h-[min(620px,80dvh)] w-[min(330px,calc(100vw-68px))] flex-col gap-0 overflow-hidden rounded-sm bg-white p-0"
      >
        <header className="flex items-center gap-2 border-b bg-slate-50 px-3 py-2.5 text-xs">
          <h2 className="flex-1 font-semibold">최근 방문</h2>
          {visits.length ? (
            <button
              type="button"
              onClick={() => setFailed(!clearRecentVisits())}
              className="flex items-center gap-1 text-slate-600 hover:text-blue-700"
            >
              <Trash2 size={12} />
              기록 지우기
            </button>
          ) : null}
        </header>
        {failed ? (
          <p role="alert" className="px-3 pt-2 text-xs text-red-700">
            방문 기록을 지우지 못했습니다.
          </p>
        ) : null}
        {!visits.length ? (
          <p className="p-4 text-xs text-slate-500">
            아직 방문한 항목이 없습니다.
          </p>
        ) : null}
        <div className="min-h-0 overflow-y-auto p-1">
          {visits.map((item) => {
            const screen = SCREENS.find((s) => s.id === item.screenId);
            const Icon = screen?.icon ?? History;
            return (
              <Link
                key={item.route}
                to={item.route}
                onClick={() => setOpen(false)}
                title={item.title}
                className="flex items-center gap-2 rounded-sm px-2 py-2 text-[13px] hover:bg-blue-50 focus:bg-blue-50"
              >
                <span
                  className={
                    "grid size-6 shrink-0 place-items-center rounded-sm " +
                    (appTints[item.screenId] ?? "bg-slate-100 text-slate-700")
                  }
                >
                  <Icon size={15} />
                </span>
                <span className="min-w-0 flex-1 truncate">{item.title}</span>
                {screen && screen.title !== item.title ? (
                  <span className="max-w-[40%] truncate text-[11px] text-slate-500">
                    {screen.title}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}

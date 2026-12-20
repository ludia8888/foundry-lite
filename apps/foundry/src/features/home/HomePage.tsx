import {
  ArrowRight,
  ChevronRight,
  Clock3,
  FolderClosed,
  Grid3x3,
  Search,
  Star,
} from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import {
  appGroups,
  appOrder,
  appTints,
  openApplications,
  manageFavorites,
  usePinnedApps,
} from "@/components/shell/application-pins";
import { resourceRoute } from "@/components/shell/quicksearch-model";
import {
  clearRecentVisits,
  useRecentVisits,
} from "@/components/shell/recent-visits";
import { useShellResources } from "@/components/shell/use-shell-resources";
import { SCREENS, type ScreenDef } from "@/lib/screens";
import { cn } from "@/lib/utils";

function WorkspaceTile() {
  return (
    <svg
      viewBox="0 0 168 144"
      aria-hidden
      className="w-full rounded-md border border-indigo-900/10 bg-[#122a49]"
    >
      <defs>
        <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#183a6e" />
          <stop offset="1" stopColor="#161e3b" />
        </linearGradient>
        <linearGradient id="sheet" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#90e0ff" />
          <stop offset="1" stopColor="#2878da" />
        </linearGradient>
        <pattern id="dot" width="12" height="12" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r=".75" fill="#aeccff" opacity=".45" />
        </pattern>
      </defs>
      <rect width="168" height="144" fill="url(#bg)" />
      <rect width="168" height="144" fill="url(#dot)" />
      <g fill="none" stroke="#85abde" opacity=".75">
        <path
          d="M0 38L33 58L67 39L129 74L168 52M0 91L72 133L168 78M35 60V103M122 40V98"
          strokeDasharray="3 3"
        />
      </g>
      <g strokeWidth="1.4" strokeLinejoin="round">
        <path d="M30 88L84 57L138 88L84 119Z" fill="#2751a1" stroke="#5485da" />
        <path d="M30 70L84 39L138 70L84 101Z" fill="#4371ca" stroke="#abcfff" />
        <path
          d="M30 52L84 21L138 52L84 83Z"
          fill="url(#sheet)"
          stroke="#ebf6ff"
        />
        <path d="M57 52L84 37L111 52L84 68Z" fill="none" stroke="white" />
        <path d="M84 37V21M111 52H138M57 52H30M84 68V83" stroke="white" />
      </g>
      {[
        [84, 37],
        [111, 52],
        [84, 68],
        [57, 52],
      ].map(([cx, cy]) => (
        <circle
          key={cx + "-" + cy}
          cx={cx}
          cy={cy}
          r="4.5"
          fill="#f5b748"
          stroke="white"
          strokeWidth="1.6"
        />
      ))}
    </svg>
  );
}

function AppLink({ app }: { app: ScreenDef }) {
  return (
    <Link
      to={app.route}
      className="group flex min-h-[66px] min-w-0 items-center gap-2.5 rounded-[3px] border bg-card px-3 py-2 shadow-[0_1px_1px_#1820260d] transition-colors hover:border-blue-400 hover:bg-blue-50/50 focus-visible:ring-2 focus-visible:ring-primary"
    >
      <span
        className={cn(
          "flex size-8 shrink-0 items-center justify-center rounded-sm border border-black/5",
          appTints[app.id] ?? "bg-slate-100 text-slate-600",
        )}
      >
        <app.icon size={16} />
      </span>
      <span className="min-w-0">
        <span className="flex items-center gap-1.5 text-[13px] font-semibold text-primary group-hover:underline">
          {app.title}
          {app.status !== "current" && (
            <span className="shrink-0 rounded-sm bg-muted px-1 text-[10px] font-normal text-muted-foreground">
              {app.status === "partial" ? "일부 기능" : "참고용"}
            </span>
          )}
        </span>
        <span className="mt-0.5 block text-[11px] leading-4 text-muted-foreground">
          {app.description}
        </span>
      </span>
    </Link>
  );
}
function Shortcuts() {
  const recent = useRecentVisits();
  const { favorites, toggleFavorite, error } = useShellResources(true);
  const { pins } = usePinnedApps();
  const [confirm, setConfirm] = useState(false);
  const shortcut =
    "flex min-w-0 items-center gap-1 truncate rounded-sm px-1.5 py-1 text-left text-xs text-slate-600 hover:bg-slate-200/60 hover:text-primary";
  return (
    <>
      <section aria-label="바로 가기" className="space-y-0.5">
        <h2 className="section-label mb-1.5 px-1">바로 가기</h2>
        {appOrder.map((k) => (
          <a href={"#apps-" + k} key={k} className={shortcut}>
            <ChevronRight size={12} />
            {appGroups[k]}
          </a>
        ))}
        <button
          onClick={openApplications}
          className={cn(shortcut, "mt-1.5 w-full text-primary")}
        >
          <Grid3x3 size={13} />
          모든 앱 보기
        </button>
        <button
          type="button"
          onClick={manageFavorites}
          className={cn(shortcut, "w-full text-primary")}
        >
          <Star size={13} />
          즐겨찾기 편집
        </button>
      </section>
      {pins.length > 0 && (
        <section>
          <h2 className="section-label mb-1 px-1">고정한 앱</h2>
          {pins.map((s) => (
            <Link key={s.id} to={s.route} className={shortcut}>
              <s.icon size={13} className="shrink-0" />
              <span className="truncate">{s.title}</span>
            </Link>
          ))}
        </section>
      )}
      {!!favorites.length && (
        <section>
          <h2 className="section-label mb-1 px-1">즐겨찾는 파일</h2>
          {favorites.slice(0, 6).map((item) => (
            <div className="flex items-center" key={item.rid}>
              <Link
                className={cn(shortcut, "flex-1")}
                to={resourceRoute(item)}
                title={item.displayName}
              >
                <FolderClosed className="shrink-0" size={13} />
                <span className="truncate">{item.displayName}</span>
              </Link>
              <button
                aria-label={item.displayName + " 즐겨찾기 해제"}
                className="p-1"
                onClick={() => void toggleFavorite(item.rid)}
              >
                <Star size={13} className="fill-amber-400 text-amber-600" />
              </button>
            </div>
          ))}
        </section>
      )}
      {error && (
        <p className="text-xs text-destructive">
          즐겨찾기를 불러오지 못했습니다.
        </p>
      )}
      {!!recent.length && (
        <section aria-label="최근 방문">
          <div className="mb-1 flex items-center justify-between px-1">
            <h2 className="section-label">최근 방문</h2>
            <button
              onClick={() => setConfirm(!confirm)}
              className="text-[11px] text-muted-foreground hover:underline"
            >
              {confirm ? "취소" : "지우기"}
            </button>
          </div>
          {confirm && (
            <button
              onClick={() => {
                clearRecentVisits();
                setConfirm(false);
              }}
              className="my-1 rounded-sm border bg-card p-1.5 text-xs text-destructive"
            >
              내 브라우저 기록 지우기
            </button>
          )}
          {recent.slice(0, 6).map((v) => (
            <Link
              key={v.route}
              to={v.route}
              className={shortcut}
              title={v.title}
            >
              <Clock3 className="shrink-0" size={12} />
              <span className="truncate">{v.title}</span>
            </Link>
          ))}
        </section>
      )}
    </>
  );
}
export default function HomePage() {
  return (
    <div className="min-h-full bg-[#f5f7fa]">
      <div className="mx-auto flex max-w-[1210px] gap-6 px-4 py-5 lg:px-8 lg:py-9">
        <div className="hidden w-[172px] shrink-0 space-y-6 lg:block">
          <WorkspaceTile />
          <Shortcuts />
        </div>
        <div className="min-w-0 flex-1 space-y-5">
          <header className="flex flex-wrap items-center justify-between gap-3 rounded-[5px] bg-linear-to-r from-[#537fce] via-[#225edb] to-[#0649d5] px-5 py-[18px] text-white shadow-sm">
            <div>
              <h1 className="flex items-center gap-2 text-base font-semibold tracking-tight">
                <span aria-hidden="true" className="text-[22px]">
                  👋
                </span>
                Foundry에 오신 것을 환영합니다
              </h1>
              <Link
                to="/data/connections"
                className="mt-1 inline-flex items-center gap-1 text-xs text-blue-50 hover:underline"
              >
                데이터 연결 시작하기 <ArrowRight size={13} />
              </Link>
            </div>
            <div className="flex gap-2">
              <button
                className="flex items-center gap-2 rounded-sm border border-white/25 bg-white/10 px-2.5 py-1.5 text-xs hover:bg-white/20"
                onClick={() =>
                  window.dispatchEvent(new Event("foundry-open-quicksearch"))
                }
              >
                <Search size={13} />
                검색<kbd className="font-sans text-blue-100">⌘J</kbd>
              </button>
              <button
                className="flex items-center gap-2 rounded-sm bg-white px-2.5 py-1.5 text-xs font-medium text-blue-800 hover:bg-blue-50"
                onClick={openApplications}
              >
                <Grid3x3 size={13} />앱 둘러보기
              </button>
            </div>
          </header>
          {appOrder.map((group) => (
            <section id={"apps-" + group} key={group} className="scroll-mt-3">
              <h2 className="mb-2 text-sm font-semibold">{appGroups[group]}</h2>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {SCREENS.filter(
                  (s) => s.group === group && s.isImplemented,
                ).map((app) => (
                  <AppLink key={app.id} app={app} />
                ))}
              </div>
            </section>
          ))}
          <div className="grid gap-4 sm:grid-cols-2 lg:hidden">
            <Shortcuts />
          </div>
        </div>
      </div>
    </div>
  );
}

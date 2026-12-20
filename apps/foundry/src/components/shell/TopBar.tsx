import { House, Search } from "lucide-react";
import { Link, useLocation } from "react-router";

import { RequestTelemetry } from "@/components/shared/RequestTelemetry";
import { NotificationsButton } from "@/components/shell/NotificationsButton";
import { getScreenByRoute } from "@/lib/screens";

interface TopBarProps {
  onOpenSearch: () => void;
}

/** 흰색 상단 툴바: 브레드크럼 + 중앙 검색 + 우측 요청 telemetry. */
export function TopBar({ onOpenSearch }: TopBarProps) {
  const { pathname } = useLocation();
  const screen = getScreenByRoute(pathname);

  return (
    <header className="flex h-11 shrink-0 items-center gap-3 border-b bg-card px-3">
      <div className="flex min-w-0 flex-1 items-center gap-1.5 text-[13px]">
        <Link to="/" className="text-muted-foreground hover:text-foreground">
          <House aria-hidden className="size-3.5 sm:hidden" />
          <span className="max-sm:sr-only">Foundry</span>
        </Link>
        {screen ? (
          <>
            <span className="text-muted-foreground/50">/</span>
            <span
              title={screen.title}
              className="flex min-w-0 items-center gap-1.5 font-medium"
            >
              <screen.icon className="size-3.5 shrink-0 text-muted-foreground max-sm:hidden" />
              <span className="truncate">{screen.title}</span>
            </span>
          </>
        ) : null}
      </div>
      <button
        type="button"
        aria-label="Quicksearch 열기"
        onClick={onOpenSearch}
        className="flex h-7 w-8 sm:w-64 items-center gap-2 rounded border bg-muted px-2.5 text-xs text-muted-foreground hover:bg-accent"
      >
        <Search className="size-3.5" />
        <span className="hidden flex-1 text-left sm:inline">
          앱, 객체, 데이터셋 검색…
        </span>
        <kbd className="hidden sm:inline rounded border bg-card px-1 font-mono text-[10px]">
          ⌘J
        </kbd>
      </button>
      <div className="flex flex-1 items-center justify-end gap-2 max-lg:flex-none">
        <NotificationsButton />
        <RequestTelemetry />
      </div>
    </header>
  );
}

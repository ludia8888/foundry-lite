import { FileCode2, PanelLeft, Plus, SquarePen, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router";
import { cn } from "@/lib/utils";
import { useDrafts, type Tab } from "./Drafts";
import { scratch } from "./sql-model";
import { SqlWorkspace } from "./SqlWorkspace";

export default function SqlStudioPage() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const memory = useDrafts();
  const [hidden, setHidden] = useState(() => window.innerWidth < 740);
  const entered = useRef("");
  const current = memory.tabs.find((t) => t.id === memory.active);
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (entered.current === location.key) return;
    entered.current = location.key;
    const ref = params.get("ref") ?? "";
    const version = params.get("version") ?? "";
    if (ref || !current) memory.open(scratch(ref, version), ref);
  }, [location.key, current, memory, params]);
  useEffect(() => {
    bar.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [current?.id]);
  function plainUrl() {
    if (params.size) setParams({}, { replace: true });
  }
  function create(ref = "") {
    memory.open(scratch(ref), ref);
    plainUrl();
  }
  function choose(tab: Tab) {
    memory.setActive(tab.id);
    plainUrl();
  }
  function close(tab: Tab) {
    if (
      tab.draft.sql.trim() &&
      !window.confirm(
        "이 탭의 임시 쿼리를 닫을까요? 저장하지 않은 내용은 사라집니다.",
      )
    )
      return;
    const next = memory.tabs.filter((t) => t.id !== tab.id);
    memory.setTabs(next);
    if (current?.id === tab.id) {
      const last = next.at(-1);
      if (last) choose(last);
      else create();
    }
  }
  const drafts = (
    <section className="flex max-h-[29%] shrink-0 flex-col border-t bg-muted/15 pb-1.5">
      <div className="flex h-8 shrink-0 items-center gap-1 px-2 font-semibold">
        임시 쿼리{" "}
        <button
          className="ide-icon ml-auto"
          title="임시 쿼리 추가"
          onClick={() => create()}
        >
          <Plus size={14} />
        </button>
      </div>
      <div className="min-h-0 overflow-auto px-1">
        {memory.tabs.map((t) => (
          <button
            key={t.id}
            className={cn(
              "flex h-7 w-full items-center gap-1.5 rounded-sm px-2 text-left hover:bg-muted",
              t.id === current?.id && "bg-primary/10 text-primary",
            )}
            onClick={() => choose(t)}
          >
            <SquarePen size={13} />
            <span className="truncate">{t.label}</span>
          </button>
        ))}
      </div>
      <p className="px-3 pt-1 text-[10px] text-muted-foreground">
        새로고침하거나 로그아웃하면 지워집니다.
      </p>
    </section>
  );
  return (
    <div className="code-workspace flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-card">
      <div className="flex h-9 shrink-0 items-center gap-1 border-b bg-muted/40 px-1.5">
        <button
          className="ide-icon"
          title="데이터 탐색기 전환"
          aria-pressed={!hidden}
          onClick={() => setHidden(!hidden)}
        >
          <PanelLeft size={15} />
        </button>
        <h1 className="shrink-0 pr-3 font-semibold">SQL Studio</h1>
        <div
          ref={bar}
          className="flex h-full min-w-0 items-stretch overflow-x-auto [scrollbar-width:none]"
          aria-label="열린 SQL 쿼리"
          role="tablist"
        >
          {memory.tabs.map((t) => (
            <div
              key={t.id}
              className={cn(
                "flex shrink-0 items-center gap-1 border-t-2 border-t-transparent border-r pr-1 text-muted-foreground",
                t.id === current?.id &&
                  "border-t-primary bg-card text-foreground",
              )}
            >
              <button
                role="tab"
                aria-selected={t.id === current?.id}
                onClick={() => choose(t)}
                className="flex h-full items-center gap-1.5 px-2"
              >
                <FileCode2 size={13} className="text-primary" />
                <span className="max-w-52 truncate">{t.label}</span>
              </button>
              <button
                className="ide-icon"
                title={t.label + " 닫기"}
                onClick={() => close(t)}
              >
                <X size={12} />
              </button>
            </div>
          ))}
        </div>
        <button
          className="ide-icon"
          title="새 스크래치패드"
          onClick={() => create()}
        >
          <Plus size={15} />
        </button>
      </div>
      <div className="min-h-0 flex-1">
        {current && (
          <SqlWorkspace
            key={current.id}
            draft={current.draft}
            source={current.source}
            hideBrowser={hidden}
            sidebar={drafts}
            open={create}
            change={(update) => memory.change(current.id, update)}
          />
        )}
      </div>
    </div>
  );
}

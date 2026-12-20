import { FileCode2, PanelLeft, Plus, RefreshCw, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import { cn } from "@/lib/utils";
import { useScreenQuery } from "@/lib/use-screen-query";
import { useDrafts, type Tab } from "./Drafts";
import { scratch, type SqlDraft } from "./sql-model";
import { objectScratch } from "./object-sql-model";
import { WorksheetWorkspace } from "./WorksheetWorkspace";
import { WorksheetLibrary } from "./WorksheetLibrary";
import { changed, fromWorksheet } from "./worksheet-state";

export default function SqlStudioPage() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const memory = useDrafts();
  const client = useFoundryLiteClient();
  const [hidden, setHidden] = useState(() => window.innerWidth < 768);
  useEffect(() => {
    const small = window.matchMedia("(max-width: 767px)");
    function resize() {
      setHidden(small.matches);
    }
    small.addEventListener("change", resize);
    return () => small.removeEventListener("change", resize);
  }, []);
  function hideNarrow() {
    if (window.innerWidth < 768) setHidden(true);
  }
  const entered = useRef("");
  const current = memory.tabs.find((t) => t.id === memory.active);
  const bar = useRef<HTMLDivElement>(null);
  const requested = params.get("worksheetId") ?? "";
  const replace = useRef<{ id: string; previous: Tab } | null>(null);
  const library = useScreenQuery(
    [
      "worksheet-library",
      memory.tabs.filter((t) => t.file).map((t) => [t.id, t.file?.info.head]),
    ],
    () => client.worksheets.list(),
  );
  const sheet = useScreenQuery(
    ["worksheet", requested, location.key],
    async () => {
      const inFlight = memory.tabs.find((t) => t.id === requested);
      return { inFlight, data: await client.worksheets.get(requested) };
    },
    {
      enabled: !!requested,
      onSuccess: ({ data, inFlight }) => {
        if (data.worksheet.id !== requested) return;
        const fresh = fromWorksheet(data);
        const previous =
          replace.current?.id === requested ? replace.current.previous : null;
        replace.current = null;
        memory.setTabs((tabs) => {
          const withoutScratch = tabs.filter(
            (tab) => tab !== previous || !!tab.file,
          );
          const known = withoutScratch.find((tab) => tab.id === requested);
          if (!known) return [...withoutScratch, fresh];
          if (
            known.file?.busy ||
            (data.worksheet.canEdit &&
              known !== previous &&
              (changed(known) ||
                known.file?.failed ||
                known.file?.revision !== inFlight?.file?.revision ||
                (known.file && known.file.info.head > data.worksheet.head)))
          )
            return withoutScratch;
          return withoutScratch.map((tab) =>
            tab.id === requested ? fresh : tab,
          );
        });
        memory.setActive(requested);
      },
    },
  );
  useEffect(() => {
    if (entered.current === location.key) return;
    entered.current = location.key;
    if (requested) return;
    const ref = params.get("ref") ?? "";
    const version = params.get("version") ?? "";
    const object = params.get("objectType") ?? "";
    if (object || params.get("mode") === "object")
      memory.open(objectScratch(object), object);
    else if (ref || !current) memory.open(scratch(ref, version), ref);
    else if (current.file)
      setParams({ worksheetId: current.id }, { replace: true });
  }, [location.key, current, memory, params, requested, setParams]);
  useEffect(() => {
    bar.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [current?.id]);
  function plainUrl() {
    if (params.size) setParams({}, { replace: true });
  }
  function create(ref = "", draft?: SqlDraft) {
    hideNarrow();
    memory.open(
      draft ??
        (current?.draft.mode === "object" && !ref
          ? objectScratch()
          : scratch(ref)),
      ref,
    );
    plainUrl();
  }
  function openFile(id: string) {
    hideNarrow();
    setParams({ worksheetId: id });
  }
  function choose(tab: Tab) {
    hideNarrow();
    if (tab.file) openFile(tab.id);
    else {
      memory.setActive(tab.id);
      plainUrl();
    }
  }
  function refresh(tab: Tab) {
    if (
      tab.file?.busy ||
      (changed(tab) &&
        !window.confirm(
          "이 탭에서 아직 저장하지 않은 편집 내용을 버리고 서버 내용을 다시 열까요?",
        ))
    )
      return;
    replace.current = { id: tab.id, previous: tab };
    openFile(tab.id);
    void library.reload();
  }
  function close(tab: Tab) {
    if (tab.file?.busy) return;
    if (
      (tab.file ? changed(tab) : tab.draft.sql.trim()) &&
      !window.confirm("이 탭을 닫을까요? 저장하지 않은 내용은 사라집니다.")
    )
      return;
    const next = memory.tabs.filter((t) => t.id !== tab.id);
    memory.setTabs((tabs) => tabs.filter((t) => t.id !== tab.id));
    if (current?.id === tab.id || requested === tab.id) {
      const last = next.at(-1);
      if (last) choose(last);
      else create();
    }
  }
  const drawers = (
    <div className="h-[38%] min-h-24 shrink-0 border-t bg-muted/10">
      <WorksheetLibrary
        items={library.data?.items ?? []}
        hasMore={!!library.data?.hasMore}
        loading={library.isLoading || library.isRefreshing}
        error={!!library.error}
        reload={() => void library.reload()}
        active={current?.id}
        onOpen={openFile}
      />
    </div>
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
                {(changed(t) || t.file?.busy) && (
                  <span
                    aria-label="저장 중"
                    className="size-1.5 rounded-full bg-primary"
                  />
                )}
              </button>
              <button
                className="ide-icon"
                disabled={!!t.file?.busy}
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
        {requested &&
        (sheet.error || !sheet.data || current?.id !== requested) ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
            {sheet.error ? (
              <>
                <p role="alert">
                  워크시트를 열 수 없습니다. 프로젝트 권한과 파일 위치를
                  확인하세요.
                </p>
                <button
                  className="ide-action text-primary"
                  onClick={() => void sheet.reload()}
                >
                  <RefreshCw size={14} />
                  다시 시도
                </button>
                <button className="ide-action" onClick={() => create()}>
                  새 스크래치패드 열기
                </button>
              </>
            ) : (
              "워크시트를 여는 중…"
            )}
          </div>
        ) : (
          current && (
            <WorksheetWorkspace
              key={current.id}
              tab={current}
              hideNarrow={hideNarrow}
              hidden={hidden}
              sidebar={drawers}
              canCreate={!!library.data?.canCreate}
              create={create}
              refresh={() => refresh(current)}
              created={(id) => {
                if (!current.file) replace.current = { id, previous: current };
                openFile(id);
              }}
              copy={() => {
                memory.open(current.draft, current.source);
                plainUrl();
              }}
            />
          )
        )}
      </div>
    </div>
  );
}

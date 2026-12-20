import { useEffect, useState, type MouseEvent } from "react";
import {
  ArrowDown,
  ArrowUp,
  Box,
  Check,
  FileText,
  Folder,
  Lightbulb,
  RefreshCw,
  Search,
  Star,
} from "lucide-react";
import { Link } from "react-router";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { folderPath } from "@/lib/project-folder-path";
import { SCREENS } from "@/lib/screens";
import { appTints, objectRoute, usePinnedApps } from "./application-pins";
import { resourceRoute } from "./quicksearch-model";
import { useRecentVisits } from "./recent-visits";
import { useShellResources } from "./use-shell-resources";

function Favorite({
  name,
  selected,
  disabled,
  onClick,
}: {
  name: string;
  selected: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-label={name + (selected ? " 즐겨찾기 해제" : " 즐겨찾기 추가")}
      aria-pressed={selected}
      className="grid size-8 shrink-0 place-items-center rounded text-[#8999ab] hover:bg-blue-50 hover:text-blue-700 disabled:opacity-50"
    >
      <Star
        size={15}
        className={selected ? "fill-[#ffbd42] text-[#d58b11]" : ""}
      />
    </button>
  );
}

const sectionTitle =
  "flex items-center justify-between gap-3 border-b bg-[#f5f7f9] px-4 py-3";
const linkStyle =
  "flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 hover:text-[#215db0]";
const command =
  "shrink-0 text-[12px] font-medium text-[#215db0] hover:underline disabled:text-slate-400";
const rowStyle =
  "flex min-w-0 items-center rounded-sm pr-1 hover:bg-[#e9eff4] focus-within:bg-blue-50";
const heading =
  "px-2 pb-1 pt-3 text-[10px] font-bold uppercase tracking-wide text-slate-500";

export function ManageFavorites({ onClose }: { onClose: () => void }) {
  function follow(event: MouseEvent<HTMLAnchorElement>) {
    if (
      event.button === 0 &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.shiftKey &&
      !event.altKey
    )
      onClose();
  }
  const nav = usePinnedApps();
  const { refresh } = nav;
  useEffect(() => {
    refresh();
  }, [refresh]);
  const catalog = useShellResources(true, true);
  const [showFiles, setShowFiles] = useState(false);
  const projects = new Map(catalog.projects.map((p) => [p.id, p.displayName]));
  const locations = new Map(
    catalog.resources.map((item) => {
      const project = projects.get(item.projectId);
      const folders = folderPath(item.folderId, catalog.folders)
        .filter((f) => f.projectId === item.projectId)
        .map((f) => f.displayName);
      return [
        item.rid,
        project ? [project, ...folders].join(" / ") : "",
      ] as const;
    }),
  );
  const visits = useRecentVisits();
  const [filter, onFilter] = useState("");
  const text = filter.trim().toLowerCase();
  const match = (label: string) => label.toLowerCase().includes(text);
  const last = visits.map((v) => v.screenId);
  const routes = visits.map((v) => v.route);
  const rank = (index: number) => (index === -1 ? Infinity : index);
  const suggested = SCREENS.filter(
    (app) =>
      app.isImplemented &&
      !nav.isPinned(app.id) &&
      match(app.title + " " + app.description),
  ).sort((a, b) => rank(last.indexOf(a.id)) - rank(last.indexOf(b.id)));
  const apps = nav.pins.filter((a) => match(a.title + " " + a.description));
  const files = catalog.resources
    .filter(
      (r) =>
        r.status === "active" &&
        match([r.displayName, r.resourceType, locations.get(r.rid)].join(" ")),
    )
    .sort(
      (a, b) =>
        Number(b.isFavorite) - Number(a.isFavorite) ||
        rank(routes.indexOf(resourceRoute(a))) -
          rank(routes.indexOf(resourceRoute(b))) ||
        b.updatedAt.localeCompare(a.updatedAt),
    );
  const refs = nav.objects.filter((o) =>
    match(o.objectType + " " + o.objectId),
  );
  const nextApps = suggested.slice(0, 5);
  const nextFiles = files.filter((f) => !f.isFavorite).slice(0, 10);
  const ids = nav.pins.map((s) => s.id);
  function move(index: number, delta: number) {
    const next = ids.slice();
    next.splice(index + delta, 0, ...next.splice(index, 1));
    void nav.setApps(next);
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="flex h-[min(680px,91dvh)] flex-col gap-0 overflow-hidden rounded-sm border bg-white p-0 text-[#23354a] sm:max-w-[min(940px,94vw)]">
        <header className="flex flex-wrap items-center gap-3 border-b px-4 py-3 pr-11">
          <span className="grid size-9 place-items-center rounded-full bg-[#fff6df]">
            <Star className="fill-amber-400 text-amber-500" size={18} />
          </span>
          <div className="flex-1">
            <DialogTitle className="text-[16px] font-semibold">
              즐겨찾기 관리
            </DialogTitle>
            <DialogDescription className="mt-0.5 text-xs">
              별표를 누르면 왼쪽 탐색 메뉴에 표시됩니다.
            </DialogDescription>
          </div>
          <label className="flex h-8 w-full items-center gap-2 rounded-sm border px-2 text-slate-500 focus-within:ring-1 focus-within:ring-blue-600 sm:w-60">
            <Search size={15} />
            <input
              type="search"
              aria-label="즐겨찾기에서 찾기"
              value={filter}
              onChange={(e) => onFilter(e.target.value)}
              placeholder="앱, 파일, 객체 찾기"
              className="min-w-0 flex-1 text-xs text-foreground outline-none"
            />
          </label>
        </header>
        <div
          className="grid grid-cols-2 border-b bg-white text-xs font-medium md:hidden"
          role="group"
          aria-label="즐겨찾기 유형"
        >
          {(["앱", "파일과 객체"] as const).map((label, index) => {
            const filesTab = index === 1;
            return (
              <button
                key={label}
                type="button"
                aria-label={label + " 보기"}
                aria-pressed={showFiles === filesTab}
                className="border-b-2 border-transparent py-3 text-slate-600 aria-pressed:border-[#215db0] aria-pressed:text-[#215db0]"
                onClick={() => setShowFiles(filesTab)}
              >
                {label} ·{" "}
                {filesTab
                  ? files.length + refs.length
                  : apps.length + suggested.length}
              </button>
            );
          })}
        </div>
        <div className="min-h-0 flex-1 overflow-hidden bg-white text-xs md:grid md:grid-cols-[41%_59%]">
          <section
            aria-label="앱 즐겨찾기"
            className={
              "h-full min-h-0 min-w-0 flex-col md:flex md:border-r " +
              (showFiles ? "hidden" : "flex")
            }
          >
            <div className={sectionTitle}>
              <div>
                <h3 className="font-semibold">앱</h3>
                <p className="mt-1 text-[11px] text-slate-500">
                  최근에 사용한 앱부터 추천합니다.
                </p>
              </div>
              {nextApps.length > 0 ? (
                <button
                  type="button"
                  className={command}
                  disabled={nav.disabled}
                  onClick={() =>
                    void nav.setApps([...ids, ...nextApps.map((a) => a.id)])
                  }
                >
                  추천 {nextApps.length}개 추가
                </button>
              ) : null}
            </div>
            <div className="min-h-0 flex-1 px-2 pb-2 overflow-y-auto">
              {nav.error ? (
                <button className="m-3 text-red-700" onClick={nav.refresh}>
                  앱을 불러올 수 없습니다. 다시 시도
                </button>
              ) : null}
              {nav.legacy ? (
                <p className="m-2 rounded-sm bg-sky-50 p-2 leading-5">
                  이 브라우저에서 고정한 앱입니다. 목록을 수정하면 내 계정에
                  저장됩니다.
                </p>
              ) : null}
              {apps.length > 0 ? (
                <h4 className={heading}>고정한 앱 · {apps.length}</h4>
              ) : null}
              {[...apps, ...suggested].map((a) => {
                const idx = ids.indexOf(a.id);
                return (
                  <div key={a.id}>
                    {a === suggested[0] ? (
                      <h4 className={heading}>추천</h4>
                    ) : null}
                    <div className={rowStyle}>
                      <Link className={linkStyle} to={a.route} onClick={follow}>
                        <span
                          className={
                            "grid size-8 shrink-0 place-items-center rounded-sm " +
                            (appTints[a.id] ?? "bg-slate-100 text-slate-600")
                          }
                        >
                          <a.icon size={16} />
                        </span>
                        <div className="min-w-0">
                          <div className="truncate font-medium">{a.title}</div>
                          <div className="mt-0.5 truncate text-[11px] text-slate-500">
                            {a.description}
                          </div>
                        </div>
                      </Link>
                      {idx >= 0 && !text && ids.length > 1 ? (
                        <>
                          {[-1, 1].map((delta) => (
                            <button
                              key={delta}
                              type="button"
                              aria-label={
                                a.title + (delta < 0 ? " 위로" : " 아래로")
                              }
                              disabled={
                                nav.disabled ||
                                idx + delta < 0 ||
                                idx + delta >= ids.length
                              }
                              className="rounded p-1 hover:bg-white disabled:opacity-25"
                              onClick={() => move(idx, delta)}
                            >
                              {delta < 0 ? (
                                <ArrowUp size={14} />
                              ) : (
                                <ArrowDown size={14} />
                              )}
                            </button>
                          ))}
                        </>
                      ) : null}
                      <Favorite
                        name={a.title}
                        selected={idx >= 0}
                        disabled={nav.disabled}
                        onClick={() => void nav.toggle(a.id)}
                      />
                    </div>
                  </div>
                );
              })}
              {!suggested.length && !apps.length ? (
                <p className="p-4 text-slate-500">일치하는 앱이 없습니다.</p>
              ) : null}
            </div>
          </section>
          <section
            aria-label="파일 및 객체 즐겨찾기"
            className={
              "h-full min-h-0 min-w-0 flex-col md:flex " +
              (showFiles ? "flex" : "hidden")
            }
          >
            <div className={sectionTitle}>
              <div>
                <h3 className="font-semibold">파일과 객체</h3>
                <p className="mt-1 text-[11px] text-slate-500">
                  현재 열 수 있는 항목을 표시합니다.
                </p>
              </div>
              {nextFiles.length ? (
                <button
                  className={command}
                  disabled={catalog.saving}
                  onClick={() =>
                    void catalog.favoriteMany(nextFiles.map((r) => r.rid))
                  }
                >
                  추천 파일 {nextFiles.length}개 추가
                </button>
              ) : null}
            </div>
            <div className="min-h-0 flex-1 px-2 pb-3 overflow-y-auto">
              {refs.length ? (
                <h4 className={heading}>객체 · {refs.length}</h4>
              ) : null}
              {refs.map((ref) => (
                <div key={objectRoute(ref)} className={rowStyle}>
                  <Link
                    className={linkStyle}
                    to={objectRoute(ref)}
                    onClick={follow}
                  >
                    <Box size={15} className="shrink-0 text-blue-600" />
                    <span className="truncate">{ref.objectId}</span>
                    <span className="ml-auto truncate text-slate-500">
                      {ref.objectType}
                    </span>
                  </Link>
                  <Favorite
                    name={ref.objectId}
                    selected
                    disabled={nav.disabled}
                    onClick={() => void nav.toggleObject(ref)}
                  />
                </div>
              ))}
              {catalog.error ? (
                <button
                  className="m-3 flex items-center gap-2 text-red-700"
                  onClick={() => void catalog.reload()}
                >
                  <RefreshCw size={14} />
                  파일 다시 불러오기
                </button>
              ) : null}
              {catalog.isLoading ? (
                <div role="status" className="p-3 text-slate-500">
                  파일을 불러오는 중…
                </div>
              ) : null}
              {files.map((file, i) => {
                const Icon = file.resourceType.includes("folder")
                  ? Folder
                  : FileText;
                return (
                  <div key={file.rid}>
                    {i === 0 || file.isFavorite !== files[i - 1].isFavorite ? (
                      <h4 className={heading}>
                        {file.isFavorite ? "즐겨찾는 파일" : "추천 파일"}
                      </h4>
                    ) : null}
                    <div className={rowStyle}>
                      <Link
                        className={linkStyle}
                        to={resourceRoute(file)}
                        onClick={follow}
                      >
                        <Icon className="shrink-0 text-slate-500" size={15} />
                        <span
                          title={file.displayName}
                          className="min-w-0 flex-1 truncate font-medium"
                        >
                          {file.displayName}
                        </span>
                        <span
                          title={locations.get(file.rid)}
                          className="max-w-[44%] truncate text-[11px] text-slate-500"
                        >
                          {locations.get(file.rid)}
                        </span>
                      </Link>
                      <Favorite
                        name={file.displayName}
                        selected={file.isFavorite}
                        disabled={catalog.saving}
                        onClick={() => void catalog.toggleFavorite(file.rid)}
                      />
                    </div>
                  </div>
                );
              })}
              {!files.length && !catalog.isLoading && !catalog.error ? (
                <p className="p-4 text-slate-500">표시할 파일이 없습니다.</p>
              ) : null}
            </div>
          </section>
        </div>
        <footer className="flex items-center gap-2 border-t bg-white px-4 py-2.5 text-xs text-slate-500">
          <Lightbulb size={15} className="shrink-0" />
          <span role="status">
            {nav.writing || catalog.saving
              ? "변경사항을 저장하는 중…"
              : "개별 객체는 Object Explorer에서 이름 옆 별표로 추가합니다."}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="ml-auto flex shrink-0 items-center gap-1 rounded-sm bg-[#2266b7] px-3 py-1.5 font-medium text-white hover:bg-[#1c5598]"
          >
            <Check size={14} />
            완료
          </button>
        </footer>
      </DialogContent>
    </Dialog>
  );
}

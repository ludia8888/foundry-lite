import { ChartColumn, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { typeOf } from "./ResourceTable";
import { Documentation } from "./EntryEditor";
import { canEdit, projectEntry, coverText } from "./use-resource-browser";
import type { ProjectDashboardProps as Props } from "./ProjectDashboard";
export function ProjectSummary({ browser }: Pick<Props, "browser">) {
  const group = new Map<string, number>();
  for (const row of browser.rows) {
    const name = typeOf({ type: "resource", row });
    group.set(name, (group.get(name) ?? 0) + 1);
  }
  const labels = [
    ["전체 파일", browser.rows.length],
    ["폴더", browser.folders.filter((f) => f.status === "active").length],
    ["휴지통 파일", browser.trashedRows.length],
    ["즐겨찾기", browser.rows.filter((r) => r.isFavorite).length],
  ];
  return (
    <article className="min-h-0 flex-1 overflow-auto rounded-sm border bg-white p-5">
      <h2 className="flex items-center gap-2 text-sm font-semibold">
        <ChartColumn className="size-4" />
        프로젝트 사용 현황
      </h2>
      <p className="my-2 text-xs text-muted-foreground">
        현재 등록된 파일과 폴더를 기준으로 계산합니다.
      </p>
      <div className="my-5 grid grid-cols-2 divide-x border-y py-3 md:grid-cols-4">
        {labels.map(([title, n]) => (
          <div key={title} className="space-y-1 px-3">
            <span className="text-xs text-muted-foreground">{title}</span>
            <p className="text-xl tabular-nums">{n}</p>
          </div>
        ))}
      </div>
      <div className="max-w-2xl space-y-3">
        {[...group]
          .sort((a, b) => b[1] - a[1])
          .map(([type, n]) => (
            <div key={type} className="flex items-center gap-3 text-xs">
              <span className="w-32">{type}</span>
              <span className="flex-1 bg-slate-100">
                <span
                  className="block h-3 bg-blue-500"
                  style={{ width: (n / browser.rows.length) * 100 + "%" }}
                />
              </span>
              <span>{n}개</span>
            </div>
          ))}
      </div>
    </article>
  );
}
export function ProjectCover({
  project,
  edit,
}: Pick<Props, "project" | "edit">) {
  return (
    <article className="min-h-0 flex-1 overflow-auto rounded-sm border bg-white p-5">
      <div className="mx-auto max-w-3xl">
        <div className="mb-5 flex items-center gap-1.5 border-b pb-3 text-xs">
          <FileText className="size-4" />
          <h2 className="flex-1 text-sm font-semibold">
            {project.displayName}
          </h2>
          {canEdit(project) && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => edit(projectEntry(project))}
            >
              표지 편집
            </Button>
          )}
        </div>
        <Documentation
          text={
            coverText(project) || project.description || "아직 표지가 없습니다."
          }
        />
      </div>
    </article>
  );
}

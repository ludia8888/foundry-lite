import type { ProjectFolder, ResourceProject } from "@foundry-lite/sdk";
import {
  Copy,
  ExternalLink,
  FolderInput,
  RotateCcw,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";

import { StatusPill } from "@/components/shared/StatusPill";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

import { DatasetDetailSection } from "./DatasetDetailSection";
import { OntologyInsightSection } from "./OntologyInsightSection";
import { PermissionPanel, copyFilesLink } from "./PermissionPanel";
import {
  canEdit,
  isPinned,
  openTarget,
  projectHref,
  tagsOf,
  trashRoot,
} from "./use-resource-browser";
import { ResourceKindIcon, resourceStatusIntent } from "./ResourceTable";
import type { ResourceRow } from "./resource-model";
import { RESOURCE_KIND_META, formatTimestamp } from "./resource-model";

const ROOT_FOLDER_VALUE = "__root__";

import { ReferenceButton } from "./ReferenceButton";
import type { ResourceBrowserState } from "./use-resource-browser";

interface ResourceDetailDrawerProps {
  browser: ResourceBrowserState;
  row: ResourceRow;
  project: ResourceProject | null;
  folders: ProjectFolder[];
  isPending: boolean;
  onToggleFavorite: (rid: string) => void;
  onMoveToTrash: (rid: string) => void;
  onRestore: (rid: string) => void;
  onMoveToFolder: (rid: string, folderId: string | null) => void;
  onClose: () => void;
  onEdit: () => void;
  onPin: () => void;
  onTransfer: () => void;
  onChanged: () => void;
}

function MetaRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-2 text-[12px]">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span className="min-w-0 text-right">{children}</span>
    </div>
  );
}

function DetailMetaSection({ row }: { row: ResourceRow }) {
  const meta = RESOURCE_KIND_META[row.kind];
  const handleCopyRid = async () => {
    try {
      await navigator.clipboard.writeText(row.rid);
      toast.success("RID를 클립보드에 복사했습니다.");
    } catch {
      toast.error("클립보드 권한을 확인해 주세요.");
    }
  };

  return (
    <section className="space-y-1.5">
      <div className="section-label">기본 정보</div>
      <div className="flex items-center gap-1 rounded border bg-muted/40 px-2 py-1">
        <span className="min-w-0 flex-1 truncate font-mono text-[11px]">
          {row.rid}
        </span>
        <Button
          size="sm"
          variant="ghost"
          className="size-6 p-0"
          aria-label="RID 복사"
          onClick={handleCopyRid}
        >
          <Copy className="size-3" />
        </Button>
      </div>
      <MetaRow label="타입">
        <StatusPill intent="neutral">{meta.label}</StatusPill>
      </MetaRow>
      <MetaRow label="연결 앱">{meta.sourceSurface}</MetaRow>
      <MetaRow label="위치">
        <span className="font-mono text-[11px]">
          {row.origin === "catalog" ? row.folderLabel : "작업 공간 카탈로그"}
        </span>
      </MetaRow>
      <MetaRow label="상태">
        {row.status ? (
          <StatusPill intent={resourceStatusIntent(row.status)}>
            {row.status}
          </StatusPill>
        ) : (
          "—"
        )}
      </MetaRow>
      <MetaRow label="업데이트">
        <span className="font-mono text-[11px]">
          {formatTimestamp(row.updatedAt)}
        </span>
      </MetaRow>
      {row.sourceRef && row.sourceSurface !== "project_reference" ? (
        <MetaRow label="원본 식별자">
          <span className="break-all font-mono text-[11px]">
            {row.sourceRef}
          </span>
        </MetaRow>
      ) : null}
      {row.operationsPath ? (
        <MetaRow label="운영 경로">
          <span className="break-all font-mono text-[11px]">
            {row.operationsPath}
          </span>
        </MetaRow>
      ) : null}
      {row.description ? (
        <p className="rounded bg-muted/40 p-2 text-[11px] text-muted-foreground">
          {row.description}
        </p>
      ) : null}
    </section>
  );
}

function DrawerActions(props: ResourceDetailDrawerProps) {
  const {
    row,
    project,
    isPending,
    onToggleFavorite,
    onRestore,
    onMoveToTrash,
    onEdit,
    onPin,
    onTransfer,
  } = props;
  const navigate = useNavigate();
  const to = openTarget(row);
  const active = !row.isTrashed;
  const canManage = canEdit(project) && !trashRoot(row.metadata);
  const common = "h-7 gap-1 px-2 text-[11.5px]";
  return (
    <section className="space-y-2">
      {row.description && (
        <p className="text-xs leading-relaxed whitespace-pre-wrap">
          {row.description}
        </p>
      )}
      {tagsOf(row).length > 0 && (
        <div className="flex flex-wrap gap-1">
          {tagsOf(row).map((t) => (
            <span
              key={t}
              className="rounded-sm bg-muted px-1.5 py-0.5 text-[11px]"
            >
              {t}
            </span>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-1.5">
        {active && to && (
          <Button size="sm" className={common} onClick={() => navigate(to)}>
            <ExternalLink className="size-3" />
            {RESOURCE_KIND_META[row.kind].sourceSurface} 열기
          </Button>
        )}
        {active && <ReferenceButton browser={props.browser} source={row} />}
        {row.projectId && active && (
          <Button
            size="sm"
            variant="outline"
            className={common}
            onClick={() =>
              void copyFilesLink(
                projectHref(row.projectId!, row.folderId, row.rid),
              )
            }
          >
            <Copy className="size-3" />
            링크 복사
          </Button>
        )}
        {row.origin === "catalog" && active && (
          <Button
            size="sm"
            variant="outline"
            className={common}
            disabled={isPending}
            onClick={() => onToggleFavorite(row.rid)}
          >
            <Star
              className={cn(
                "size-3",
                row.isFavorite && "fill-amber-400 text-amber-700",
              )}
            />
            {row.isFavorite ? "즐겨찾기 해제" : "즐겨찾기"}
          </Button>
        )}
        {canManage && active && (
          <>
            <Button
              size="sm"
              className={common}
              variant="outline"
              onClick={onEdit}
              disabled={isPending}
            >
              정보 편집
            </Button>
            <Button
              size="sm"
              className={common}
              variant="outline"
              onClick={onPin}
              disabled={isPending}
            >
              {isPinned(row) ? "고정 해제" : "프로젝트에 고정"}
            </Button>
            {project?.role === "owner" &&
              row.sourceSurface !== "project_reference" && (
                <Button
                  size="sm"
                  className={common}
                  variant="outline"
                  onClick={onTransfer}
                  disabled={isPending}
                >
                  위치 변경
                </Button>
              )}
            <Button
              size="sm"
              className={cn(common, "text-destructive")}
              variant="outline"
              onClick={() => onMoveToTrash(row.rid)}
              disabled={isPending}
            >
              <Trash2 className="size-3" />
              휴지통으로
            </Button>
          </>
        )}
        {!active && canManage && (
          <Button
            size="sm"
            className={common}
            variant="outline"
            onClick={() => onRestore(row.rid)}
            disabled={isPending}
          >
            <RotateCcw className="size-3" />
            복원
          </Button>
        )}
      </div>
      {trashRoot(row.metadata) && (
        <p className="text-[11px] text-muted-foreground">
          상위 폴더를 복원하면 이 파일도 함께 돌아옵니다.
        </p>
      )}
      {row.origin === "surface" && (
        <p className="text-[11px] text-muted-foreground">
          작업 공간 카탈로그의 항목입니다. 프로젝트에 등록한 파일은 해당
          프로젝트에서 관리할 수 있습니다.
        </p>
      )}
    </section>
  );
}

function FolderMoveSection({
  row,
  folders,
  isPending,
  onMoveToFolder,
}: Pick<
  ResourceDetailDrawerProps,
  "row" | "folders" | "isPending" | "onMoveToFolder"
>) {
  const currentValue = row.folderId ?? ROOT_FOLDER_VALUE;
  const [targetValue, setTargetValue] = useState(currentValue);

  useEffect(() => {
    setTargetValue(row.folderId ?? ROOT_FOLDER_VALUE);
  }, [row.rid, row.folderId]);

  const activeFolders = folders.filter((folder) => folder.status === "active");
  const isUnchanged = targetValue === currentValue;

  return (
    <section className="space-y-1.5">
      <div className="section-label">폴더로 이동</div>
      <div className="flex items-center gap-1.5">
        <Select value={targetValue} onValueChange={setTargetValue}>
          <SelectTrigger size="sm" className="h-7 min-w-0 flex-1 text-[12px]">
            <SelectValue placeholder="폴더 선택" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ROOT_FOLDER_VALUE}>최상위</SelectItem>
            {activeFolders.map((folder) => (
              <SelectItem key={folder.id} value={folder.id}>
                {folder.displayName}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          size="sm"
          variant="outline"
          className="h-7 text-[12px]"
          disabled={isUnchanged || isPending}
          onClick={() =>
            onMoveToFolder(
              row.rid,
              targetValue === ROOT_FOLDER_VALUE ? null : targetValue,
            )
          }
        >
          <FolderInput className="size-3.5" />
          이동
        </Button>
      </div>
      {activeFolders.length === 0 ? (
        <p className="text-[11px] text-muted-foreground">
          이동할 폴더가 없습니다. 사이드바에서 새 폴더를 만들 수 있습니다.
        </p>
      ) : null}
    </section>
  );
}

/** 우측 리소스 상세 drawer: 상세/접근 탭 + 서버 연동 액션 + 타입별 evidence 섹션. */
export function ResourceDetailDrawer(props: ResourceDetailDrawerProps) {
  const { row, project, folders, isPending, onMoveToFolder, onClose } = props;

  return (
    <aside className="absolute inset-y-0 right-0 z-20 flex w-[min(22rem,90vw)] shrink-0 flex-col overflow-y-auto border-l bg-card shadow-lg lg:static lg:w-80 lg:shadow-none">
      <div className="flex items-center gap-2 border-b p-3">
        <ResourceKindIcon kind={row.kind} className="size-4" />
        <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">
          {row.name}
        </span>
        {row.isTrashed ? <StatusPill intent="danger">휴지통</StatusPill> : null}
        <Button
          size="sm"
          variant="ghost"
          className="size-6 p-0"
          aria-label="상세 닫기"
          onClick={onClose}
        >
          <X className="size-3.5" />
        </Button>
      </div>

      <Tabs defaultValue="details" className="flex min-h-0 flex-1 flex-col">
        <TabsList className="mx-3 mt-2 h-7">
          <TabsTrigger value="details" className="h-6 text-[12px]">
            세부 정보
          </TabsTrigger>
          {project && (
            <TabsTrigger value="access" className="h-6 text-[12px]">
              공유 권한
            </TabsTrigger>
          )}
        </TabsList>
        <TabsContent value="details" className="space-y-3 p-3">
          <DetailMetaSection row={row} />
          <Separator />
          <DrawerActions {...props} />
          {row.origin === "catalog" && !row.isTrashed && canEdit(project) ? (
            <>
              <Separator />
              <FolderMoveSection
                row={row}
                folders={folders}
                isPending={isPending}
                onMoveToFolder={onMoveToFolder}
              />
            </>
          ) : null}
          {row.kind === "dataset" && row.datasetNamespace && row.datasetName ? (
            <>
              <Separator />
              <DatasetDetailSection
                namespace={row.datasetNamespace}
                name={row.datasetName}
              />
            </>
          ) : null}
          {row.ontologyResourceType && row.ontologyApiName ? (
            <>
              <Separator />
              <OntologyInsightSection
                resourceType={row.ontologyResourceType}
                apiName={row.ontologyApiName}
              />
            </>
          ) : null}
        </TabsContent>
        <TabsContent value="access" className="p-3">
          <PermissionPanel project={project} onChanged={props.onChanged} />
        </TabsContent>
      </Tabs>
    </aside>
  );
}

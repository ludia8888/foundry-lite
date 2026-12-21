import { WorkshopChatContext } from "./lib/ChatContext";
import type { WorkshopModule } from "@foundry-lite/sdk";
import { ArrowLeft, ExternalLink, TriangleAlert } from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";

import { ErrorState } from "@/components/shared/ErrorState";
import { LoadingState } from "@/components/shared/LoadingState";
import {
  OntologyRequiredState,
  isActiveOntologyMissingError,
} from "@/components/shared/OntologyRequiredState";
import { PageHeader } from "@/components/shared/PageHeader";
import { Button } from "@/components/ui/button";

import { useWorkshopCatalog } from "./lib/workshop-reads";
import { WORKSHOP_APP_SOURCE_REF, type AppDefinition } from "./lib/app-model";
import { useWorkshopModule, readDefinition } from "./lib/use-workshop-module";

const BuilderMode = lazy(async () => ({
  default: (await import("./builder/BuilderMode")).BuilderMode,
}));
const WorkshopToolbar = lazy(async () => ({
  default: (await import("./components/WorkshopToolbar")).WorkshopToolbar,
}));
const RuntimeMode = lazy(async () => ({
  default: (await import("./runtime/RuntimeMode")).RuntimeMode,
}));

type Preview = { definition: AppDefinition; version: number } | "draft" | null;

export default function WorkshopPage() {
  const { applicationId } = useParams();
  const [query] = useSearchParams();
  const sourceRef = applicationId ?? WORKSHOP_APP_SOURCE_REF;
  const published = query.get("view") === "published";
  return (
    <ModulePage
      key={sourceRef + ":" + published}
      sourceRef={sourceRef}
      published={published}
    />
  );
}

function ModulePage({
  sourceRef,
  published,
}: {
  sourceRef: string;
  published: boolean;
}) {
  const editor = useWorkshopModule(sourceRef, published);
  const [preview, setPreview] = useState<Preview>(null);
  const workspace = useWorkshopCatalog(sourceRef, published);
  const { record, definition, editable, loading, error } = editor;
  // A restore or access change must also leave any previously opened snapshot.
  useEffect(() => {
    setPreview(null);
  }, [editable, record?.headVersion]);
  const missing = Boolean(
    workspace.error &&
      !workspace.catalog &&
      isActiveOntologyMissingError(workspace.error),
  );

  if (loading || (workspace.isLoading && !workspace.catalog)) {
    return (
      <div className="space-y-4 p-4">
        <PageHeader title="Workshop" description="저장 상태 확인 중" />
        <LoadingState rowCount={6} />
      </div>
    );
  }
  if (!record || (workspace.error && !workspace.catalog && !missing)) {
    const denied = error?.status === 403;
    return (
      <div className="mx-auto max-w-2xl space-y-4 p-6">
        <PageHeader
          title="Workshop"
          description={
            denied
              ? "현재 이 앱을 열 수 있는 권한이 없습니다."
              : error?.status === 404
                ? "사용자에게 게시된 버전이 없습니다."
                : "앱을 열 수 없습니다."
          }
        />
        <ErrorState error={error ?? workspace.error} />
        <Button
          variant="outline"
          onClick={() => (record ? workspace.reload() : void editor.load())}
        >
          다시 불러오기
        </Button>
      </div>
    );
  }
  const saved = preview && preview !== "draft" ? preview : null;
  const active = editable && saved ? saved.definition : definition;
  const editing = editable && !preview;
  const previewOnly = editable || Boolean(record.operatingApplicationId);
  const showSaved = (version: WorkshopModule) => {
    if (version.selectedVersion === null) return;
    setPreview({
      definition: readDefinition(version),
      version: version.selectedVersion,
    });
  };
  const selectedVersion =
    saved?.version ?? (editor.dirty ? null : record.headVersion || null);
  const isPublished =
    selectedVersion !== null && selectedVersion === record.publishedVersion;
  const managed = record.operatingApplicationId;
  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col bg-white">
      <Suspense
        fallback={
          <div role="status" className="p-4">
            <span className="sr-only">Workshop 화면 불러오는 중</span>
            <LoadingState rowCount={6} />
          </div>
        }
      >
        {editable ? (
          <WorkshopToolbar
            editor={editor}
            isPreview={Boolean(preview)}
            missing={missing}
            connected={Boolean(workspace.versionLabel)}
            onEdit={() => setPreview(null)}
            onPreview={() => setPreview("draft")}
            onView={showSaved}
          />
        ) : null}
        {editable && preview ? (
          <div
            role="status"
            className={
              "flex shrink-0 flex-wrap items-center gap-2 border-b px-4 py-2 text-xs " +
              (isPublished
                ? "border-slate-200 bg-slate-50 text-slate-700"
                : "border-amber-200 bg-[#fff5e8] text-[#984c0c]")
            }
          >
            {!isPublished ? <TriangleAlert className="size-4" /> : null}
            <span className="min-w-0 flex-1">
              {selectedVersion ? "버전 " + selectedVersion : "저장 전 편집본"} ·{" "}
              {isPublished
                ? "현재 게시된 버전입니다."
                : "현재 게시된 화면과 다른 미리보기입니다."}{" "}
              업무 데이터는 바뀌지 않습니다.
            </span>
            {!isPublished && record.publishedVersion ? (
              <Button asChild size="sm" variant="outline">
                <Link to="?view=published" target="_blank" rel="noopener">
                  게시된 화면 보기
                  <ExternalLink />
                </Link>
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="outline"
              onClick={() => setPreview(null)}
            >
              <ArrowLeft />
              편집으로 돌아가기
            </Button>
          </div>
        ) : null}
        {!editable && managed ? (
          <div className="flex flex-wrap items-center gap-3 border-b bg-slate-50 px-4 py-2 text-xs">
            <span className="flex-1">
              게시된 화면입니다. 업무 처리는 승인된 앱에서 진행하세요.
            </span>
            <Button asChild variant="outline" size="sm">
              <Link to={"/apps/" + encodeURIComponent(managed)}>
                업무 앱 열기
                <ExternalLink />
              </Link>
            </Button>
          </div>
        ) : null}
        <div className="min-h-0 min-w-0 flex-1">
          {editing ? (
            <BuilderMode
              definition={definition}
              objectViews={workspace.objectViews}
              actionViews={workspace.actionViews}
              selectedSectionId={editor.selection}
              onSelectSection={editor.setSelection}
              onChange={editor.edit}
            />
          ) : missing ? (
            <OntologyRequiredState className="h-full" />
          ) : (
            <WorkshopChatContext.Provider
              value={
                selectedVersion === null
                  ? null
                  : { sourceRef, version: selectedVersion, isPreview: editable }
              }
            >
              <RuntimeMode
                key={sourceRef + ":" + (selectedVersion ?? "draft")}
                ontologyVersion={workspace.catalog?.ontologyVersionId}
                isPreview={previewOnly}
                applicationId={managed}
                definition={active}
                objectViewsByApiName={workspace.objectViewsByApiName}
                actionViews={workspace.actionViews}
              />
            </WorkshopChatContext.Provider>
          )}
        </div>
      </Suspense>
    </div>
  );
}

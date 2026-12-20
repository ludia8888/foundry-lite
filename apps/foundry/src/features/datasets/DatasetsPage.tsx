import type { Dataset, MediaSet } from "@foundry-lite/sdk";
import { Database, ChevronDown, FolderOpen, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";

import { EmptyState } from "@/components/shared/EmptyState";
import { ErrorState } from "@/components/shared/ErrorState";
import { LoadingState } from "@/components/shared/LoadingState";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Button } from "@/components/ui/button";

import { DatasetCatalog } from "./DatasetCatalog";
import { DatasetDetail } from "./DatasetDetail";
import { MediaSetForm } from "./MediaSetForm";
import { MediaWorkspace } from "./MediaWorkspace";
import type { CatalogSelection } from "./catalog-selection";
import type { DatasetExplorerState } from "./use-dataset-explorer";
import { useDatasetExplorer } from "./use-dataset-explorer";

const PREVIEW_LIMIT = 50;

function selectionFromRef(
  ref: string | null,
  version: string | null,
): CatalogSelection | null {
  if (!ref) return null;
  const separator = ref.indexOf(".");
  if (separator <= 0 || separator === ref.length - 1) return null;
  return {
    kind: "dataset",
    namespace: ref.slice(0, separator),
    name: ref.slice(separator + 1),
    version: version || undefined,
  };
}

export default function DatasetsPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const path = useParams()["*"]?.split("/");
  const [mediaSets, setMediaSets] = useState<MediaSet[]>([]);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const ref = params.get("ref") || (path?.length === 2 ? path.join(".") : null);
  const media = params.get("media");
  const selection: CatalogSelection | null = media
    ? media === "new"
      ? { kind: "media-new" }
      : { kind: "media", mediaSetId: media }
    : selectionFromRef(ref, params.get("version"));
  const dataset = selection?.kind === "dataset" ? selection : null;
  const explorer = useDatasetExplorer(
    dataset
      ? {
          namespace: dataset.namespace,
          name: dataset.name,
          version: dataset.version,
          previewLimit: PREVIEW_LIMIT,
        }
      : null,
  );

  useEffect(() => {
    const first = explorer.datasets[0];
    if (first && !ref && !media) {
      navigate(
        `/datasets?ref=${encodeURIComponent(first.namespace + "." + first.name)}`,
        { replace: true },
      );
    }
  }, [explorer.datasets, ref, media, navigate]);

  const openSelection = (query: Record<string, string>) => {
    setCatalogOpen(false);
    navigate(`/datasets?${new URLSearchParams(query)}`);
  };
  const handleSelectDataset = (item: Dataset) =>
    openSelection({ ref: `${item.namespace}.${item.name}` });
  const handleSelectVersion = (version: string) => {
    if (ref) openSelection(version ? { ref, version } : { ref });
  };
  const handleRegisterMediaSet = (item: MediaSet) => {
    setMediaSets((previous) =>
      previous.some((m) => m.media_set_id === item.media_set_id)
        ? previous
        : [...previous, item],
    );
    openSelection({ media: item.media_set_id });
  };

  const selectedMediaSet =
    mediaSets.find((item) => item.media_set_id === media) ?? null;
  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b px-3 text-xs">
        <Popover open={catalogOpen} onOpenChange={setCatalogOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              className="flex h-7 shrink-0 items-center gap-1.5 rounded px-1.5 hover:bg-muted"
            >
              <FolderOpen className="size-3.5 text-primary" /> Dataset / Media
              Set <ChevronDown className="size-3" />
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-72 p-0">
            <DatasetCatalog
              datasets={explorer.datasets}
              isLoading={explorer.isLoading}
              mediaSets={mediaSets}
              selection={selection}
              onSelectDataset={handleSelectDataset}
              onSelectMediaSet={(id) => openSelection({ media: id })}
              onOpenMediaSetForm={() => openSelection({ media: "new" })}
              className="h-[min(60vh,560px)]"
            />
          </PopoverContent>
        </Popover>
        <span className="text-muted-foreground">/</span>
        <strong className="min-w-0 flex-1 truncate">
          {ref ?? selectedMediaSet?.name ?? "미디어 세트"}
        </strong>
        <Link
          className="flex shrink-0 items-center gap-1 rounded px-2 py-1 text-primary hover:bg-accent"
          to="/data/connections"
        >
          <Plus className="size-3.5" /> 데이터 연결
        </Link>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {dataset &&
        !explorer.isLoading &&
        !explorer.error &&
        !explorer.selectedDataset ? (
          <EmptyState
            title="이 데이터셋을 열 수 없습니다"
            description="경로와 접근 권한을 확인하거나 목록에서 다른 데이터셋을 선택하세요."
          />
        ) : (
          <MainContent
            selection={selection}
            explorer={explorer}
            selectedMediaSet={selectedMediaSet}
            onSelectVersion={handleSelectVersion}
            onRegisterMediaSet={handleRegisterMediaSet}
          />
        )}
      </div>
    </div>
  );
}

interface MainContentProps {
  selection: CatalogSelection | null;
  explorer: DatasetExplorerState;
  selectedMediaSet: MediaSet | null;
  onSelectVersion: (versionId: string) => void;
  onRegisterMediaSet: (mediaSet: MediaSet) => void;
}

function MainContent({
  selection,
  explorer,
  selectedMediaSet,
  onSelectVersion,
  onRegisterMediaSet,
}: MainContentProps) {
  if (selection?.kind === "dataset") {
    return (
      <DatasetDetail
        key={`${selection.namespace}.${selection.name}`}
        explorer={explorer}
        namespace={selection.namespace}
        name={selection.name}
        onSelectVersion={onSelectVersion}
      />
    );
  }

  if (selection?.kind === "media-new") {
    return <MediaSetForm onRegister={onRegisterMediaSet} />;
  }

  if (selection?.kind === "media") {
    if (!selectedMediaSet) {
      return (
        <div className="p-4">
          <EmptyState
            title="미디어 세트를 찾을 수 없습니다"
            description="세션 레지스트리에서 제거되었습니다. ID로 다시 불러오세요."
          />
        </div>
      );
    }
    return <MediaWorkspace mediaSet={selectedMediaSet} />;
  }

  if (explorer.isLoading) {
    return <LoadingState rowCount={8} className="p-4" />;
  }

  if (explorer.error) {
    return (
      <div className="p-4">
        <ErrorState error={explorer.error} onRetry={explorer.reload} />
      </div>
    );
  }

  return (
    <div className="p-4">
      <EmptyState
        icon={Database}
        title="데이터셋이 없습니다"
        description="Data Connection에서 소스를 동기화하거나 Pipeline을 실행해 첫 데이터셋을 만드세요."
        action={
          <Button size="sm" asChild>
            <Link to="/data/connections">Data Connection 열기</Link>
          </Button>
        }
      />
    </div>
  );
}

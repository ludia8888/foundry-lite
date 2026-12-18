import type { PipelineNodeDescriptorPayload } from "@foundry-lite/sdk";
import {
  Blend,
  ChevronRight,
  CirclePlus,
  Columns3,
  Combine,
  Database,
  Table2,
} from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  nodeDatasetRef,
  nodeLabel,
  type PipelineCanvasGraph,
  type PipelineCanvasNode,
  type PositionsByNodeId,
} from "../pipeline-model";
import {
  datasetPort,
  initialFields,
  planConnectedStep,
  stepTemplate,
  STEP_LABELS,
  type StepKind,
  type StepRequest,
  type ConnectedEdit,
  type StepForm,
} from "../connected-step";
import { FieldMapping } from "./StepOptions";
import { PairInputs } from "./PairInputs";
import { ConnectedPreview } from "./ConnectedPreview";
import { stepInputs, restoreLink } from "../step-inputs";
import { emptyLink } from "../join-columns";

const icons = {
  select_cast: Columns3,
  join: Blend,
  union: Combine,
  output_dataset: Database,
};

export function StepTrigger({
  node,
  choose,
}: {
  node: PipelineCanvasNode;
  choose: (request: StepRequest) => void;
}) {
  if (!datasetPort(node)) return null;
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="nodrag nopan absolute -right-3.5 bottom-0 z-10 flex size-6 items-center justify-center rounded-full border border-slate-300 bg-white text-blue-700 opacity-0 shadow-sm transition-opacity group-hover:opacity-100 hover:bg-blue-50 focus:opacity-100 data-[state=open]:opacity-100 group-data-[selected=true]:opacity-100"
          aria-label={nodeLabel(node) + " 다음 단계 추가"}
          title="다음 단계 추가"
          onClick={(event) => event.stopPropagation()}
        >
          <CirclePlus className="size-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        side="right"
        sideOffset={5}
        onClick={(event) => event.stopPropagation()}
      >
        {(node.type === "join" || node.type === "union") && (
          <>
            <DropdownMenuItem
              className="text-xs"
              onSelect={() =>
                choose({
                  kind: node.type === "join" ? "join" : "union",
                  sourceId: node.id,
                  editing: true,
                })
              }
            >
              {node.type === "join" ? "이 결합 편집" : "행 합치기 편집"}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        {(Object.keys(STEP_LABELS) as StepKind[]).map((kind) => {
          const Icon = icons[kind];
          return (
            <div key={kind}>
              {kind === "output_dataset" && <DropdownMenuSeparator />}
              <DropdownMenuItem
                className="text-xs"
                onSelect={() => choose({ kind, sourceId: node.id })}
              >
                <Icon className="text-primary" />
                {STEP_LABELS[kind]}
              </DropdownMenuItem>
            </div>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

interface ConnectedStepDialogProps {
  request: StepRequest;
  branchId: string;
  pipelineId: string;
  source: PipelineCanvasNode;
  graph: PipelineCanvasGraph;
  positions: PositionsByNodeId;
  descriptors: readonly PipelineNodeDescriptorPayload[];
  apply: (edit: ConnectedEdit) => boolean;
  cancel: () => void;
}

export function ConnectedStepDialog({
  request,
  branchId,
  pipelineId,
  source: selected,
  graph,
  positions,
  descriptors,
  apply,
  cancel,
}: ConnectedStepDialogProps) {
  const { kind, editing } = request;
  const [initialGraph] = useState(graph);
  const prior = editing ? stepInputs(graph, selected.id) : [];
  const source = prior[0] ?? selected;
  const template = useMemo(
    () =>
      editing ? selected : stepTemplate(graph, descriptors, pipelineId, kind),
    [graph, descriptors, pipelineId, kind, editing, selected],
  );
  const [form, setForm] = useState<StepForm>(() => ({
    label: editing ? nodeLabel(selected) : STEP_LABELS[kind],
    output: template ? (nodeDatasetRef(template) ?? "") : "",
    columns: initialFields(source),
    link: editing ? restoreLink(selected, prior) : emptyLink(),
  }));
  const [preview, setPreview] = useState(false);
  const [rejected, setStale] = useState(false);
  const stale = rejected || graph !== initialGraph;
  const { edit, error } = useMemo(
    () => planConnectedStep(graph, positions, source, template, kind, form),
    [graph, positions, source, template, kind, form],
  );
  const control =
    "mt-1 h-8 w-full min-w-0 rounded-sm border bg-white px-2 text-xs";
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) cancel();
      }}
    >
      <DialogContent
        className="flex max-h-[92vh] flex-col gap-0 overflow-hidden rounded-md p-0 text-xs sm:max-w-[min(900px,95vw)]"
        onKeyDown={(event) => event.stopPropagation()}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <div className="flex shrink-0 items-center gap-2 border-b bg-slate-50 p-4 pr-12">
          <Table2 className="size-4 shrink-0 text-teal-700" />
          <span className="truncate font-semibold">{nodeLabel(source)}</span>
          <span className="shrink-0 text-muted-foreground">
            {source.schema?.length ?? 0}열
          </span>
          <ChevronRight className="size-4 shrink-0" />
          <DialogTitle className="truncate text-sm">
            {STEP_LABELS[kind]}
          </DialogTitle>
        </div>
        <DialogDescription className="border-b px-4 py-2 text-xs">
          {editing
            ? "입력과 결과를 다시 확인한 뒤 적용하면 기존 단계와 연결을 함께 수정합니다."
            : "미리보기로 결과를 확인할 수 있습니다. 적용하면 이 단계와 연결이 초안에 함께 추가됩니다."}
        </DialogDescription>
        {preview && edit ? (
          <ConnectedPreview edit={edit} branchId={branchId} />
        ) : (
          <div className="min-h-0 overflow-auto">
            <div className="grid gap-3 border-b p-4 sm:grid-cols-2">
              <label>
                단계 이름
                <input
                  className={control}
                  value={form.label}
                  onChange={(event) =>
                    setForm({ ...form, label: event.target.value })
                  }
                />
              </label>
              <label>
                출력 데이터셋
                <input
                  className={control + " font-mono"}
                  value={form.output}
                  onChange={(event) =>
                    setForm({ ...form, output: event.target.value })
                  }
                />
              </label>
            </div>
            {kind === "select_cast" && (
              <FieldMapping
                columns={form.columns}
                change={(columns) => setForm({ ...form, columns })}
              />
            )}
            {(kind === "union" || kind === "join") && (
              <PairInputs
                graph={
                  editing
                    ? {
                        ...graph,
                        nodes: graph.nodes.filter((n) => n.id !== selected.id),
                      }
                    : graph
                }
                source={source}
                join={kind === "join"}
                link={form.link}
                change={(link) => setForm({ ...form, link })}
              />
            )}
            {kind === "output_dataset" && (
              <div className="flex flex-wrap gap-1 p-4">
                {source.schema?.map((c) => (
                  <span
                    key={c.name}
                    className="rounded-sm border bg-slate-50 px-2 py-1 font-mono text-[11px]"
                  >
                    {c.name} · {c.type}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t px-4 py-3">
          {(error || stale) && (
            <span className="mr-auto text-amber-800" role="alert">
              {stale ? "초안 내용이 바뀌었습니다. 다시 열어 주세요." : error}
            </span>
          )}
          <Button type="button" size="sm" variant="ghost" onClick={cancel}>
            취소
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!edit || stale}
            onClick={() => setPreview(!preview)}
          >
            {preview ? "설정으로 돌아가기" : "적용 전 미리보기"}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!edit || stale}
            onClick={() => {
              if (edit && apply(edit)) cancel();
              else setStale(true);
            }}
          >
            단계 적용
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

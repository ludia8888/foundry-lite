import { useCallback, useState } from "react";
import type { TrainedModelDescriptor } from "@foundry-lite/sdk";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import {
  Boxes,
  BrainCircuit,
  ChevronDown,
  Download,
  Search,
  Settings2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogTitle,
  DialogDescription,
  DialogContent,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ErrorState } from "@/components/shared/ErrorState";
import { LoadingState } from "@/components/shared/LoadingState";
import { useSafeQuery } from "../use-safe-query";

export function ReusablesMenu({ openModels }: { openModels: () => void }) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 rounded-[2px] border-[#AEB6C1] bg-white px-2.5 text-xs"
        >
          <Boxes className="size-3.5 text-slate-600" />
          재사용
          <ChevronDown className="size-3" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuItem className="text-xs" onSelect={openModels}>
          <BrainCircuit className="size-4 text-purple-600" />
          학습된 모델
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

interface ModelProps {
  branchName: string;
  imported: string[];
  usage: Readonly<Record<string, readonly string[]>>;
  onImport: (ref: string) => void;
  onRemove: (ref: string) => void;
  add: (model: TrainedModelDescriptor) => boolean;
  close: () => void;
}

export function TrainedModelLibrary(props: ModelProps) {
  const client = useFoundryLiteClient();
  const load = useCallback(() => client.pipelines.trainedModels(), [client]);
  const models = useSafeQuery(["pipelines", "trained-model-catalog"], load);
  const [query, setQuery] = useState("");
  const [importing, setImporting] = useState(false);
  const [failed, setFailed] = useState(false);
  const text = query.toLowerCase().trim();
  const visible = (models.data?.items ?? []).filter(
    (m) =>
      props.imported.includes(m.modelRef) !== importing &&
      [m.displayName, m.modelRef, m.branch, m.latestVersion].some((field) =>
        field.toLowerCase().includes(text),
      ),
  );
  function showImports(value: boolean) {
    setImporting(value);
    setQuery("");
    setFailed(false);
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) props.close();
      }}
    >
      <DialogContent
        className="flex max-h-[90vh] flex-col gap-0 overflow-hidden rounded-md p-0 sm:max-w-[min(780px,95vw)]"
        onKeyDown={(e) => e.stopPropagation()}
      >
        <DialogTitle className="flex items-center gap-2 border-b bg-slate-50 p-4 pr-12 text-sm">
          <BrainCircuit className="size-4 text-purple-700" />
          학습된 모델
          <span className="truncate text-xs font-normal text-slate-500">
            {props.branchName}
          </span>
        </DialogTitle>
        <DialogDescription className="px-4 pt-3 text-xs">
          가져온 모델을 이 파이프라인에 연결해 예측 결과를 새 열로 추가할 수
          있습니다. 가져오기와 제거는 현재 초안에 반영됩니다.
        </DialogDescription>
        <div className="mx-4 mt-3 rounded-sm border border-blue-200 bg-blue-50 p-3 text-xs leading-5 text-blue-950">
          배치 실행 시 모델 브랜치와 대체 브랜치에서 사용할 버전을 결정해
          고정합니다. 이 화면에서는 모델의 실행 설정을 확인할 수 있습니다.
        </div>
        <div className="flex flex-wrap items-center gap-2 p-4 pb-2">
          <label className="flex h-8 min-w-40 flex-1 items-center gap-2 rounded-sm border px-2">
            <Search className="size-3.5 text-slate-500" />
            <input
              className="w-full text-xs outline-none"
              type="search"
              aria-label="모델 검색"
              placeholder="이름, 브랜치 또는 버전으로 검색"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => showImports(!importing)}
          >
            <Download className="size-3.5" />
            {importing ? "가져온 모델 보기" : "모델 가져오기"}
          </Button>
        </div>
        <div
          className="mx-4 mb-3 min-h-44 overflow-auto rounded-sm border"
          role="region"
          aria-label={importing ? "사용 가능한 모델" : "가져온 모델"}
        >
          {models.isLoading ? (
            <LoadingState rowCount={2} />
          ) : models.error ? (
            <ErrorState
              error={models.error}
              onRetry={() => void models.reload()}
            />
          ) : !models.data?.available ? (
            <p className="p-6 text-xs">
              현재 환경에서는 모델을 사용할 수 없습니다.
            </p>
          ) : visible.length ? (
            visible.map((model) => {
              const used = props.usage[model.modelRef] ?? [];
              return (
                <div
                  key={model.modelRef + "@" + model.revision}
                  className="border-b p-3 text-xs last:border-0"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="mr-auto">
                      <div className="flex items-center gap-2 font-semibold">
                        <BrainCircuit className="size-4 text-purple-700" />
                        {model.displayName}
                      </div>
                      <div className="mt-1 break-all font-mono text-[11px] text-slate-600">
                        {model.modelRef} · {model.branch} ·{" "}
                        {model.latestVersion}
                      </div>
                    </div>
                    {importing ? (
                      <Button
                        size="sm"
                        onClick={() => {
                          props.onImport(model.modelRef);
                          showImports(false);
                        }}
                      >
                        초안에 가져오기
                      </Button>
                    ) : (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={used.length > 0}
                          title={
                            used.length
                              ? "사용 중인 단계 " + used.join(", ")
                              : "이 초안에서 제거"
                          }
                          onClick={() => props.onRemove(model.modelRef)}
                        >
                          {used.length
                            ? "사용 중 " + used.length + "개"
                            : "목록에서 제거"}
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => {
                            if (props.add(model)) props.close();
                            else setFailed(true);
                          }}
                        >
                          모델 단계 추가
                        </Button>
                      </>
                    )}
                  </div>
                  <details className="mt-3">
                    <summary className="cursor-pointer text-blue-700">
                      <Settings2 className="mr-1 inline size-3.5" />
                      입출력 열 및 실행 설정
                    </summary>
                    <dl className="mt-2 grid grid-cols-[80px_auto] gap-2 rounded-sm bg-slate-50 p-3 text-[11px]">
                      <dt>입력</dt>
                      <dd>
                        {model.inputSchema
                          .map((c) => c.name + " (" + c.type + ")")
                          .join(", ")}
                      </dd>
                      <dt>결과</dt>
                      <dd>
                        {model.outputSchema
                          .map((c) => c.name + " (" + c.type + ")")
                          .join(", ")}
                      </dd>
                      <dt>계산 자원</dt>
                      <dd>
                        CPU {model.resourceProfile.cpuCores} · 메모리{" "}
                        {model.resourceProfile.memoryMiB} MiB · GPU{" "}
                        {model.resourceProfile.gpuType}
                      </dd>
                      <dt>실행 모드</dt>
                      <dd>
                        {model.executionModes.join(", ")} ·{" "}
                        {model.previewSupported
                          ? "미리보기 가능"
                          : "미리보기 미지원"}
                      </dd>
                    </dl>
                  </details>
                </div>
              );
            })
          ) : (
            <p className="p-6 text-center text-xs text-slate-600">
              {text
                ? "검색 조건에 맞는 모델이 없습니다."
                : importing
                  ? "추가로 가져올 모델이 없습니다."
                  : "아직 가져온 모델이 없습니다. 모델 가져오기를 눌러 목록을 확인하세요."}
            </p>
          )}
        </div>
        <div className="flex items-center justify-end gap-2 border-t p-3 text-xs">
          {failed && (
            <span role="alert" className="mr-auto text-amber-700">
              이 초안에서 모델 단계를 추가할 수 없습니다. 모델 목록을 다시
              확인하세요.
            </span>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={props.close}
          >
            닫기
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

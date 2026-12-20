import type { Dataset } from "@foundry-lite/sdk";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import {
  CheckCircle2,
  CirclePlus,
  Download,
  LoaderCircle,
  Search,
  Table2,
  X,
} from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { ErrorState } from "@/components/shared/ErrorState";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import {
  datasetRef,
  prepareInputs,
  type DatasetInput,
} from "../pipeline-inputs";
import { PipelineInputDetail } from "./PipelineInputDetail";

interface AddInputsProps {
  datasets: readonly Dataset[];
  loading: boolean;
  error: unknown;
  reload: () => void;
  add: (inputs: readonly DatasetInput[]) => void;
}

function InputSelection({
  datasets,
  loading,
  error,
  reload,
  add,
  cancel,
}: AddInputsProps & { cancel: () => void }) {
  const client = useFoundryLiteClient();
  const [query, setQuery] = useState("");
  const [focus, setFocus] = useState<string | null>(null);
  const [ids, setIds] = useState<readonly string[]>([]);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const [refresh, setRefresh] = useState(0);
  const versions = useRef(new Map<string, string>());
  const request = useRef(0);
  const running = useRef(false);
  useLayoutEffect(
    () => () => {
      request.current += 1;
    },
    [],
  );
  const visible = datasets.filter((dataset) =>
    datasetRef(dataset).toLowerCase().includes(query.trim().toLowerCase()),
  );
  const selected = new Set(ids);
  const byId = new Map(datasets.map((d) => [d.id, d]));
  const current = visible.find((d) => d.id === focus) ?? visible[0];
  const queue = ids.flatMap((id) => byId.get(id) ?? []);
  const toggle = (id: string) => {
    setFailure(null);
    setIds((previous) =>
      previous.includes(id)
        ? previous.filter((value) => value !== id)
        : [...previous, id],
    );
  };
  const submit = async () => {
    if (
      !queue.length ||
      running.current ||
      error ||
      ids.length !== queue.length
    )
      return;
    const generation = ++request.current;
    const active = () => generation === request.current;
    running.current = true;
    setBusy(true);
    setFailure(null);
    const observed = new Map(versions.current);
    try {
      const inputs = await prepareInputs(
        queue,
        observed,
        (dataset) => client.datasets.inspect(dataset.namespace, dataset.name),
        active,
      );
      if (!active() || !inputs.length) return;
      add(inputs);
      cancel();
    } catch (problem) {
      if (active()) setFailure(problem);
    } finally {
      running.current = false;
      if (active()) setBusy(false);
    }
  };

  return (
    <>
      <div className="flex min-h-11 shrink-0 items-center gap-2 border-b px-4">
        <Download className="size-4" />
        <DialogTitle className="text-sm">데이터 추가</DialogTitle>
      </div>
      <div className="grid min-h-0 flex-1 grid-rows-[minmax(105px,1fr)_2fr_minmax(90px,1fr)] overflow-auto md:grid-cols-[26%_minmax(0,1fr)_25%] md:grid-rows-1">
        <section
          aria-label="데이터셋 찾기"
          className="flex min-h-0 min-w-0 flex-col border-r"
        >
          <label className="flex h-10 shrink-0 items-center gap-2 border-b px-3">
            <Search className="size-4 text-slate-500" />
            <input
              aria-label="데이터셋 검색"
              type="search"
              className="min-w-0 flex-1"
              placeholder="이름으로 검색"
              disabled={busy}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <div className="min-h-0 flex-1 overflow-auto">
            {error ? (
              <ErrorState error={error} onRetry={reload} />
            ) : loading ? (
              <p className="p-3">입력 목록을 불러오는 중…</p>
            ) : visible.length === 0 ? (
              <p className="p-3">조건에 맞는 데이터셋이 없습니다.</p>
            ) : (
              visible.map((dataset) => {
                const ref = datasetRef(dataset);
                const chosen = selected.has(dataset.id);
                return (
                  <div
                    key={dataset.id}
                    className={cn(
                      "flex h-9 items-center gap-1 px-2 hover:bg-slate-100",
                      dataset.id === current?.id && "bg-blue-50 text-blue-800",
                    )}
                  >
                    <button
                      className="flex min-w-0 flex-1 items-center gap-2"
                      type="button"
                      aria-label={ref + " 정보 보기"}
                      aria-pressed={dataset.id === current?.id}
                      disabled={busy}
                      onClick={() => setFocus(dataset.id)}
                    >
                      <Table2 className="size-3.5 shrink-0 text-slate-500" />
                      <span className="truncate" title={ref}>
                        {ref}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="rounded-sm p-1 text-primary hover:bg-blue-100"
                      aria-label={ref + (chosen ? " 선택 해제" : " 선택")}
                      aria-pressed={chosen}
                      disabled={busy}
                      onClick={() => {
                        setFocus(dataset.id);
                        toggle(dataset.id);
                      }}
                    >
                      {chosen ? (
                        <CheckCircle2 className="size-4" />
                      ) : (
                        <CirclePlus className="size-4" />
                      )}
                    </button>
                  </div>
                );
              })
            )}
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="m-2 h-7 shrink-0 text-xs"
            disabled={busy || !visible.length || !!error}
            onClick={() =>
              setIds([...new Set([...ids, ...visible.map((item) => item.id)])])
            }
          >
            <CirclePlus className="size-3" />
            검색 결과 모두 선택 ({visible.length})
          </Button>
        </section>
        {current && !error ? (
          <PipelineInputDetail
            key={current.id + ":" + refresh}
            dataset={current}
            onVerified={(input) =>
              versions.current.set(input.dataset.id, input.version.id)
            }
          />
        ) : (
          <div className="p-3 text-slate-500">
            입력을 선택해 내용을 확인하세요.
          </div>
        )}
        <section
          aria-label="선택한 데이터셋"
          className="flex min-h-0 min-w-0 flex-col border-l"
        >
          <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b px-3">
            <strong>추가할 입력 ({ids.length})</strong>
            <button
              type="button"
              className="text-primary disabled:opacity-40"
              disabled={busy || !ids.length}
              onClick={() => {
                setIds([]);
                setFailure(null);
              }}
            >
              전체 해제
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-auto">
            {!queue.length && (
              <p className="p-4 text-center text-muted-foreground">
                선택한 데이터셋이 없습니다.
              </p>
            )}
            {queue.map((dataset) => (
              <div
                key={dataset.id}
                className="flex h-9 items-center gap-1 border-b px-2"
              >
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-2 hover:underline"
                  disabled={busy}
                  onClick={() => {
                    setQuery("");
                    setFocus(dataset.id);
                  }}
                >
                  <Table2 className="size-3.5 shrink-0 text-teal-700" />
                  <span className="truncate" title={datasetRef(dataset)}>
                    {datasetRef(dataset)}
                  </span>
                </button>
                <button
                  type="button"
                  aria-label={datasetRef(dataset) + " 목록에서 제거"}
                  className="p-1"
                  disabled={busy}
                  onClick={() => toggle(dataset.id)}
                >
                  <X className="size-3.5" />
                </button>
              </div>
            ))}
            {queue.length !== ids.length && (
              <p className="p-3 text-amber-800">
                일부 데이터셋을 찾을 수 없습니다. 목록을 비우고 다시 선택하세요.
              </p>
            )}
          </div>
        </section>
      </div>
      {!!failure && (
        <div className="flex max-h-36 shrink-0 items-center gap-2 overflow-auto border-t p-2">
          <ErrorState className="flex-1" error={failure} />
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setRefresh((r) => r + 1);
              setFailure(null);
              reload();
            }}
          >
            정보 새로고침
          </Button>
        </div>
      )}
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-t px-3 py-2">
        <DialogDescription className="mr-auto max-w-lg text-[11px]">
          확인된 입력을 초안에 함께 추가합니다. 실행할 때는 당시 읽을 수 있는
          입력 버전을 사용합니다.
        </DialogDescription>
        <Button type="button" variant="outline" size="sm" onClick={cancel}>
          취소
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={
            busy || !queue.length || queue.length !== ids.length || !!error
          }
          onClick={() => void submit()}
        >
          {busy ? (
            <LoaderCircle className="size-4 animate-spin" />
          ) : (
            <Download className="size-4" />
          )}
          선택한 입력 추가 ({queue.length})
        </Button>
      </div>
    </>
  );
}

export function AddPipelineInputs(props: AddInputsProps) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 border-[#C5CBD3] bg-white px-2.5 text-[12px]"
        >
          <Download className="size-3.5" />
          데이터셋 추가
        </Button>
      </DialogTrigger>
      <DialogContent className="flex h-[min(78vh,620px)] max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden rounded-md p-0 text-xs sm:max-w-[min(1120px,94vw)]">
        {open && <InputSelection {...props} cancel={() => setOpen(false)} />}
      </DialogContent>
    </Dialog>
  );
}

import { useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  useFoundryLiteClient,
  useFoundryLiteQuery,
} from "@foundry-lite/sdk/react";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";
import { datasetRef } from "@/features/code/code-model";
import { parseSchemaColumns } from "@/features/datasets/dataset-schema";
import { DatasetBrowser } from "./DatasetBrowser";
import { QueryEditor } from "./QueryEditor";
import { SqlResults } from "./SqlResults";
import { useSqlRun } from "./use-sql-run";
import type { SqlDraft } from "./sql-model";
import "@/features/code/code.css";

type Props = {
  draft: SqlDraft;
  source: string;
  change: (update: Partial<SqlDraft>) => void;
  open?: (ref: string) => void;
  embedded?: boolean;
  sidebar?: ReactNode;
  hideBrowser?: boolean;
};

const narrow = window.matchMedia("(max-width: 820px)");
function onResize(update: () => void) {
  narrow.addEventListener("change", update);
  return () => narrow.removeEventListener("change", update);
}

export function SqlWorkspace({
  draft,
  source,
  change,
  open,
  embedded = false,
  sidebar,
  hideBrowser,
}: Props) {
  const client = useFoundryLiteClient();
  const compact = useSyncExternalStore(onResize, () => narrow.matches);
  const editor = useRef<HTMLTextAreaElement>(null);
  const run = useSqlRun(draft);
  const [selected, select] = useState(source);
  const catalog = useFoundryLiteQuery(["sql", "catalog"], () =>
    client.datasets.list(),
  );
  const datasets = catalog.error ? [] : (catalog.data ?? []);
  const dataset = datasets.find((d) => datasetRef(d) === selected);
  const version = draft.versions[selected];
  const details = useFoundryLiteQuery(
    ["sql", "schema", dataset?.id, version],
    async () => {
      if (!dataset) throw new Error("표를 선택하세요.");
      const inspected = await client.datasets.inspect(
        dataset.namespace,
        dataset.name,
        { version },
      );
      return { inspected, requested: version };
    },
    { enabled: !!dataset },
  );
  const detail = details.data;
  const data =
    detail &&
    !details.error &&
    detail.requested === version &&
    detail.inspected.dataset_id === dataset?.id &&
    detail.inspected.dataset === selected &&
    (!version || detail.inspected.version.id === version)
      ? detail.inspected
      : null;
  const columns = parseSchemaColumns(data?.schema ?? null);
  function insert(text: string, start?: number) {
    const input = editor.current;
    if (!input) return;
    input.setRangeText(
      text,
      start ?? input.selectionStart,
      input.selectionEnd,
      "end",
    );
    change({ sql: input.value });
    input.focus();
  }
  function pin(id: string) {
    const versions = { ...draft.versions };
    if (id) versions[selected] = id;
    else delete versions[selected];
    change({ versions });
  }
  const work = (
    <ResizablePanelGroup
      orientation={embedded && !compact ? "horizontal" : "vertical"}
    >
      <ResizablePanel minSize="24%" defaultSize={embedded ? "48%" : "47%"}>
        <QueryEditor
          editor={editor}
          draft={draft}
          change={change}
          run={run}
          datasets={datasets}
          columns={columns}
          insert={insert}
          embedded={embedded}
        />
      </ResizablePanel>
      <ResizableHandle withHandle />
      <ResizablePanel minSize="24%">
        <SqlResults run={run} draft={draft} change={change} />
      </ResizablePanel>
    </ResizablePanelGroup>
  );
  return (
    <div className="code-workspace flex h-full min-h-0 min-w-0 overflow-hidden bg-card">
      {!embedded && open && !hideBrowser && (
        <aside className="flex h-full w-[clamp(218px,20vw,320px)] shrink-0 flex-col border-r max-md:w-[168px]">
          <div className="min-h-0 flex-1">
            <DatasetBrowser
              datasets={datasets}
              selected={selected}
              select={select}
              open={open}
              insert={insert}
              data={data}
              error={catalog.error ?? (dataset ? details.error : null)}
              loading={catalog.isLoading || (!!dataset && details.isLoading)}
              reload={() => {
                void catalog.reload();
                if (dataset) void details.reload();
              }}
              pinned={!!version}
              pin={pin}
              atLimit={Object.keys(draft.versions).length >= 12}
            />
          </div>
          {sidebar}
        </aside>
      )}
      <div className="min-w-0 flex-1">{work}</div>
    </div>
  );
}

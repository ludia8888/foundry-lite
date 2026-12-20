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
import type { SqlPermissions } from "@foundry-lite/sdk";
import { useScreenQuery } from "@/lib/use-screen-query";
import { datasetRef } from "@/features/code/code-model";
import { parseSchemaColumns } from "@/features/datasets/dataset-schema";
import { DatasetBrowser } from "./DatasetBrowser";
import { QueryEditor } from "./QueryEditor";
import { SqlResults } from "./SqlResults";
import { useSqlRun } from "./use-sql-run";
import type { ConsolePreview } from "./ConsoleHistory";
import { scratch, type SqlDraft } from "./sql-model";
import { ObjectBrowser } from "./ObjectBrowser";
import { objectScratch, objectTable, queryTable } from "./object-sql-model";
import "@/features/code/code.css";

type Props = {
  draft: SqlDraft;
  source: string;
  change: (update: Partial<SqlDraft>) => void;
  open?: (ref: string, draft?: SqlDraft) => void;
  embedded?: boolean;
  preview?: ConsolePreview;
  permissions?: SqlPermissions;
  readOnly?: boolean;
  sidebar?: ReactNode;
  hideBrowser?: boolean;
  onInsert?: () => void;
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
  preview,
  permissions,
  readOnly = false,
  sidebar,
  hideBrowser,
  onInsert,
}: Props) {
  const client = useFoundryLiteClient();
  const compact = useSyncExternalStore(onResize, () => narrow.matches);
  const editor = useRef<HTMLTextAreaElement>(null);
  const rights = useScreenQuery(
    ["sql-permissions"],
    () => client.transforms.sqlPermissions(),
    { enabled: !embedded },
  );
  const objectMode = draft.mode === "object";
  const objectQuery = useScreenQuery(
    ["sql-object-catalog"],
    () => client.transforms.objectSqlCatalog(),
    { enabled: objectMode },
  );
  const objects =
    objectMode && !objectQuery.error
      ? (objectQuery.data ?? undefined)
      : undefined;
  const maxRows = objectMode
    ? objects
      ? 1000
      : 0
    : ((embedded ? permissions : rights.data)?.maxRows ?? 0);
  const run = useSqlRun(draft, maxRows, objects, preview?.append);
  const [selected, select] = useState(source);
  const current = objects
    ? (objectTable(objects.tables, selected) ??
      queryTable(objects.tables, draft.sql) ??
      objects.tables[0])
    : undefined;
  const catalog = useFoundryLiteQuery(
    ["sql", "catalog"],
    () => client.datasets.list(),
    { enabled: !objectMode },
  );
  const datasets = objectMode || catalog.error ? [] : (catalog.data ?? []);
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
    if (!input || readOnly) return;
    input.setRangeText(
      text,
      start ?? input.selectionStart,
      input.selectionEnd,
      "end",
    );
    change({ sql: input.value });
    onInsert?.();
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
          preview={preview}
          editor={editor}
          draft={draft}
          change={change}
          run={run}
          datasets={datasets}
          selectedObject={current}
          switchMode={
            open
              ? () => open("", objectMode ? scratch() : objectScratch())
              : undefined
          }
          refreshObjects={() => void objectQuery.reload()}
          columns={columns}
          insert={insert}
          readOnly={readOnly}
          maxRows={maxRows}
        />
      </ResizablePanel>
      <ResizableHandle withHandle />
      <ResizablePanel minSize="24%">
        <SqlResults
          explorer={!!preview}
          readOnly={readOnly}
          run={run}
          draft={draft}
          change={change}
        />
      </ResizablePanel>
    </ResizablePanelGroup>
  );
  return (
    <div className="code-workspace relative flex h-full min-h-0 min-w-0 overflow-hidden bg-card">
      {!embedded && open && !hideBrowser && (
        <>
          <button
            className="absolute inset-0 z-10 bg-black/20 md:hidden"
            aria-label="탐색기 닫기"
            onClick={onInsert}
          />
          <aside className="flex h-full w-[clamp(218px,20vw,320px)] shrink-0 flex-col border-r bg-card max-md:absolute max-md:inset-y-0 max-md:left-0 max-md:z-20 max-md:w-[min(90%,288px)] max-md:shadow-lg">
            <div className="min-h-0 flex-1">
              {objectMode ? (
                <ObjectBrowser
                  data={objects}
                  error={objectQuery.error}
                  loading={objectQuery.isLoading}
                  reload={() => void objectQuery.reload()}
                  current={current}
                  select={select}
                  open={open}
                  insert={insert}
                  readOnly={readOnly}
                />
              ) : (
                <DatasetBrowser
                  datasets={datasets}
                  selected={selected}
                  select={select}
                  open={open}
                  insert={insert}
                  data={data}
                  error={catalog.error ?? (dataset ? details.error : null)}
                  loading={
                    catalog.isLoading || (!!dataset && details.isLoading)
                  }
                  reload={() => {
                    void catalog.reload();
                    if (dataset) void details.reload();
                  }}
                  pinned={!!version}
                  pin={pin}
                  readOnly={readOnly}
                  atLimit={Object.keys(draft.versions).length >= 12}
                />
              )}
            </div>
            {sidebar}
          </aside>
        </>
      )}
      <div className="min-w-0 flex-1">{work}</div>
    </div>
  );
}

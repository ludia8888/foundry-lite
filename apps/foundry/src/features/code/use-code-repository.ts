import type {
  Dataset,
  TabularRow,
  TransformRunResult,
  TransformSchedulerTickResult,
  TransformSqlFile,
  TransformSqlPreviewRequest,
} from "@foundry-lite/sdk";
import {
  useFoundryLiteClient,
  useFoundryLiteMutation,
  useFoundryLiteQuery,
} from "@foundry-lite/sdk/react";
import { useMemo, useRef, useState } from "react";
import {
  definition,
  isDirty,
  previewRequest,
  toRegisteredTransform,
  type RegisteredTransform,
  type CodePanel,
  type CodeTab,
} from "./code-model";
import type { CodeTabs } from "./use-code-tabs";

const TRANSFORM_LIST_LIMIT = 200;
type StoredBuild = {
  tabId: string;
  run: TransformRunResult | null;
  revision: string;
  name: string;
};
type OutputPreview = {
  datasetRef: string;
  versionId: string;
  rows: TabularRow[];
};
import type { ReviewWorkspace } from "./use-review-workspace";
export function useCodeRepository(tabs: CodeTabs, repo: ReviewWorkspace) {
  const branch = repo.branch;
  const isBranch = !!repo.branchId;
  const client = useFoundryLiteClient();
  const [panel, setPanel] = useState<CodePanel | null>(null);
  const [sampleRows, setSampleRows] = useState(100);
  const [outputPreview, setOutputPreview] = useState<OutputPreview | null>(
    null,
  );
  const [phase, setPhase] = useState<
    "idle" | "registering" | "running" | "failed" | "succeeded" | "saved"
  >("idle");
  const [owner, setOwner] = useState("");
  const [previewOwner, setPreviewOwner] = useState("");
  const [reloadError, setReloadError] = useState<unknown>(null);
  const activeWrite = useRef(false);
  const transformsQuery = useFoundryLiteQuery(
    ["code", "transforms", "due"],
    () => client.transforms.previewDue({ maxRuns: TRANSFORM_LIST_LIMIT }),
    { enabled: !isBranch },
  );

  const datasetsQuery = useFoundryLiteQuery(["code", "datasets"], () =>
    client.datasets.list(),
  );

  const schedulerTick = useFoundryLiteMutation<
    TransformSchedulerTickResult,
    undefined
  >(
    async () => {
      if (isBranch) throw new Error("스케줄러는 main에서 실행하세요.");
      return client.transforms.tick({ maxRuns: TRANSFORM_LIST_LIMIT });
    },
    {
      onSuccess: () => {
        void transformsQuery.reload();
        void datasetsQuery.reload();
      },
    },
  );

  const registeredTransforms = useMemo<RegisteredTransform[]>(() => {
    if (isBranch)
      return (
        repo.details?.files.map((f) => ({
          apiName: f.apiName,
          transformId: f.apiName,
          outputDatasetRef: f.outputDatasetRef,
          mode: "sql",
          reason: "",
          due: false,
          activeRunId: null,
          lastSuccessfulRunId: null,
        })) ?? []
      );
    const due = transformsQuery.data?.due ?? [];
    const skipped = transformsQuery.data?.skipped ?? [];
    const decisions = [...due, ...skipped];
    const byApiName = new Map<string, RegisteredTransform>();
    for (const decision of decisions) {
      byApiName.set(decision.apiName, toRegisteredTransform(decision));
    }
    return [...byApiName.values()].sort((a, b) =>
      a.apiName.localeCompare(b.apiName),
    );
  }, [transformsQuery.data, isBranch, repo.details]);

  const datasets = useMemo<Dataset[]>(
    () => datasetsQuery.data ?? [],
    [datasetsQuery.data],
  );

  function refresh() {
    if (isBranch) void repo.reload();
    else void transformsQuery.reload();
    void datasetsQuery.reload();
  }
  const preview = useFoundryLiteMutation(
    async ({
      id,
      payload,
    }: {
      id: string;
      payload: TransformSqlPreviewRequest;
    }) => {
      const page = await client.transforms.previewSql(payload);
      return { id, page, signature: JSON.stringify(payload) };
    },
    { lockKey: ({ id }) => "preview:" + id },
  );
  function previewDraft() {
    if (preview.isRunning) return;
    setPanel("preview");
    setPreviewOwner(tabs.current.id);
    void preview.execute({
      id: tabs.current.id,
      payload: previewRequest(tabs.current, sampleRows),
    });
  }
  const save = useFoundryLiteMutation(
    async ({
      tab,
      build,
    }: {
      tab: CodeTab;
      build: boolean;
    }): Promise<StoredBuild> => {
      if (isBranch) throw new Error("브랜치 편집은 커밋으로 저장하세요.");
      const payload = definition(tab);
      let revision = tab.file?.revision;
      if (!revision || isDirty(tab)) {
        setPhase("registering");
        const registered = await client.transforms.registerSql(payload);
        revision = registered.revision;
        const source: TransformSqlFile = {
          apiName: registered.api_name,
          sql: payload.sql,
          inputs: registered.inputs,
          checks: registered.checks,
          outputDatasetRef: registered.output_dataset_ref,
          mode: registered.mode,
          transformId: registered.id,
          revision,
          currentRevision: revision,
          runId: null,
          history: tab.file?.history ?? [],
        };
        tabs.acceptFile(tab.id, source);
      }
      if (!build)
        return { tabId: tab.id, run: null, revision, name: payload.apiName };
      setPhase("running");
      const run = await client.transforms.run(payload.apiName, revision);
      return { tabId: tab.id, run, revision, name: payload.apiName };
    },
    {
      lockKey: ({ tab }) => "sql:" + tab.draft.apiName,
      onSuccess: (result) => setPhase(result.run ? "succeeded" : "saved"),
      onError: () => setPhase("failed"),
    },
  );
  const seen = repo.details?.files.find(
    (f) => f.apiName === tabs.current.draft.apiName.trim(),
  );
  const stale =
    isBranch &&
    (seen?.revision !== tabs.current.file?.revision ||
      (!!tabs.current.file && seen?.apiName !== tabs.current.file.apiName));
  async function persist(build: boolean) {
    const tab = tabs.current;
    if (tab.file?.runId || activeWrite.current || tabs.readonly || repo.busy)
      return;
    if (isBranch) {
      if (!branch || !repo.details?.canEdit || stale) return;
      if (build) {
        repo.check(branch);
        return;
      }
      repo.prompt({
        kind: "commit",
        tab,
        branch,
        saved: async (commitId) => {
          const next = await client.code.getFile(
            branch.id,
            tab.draft.apiName.trim(),
            commitId,
          );
          tabs.acceptFile(tab.id, next);
        },
      });
      return;
    }
    activeWrite.current = true;
    setOutputPreview(null);
    setPanel("build");
    setReloadError(null);
    setOwner(tab.id);
    try {
      const result = await save.execute({ tab, build });
      refresh();
      if (result?.run) {
        try {
          const next = await client.transforms.getSqlFile(result.name);
          if (next.revision === result.revision)
            tabs.patch(tab.id, { file: next });
        } catch (error) {
          setReloadError(error);
        }
      }
    } finally {
      activeWrite.current = false;
    }
  }
  const loadOutputPreview = useFoundryLiteMutation(
    async (run: TransformRunResult) => {
      const [namespace, ...rest] = run.dataset_ref.split(".");
      const rows = await client.datasets.preview(namespace, rest.join("."), {
        version: run.version_id,
        limit: 20,
      });
      return { datasetRef: run.dataset_ref, versionId: run.version_id, rows };
    },
    {
      lockKey: (r) => "code:preview:" + r.version_id,
      onSuccess: setOutputPreview,
    },
  );
  const visible = owner === tabs.current.id;
  const run =
    visible && phase === "succeeded" ? (save.result?.run ?? null) : null;
  const submit = {
    phase: visible ? phase : ("idle" as const),
    run,
    requestId: visible ? save.requestId : null,
    error: visible && phase === "failed" ? save.error : null,
    isRunning: save.isRunning || repo.busy,
    revision:
      visible && ["succeeded", "saved"].includes(phase)
        ? save.result?.revision
        : null,
  };
  return {
    transformsQuery,
    repo,
    stale,
    datasetsQuery,
    registeredTransforms,
    datasets,
    submit,
    schedulerTick,
    refresh,
    loadOutputPreview,
    outputPreview:
      run?.version_id === outputPreview?.versionId ? outputPreview : null,
    preview,
    previewOwner,
    previewDraft,
    panel,
    setPanel,
    sampleRows,
    setSampleRows,
    persist,
    reloadError,
  };
}
export type CodeRepositoryState = ReturnType<typeof useCodeRepository>;

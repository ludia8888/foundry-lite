import {
  createRequestId,
  normalizeFoundryLiteError,
  retryWithBackoff,
  FoundryLiteApiError,
  type WorkshopViewOptions,
  type FoundryLiteGeneratedClient,
  type WorkshopModule,
  type WorkshopPreferences,
} from "@foundry-lite/sdk";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { shareRead } from "./workshop-reads";

import {
  WORKSHOP_APP_RESOURCE_TYPE,
  WORKSHOP_APP_SOURCE_REF,
  WORKSHOP_APP_SOURCE_SURFACE,
  createEmptyAppDefinition,
  migrateAppDefinition,
  replaceAppPage,
  resourceMetadataForAppDefinition,
  type AppDefinition,
} from "./app-model";

export type ModuleEdit =
  | { kind: "save"; publish: boolean; description: string }
  | { kind: "publish" | "restore"; version: number }
  | { kind: "describe"; version: number; description: string }
  | { kind: "settings"; preferences: WorkshopPreferences };

type ChangeRequest = {
  change: ModuleEdit;
  module: WorkshopModule;
  document: AppDefinition;
  generation: number;
  idempotencyKey: string;
  acknowledged: boolean;
};

async function submit(
  client: FoundryLiteGeneratedClient,
  request: ChangeRequest,
) {
  const { module, change, document, idempotencyKey } = request;
  const { sourceRef, projectId } = module;
  const options = { idempotencyKey };
  const base = { expectedRevision: module.revision };
  switch (change.kind) {
    case "save": {
      const definition = replaceAppPage(document, document.page);
      const description = change.description.trim();
      if (change.publish) {
        await client.resources.items.register(
          {
            resourceType: WORKSHOP_APP_RESOURCE_TYPE,
            sourceSurface: WORKSHOP_APP_SOURCE_SURFACE,
            sourceRef,
            projectId,
            displayName: definition.name,
            metadata: resourceMetadataForAppDefinition(definition),
            operationsPath:
              sourceRef === WORKSHOP_APP_SOURCE_REF
                ? "/workshop"
                : "/workshop/" + sourceRef,
            workshopPublication: { ...base, description },
          },
          options,
        );
      } else {
        await client.workshop.save(
          sourceRef,
          { ...base, projectId, description, definition },
          options,
        );
      }
      break;
    }
    case "publish":
      await client.workshop.publish(sourceRef, change.version, base, options);
      break;
    case "restore":
      await client.workshop.restore(sourceRef, change.version, base, options);
      break;
    case "describe":
      await client.workshop.describe(
        sourceRef,
        change.version,
        { ...base, description: change.description.trim() },
        options,
      );
      break;
    case "settings":
      await client.workshop.configure(
        sourceRef,
        { ...base, ...change.preferences },
        options,
      );
      break;
  }
}

export function readDefinition(data: WorkshopModule): AppDefinition {
  if (!data.headVersion && !data.definition) return createEmptyAppDefinition();
  const layout = migrateAppDefinition(data.definition);
  if (!layout) throw new Error("저장한 버전의 화면을 읽을 수 없습니다.");
  return layout;
}

export type WorkshopEditor = ReturnType<typeof useWorkshopModule>;

export function useWorkshopModule(sourceRef: string, published: boolean) {
  const client = useFoundryLiteClient();
  const [record, setRecord] = useState<WorkshopModule | null>(null);
  const [definition, setDefinition] = useState<AppDefinition>(
    createEmptyAppDefinition,
  );
  const [dirty, setDirty] = useState(false);
  const [selection, setSelection] = useState<string | null>(null);
  const [error, setError] = useState<FoundryLiteApiError | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [pending, setPending] = useState<ChangeRequest | null>(null);
  const [conflict, setConflict] = useState(false);
  const [notice, setNotice] = useState("");
  const serial = useRef(0);
  const changes = useRef(0);
  const locked = useRef(false);
  const editable = Boolean(record?.canEdit && !published);

  const accept = useCallback((next: WorkshopModule, keep: boolean) => {
    const clean = readDefinition(next);
    setRecord(next);
    if (!keep || !next.canEdit) {
      setDefinition(clean);
      setDirty(false);
      setSelection(clean.page.sections[0]?.id ?? null);
    } else {
      setDefinition((local) => ({
        ...local,
        version: clean.version,
        savedAt: clean.savedAt,
      }));
    }
  }, []);

  const closeForLostAccess = useCallback((failure: FoundryLiteApiError) => {
    if (failure.status !== 403 && failure.status !== 401) return false;
    setError(failure);
    setRecord(null);
    setPending(null);
    setConflict(false);
    setDefinition(createEmptyAppDefinition());
    setSelection(null);
    setDirty(false);
    return true;
  }, []);

  const readVersion = useCallback(
    async (options: WorkshopViewOptions) => {
      const ticket = serial.current;
      try {
        const data = await client.workshop.get(sourceRef, options);
        if (!data.canEdit)
          throw new FoundryLiteApiError(
            403,
            "PERMISSION_DENIED",
            "버전 기록을 보려면 편집 권한이 필요합니다.",
            {},
            null,
            false,
          );
        return data;
      } catch (reason) {
        if (ticket === serial.current)
          closeForLostAccess(normalizeFoundryLiteError(reason));
        throw reason;
      }
    },
    [client, sourceRef, closeForLostAccess],
  );

  const current = useMemo(
    () =>
      shareRead(() =>
        retryWithBackoff(() => client.workshop.get(sourceRef, { published })),
      ),
    [client, sourceRef, published],
  );
  const load = useCallback(async () => {
    if (locked.current) return;
    const ticket = ++serial.current;
    setLoading(true);
    setError(null);
    try {
      const data = await current();
      if (ticket !== serial.current) return;
      accept(data, false);
      setPending(null);
      setConflict(false);
      setNotice("");
    } catch (reason) {
      if (ticket !== serial.current) return;
      setRecord(null);
      setError(normalizeFoundryLiteError(reason));
    } finally {
      if (ticket === serial.current) setLoading(false);
    }
  }, [accept, current]);

  useEffect(() => {
    void load();
    return () => {
      serial.current += 1;
    };
  }, [load]);

  useEffect(() => {
    if (!editable || !(dirty || saving || pending)) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, editable, pending, saving]);

  const edit = useCallback((next: AppDefinition) => {
    changes.current += 1;
    setDefinition(next);
    setDirty(true);
    setNotice("");
  }, []);

  const run = async (request: ChangeRequest) => {
    if (!editable || locked.current || loading) return false;
    locked.current = true;
    const ticket = ++serial.current;
    setSaving(true);
    setError(null);
    setNotice("");
    try {
      if (!request.acknowledged) {
        await submit(client, request);
        request.acknowledged = true;
      }
      const data = await client.workshop.get(sourceRef);
      if (ticket !== serial.current) return false;
      const updatedHead =
        request.change.kind === "save" || request.change.kind === "restore";
      const keepLocal =
        changes.current !== request.generation || (dirty && !updatedHead);
      const overtaken =
        keepLocal && data.revision > request.module.revision + 1;
      if (overtaken && data.canEdit) {
        setConflict(true);
      } else {
        accept(data, keepLocal);
        setNotice(savedNotice(request.change, data));
      }
      setPending(null);
      return true;
    } catch (reason) {
      if (ticket !== serial.current) return false;
      const failure = normalizeFoundryLiteError(reason);
      setError(failure);
      if (!closeForLostAccess(failure)) {
        const stale =
          failure.code === "CONFLICT" &&
          failure.details.currentRevision !== undefined;
        setConflict(stale);
        const retry =
          !stale &&
          (request.acknowledged ||
            failure.retryable ||
            failure.status >= 500 ||
            failure.status === 0);
        setPending(retry ? request : null);
      }
      return false;
    } finally {
      locked.current = false;
      if (ticket === serial.current) setSaving(false);
    }
  };

  const send = (change: ModuleEdit) => {
    if (!record || pending || conflict || (dirty && change.kind === "restore"))
      return Promise.resolve(false);
    return run({
      change,
      module: record,
      document: definition,
      generation: changes.current,
      idempotencyKey: createRequestId("workshop-" + change.kind),
      acknowledged: false,
    });
  };

  return {
    readVersion,
    sourceRef,
    record,
    definition,
    selection,
    setSelection,
    edit,
    load,
    send,
    dirty,
    editable,
    saving,
    loading,
    pending,
    error,
    notice,
    conflict,
    retry: () => (pending ? run(pending) : Promise.resolve(false)),
    blocked: Boolean(saving || loading || conflict || pending),
  };
}

function savedNotice(change: ModuleEdit, data: WorkshopModule) {
  switch (change.kind) {
    case "settings":
      return "버전 설정을 저장했습니다.";
    case "describe":
      return "버전 설명을 저장했습니다.";
    case "publish":
      return "버전 " + change.version + "을 게시했습니다.";
    case "restore":
      return "버전 " + change.version + "을 새 버전으로 복원했습니다.";
    case "save":
      return data.headVersion === data.publishedVersion
        ? "변경사항 게시됨"
        : "초안을 저장했습니다.";
  }
}

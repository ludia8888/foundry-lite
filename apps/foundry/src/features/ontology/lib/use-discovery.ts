import type {
  OntologyCatalog,
  OntologyCatalogObject,
  OntologyDiscoveryReceipt,
  OntologyDiscoveryRequest,
  OntologyGroupRequest,
  OntologyTypeGroup,
} from "@foundry-lite/sdk";
import { idempotencyKey, normalizeFoundryLiteError } from "@foundry-lite/sdk";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useScreenQuery } from "@/lib/use-screen-query";

export type DiscoveryModel = ReturnType<typeof useDiscovery>;
type Editor =
  | { type: "settings" }
  | { type: "group"; group?: OntologyTypeGroup; initial?: string }
  | { type: "membership"; object: string };
type Write = (options: {
  idempotencyKey: string;
}) => Promise<OntologyDiscoveryReceipt>;

export function isDiscoverable(object: OntologyCatalogObject) {
  return (
    object.config.isSystem !== true &&
    !object.displayName.startsWith("[LOG]") &&
    !object.apiName.startsWith("[LOG]")
  );
}

export function useDiscovery(
  catalog: OntologyCatalog | null,
  selected: OntologyCatalogObject | undefined,
) {
  const client = useFoundryLiteClient();
  const version = catalog?.ontologyVersionId;
  const selectable = useMemo(
    () =>
      new Set(
        catalog?.objectTypes.filter(isDiscoverable).map((t) => t.apiName),
      ),
    [catalog],
  );
  const query = useScreenQuery(
    ["ontology-discover", version],
    () => client.ontology.discover(),
    { enabled: !!version },
  );
  const home = query.data?.ontologyVersionId === version ? query.data : null;
  const [editor, edit] = useState<Editor | null>(null);
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [warning, warn] = useState<string | null>(null);
  const lastSeen = useRef<string | null>(null);
  const retry = useRef<{ body: string; key: string } | null>(null);
  const activeVersion = useRef(version);
  activeVersion.current = version;

  function show(next: Editor | null) {
    if (pending.current) return;
    warn(null);
    edit(next);
  }

  async function commit(command: unknown, write: Write, automatic = false) {
    if (pending.current || !home || activeVersion.current !== version) return;
    pending.current = true;
    setBusy(true);
    warn(null);
    const body = JSON.stringify(command);
    const key =
      !automatic && retry.current?.body === body
        ? retry.current.key
        : idempotencyKey("discover", "save");
    if (!automatic) retry.current = { body, key };
    try {
      const result = await write({ idempotencyKey: key });
      if (activeVersion.current !== version) return;
      if (!automatic) retry.current = null;
      await query.reload();
      return result;
    } catch (error) {
      if (activeVersion.current !== version) return;
      const problem = normalizeFoundryLiteError(error);
      if (automatic) {
        toast.error("최근 본 객체 목록을 갱신하지 못했습니다.");
        return;
      }
      let message =
        "저장 완료를 확인할 수 없습니다. 같은 내용으로 다시 시도할 수 있습니다.";
      if (problem.status === 409)
        message =
          "이미 사용 중인 이름이거나 저장된 버전이 바뀌었습니다. 이름을 확인하거나 창을 닫고 최신 내용을 다시 여세요.";
      if (problem.status === 403 || problem.status === 404)
        message =
          "리소스나 권한이 변경되었습니다. 현재 접근할 수 있는 목록을 확인하세요.";
      if (problem.status === 400 || problem.status === 422)
        message = "이름과 항목 수 또는 선택한 객체를 확인하세요.";
      if (editor) warn(message);
      else toast.error(message);
      if (
        problem.status === 409 ||
        problem.status === 403 ||
        problem.status === 404
      ) {
        retry.current = null;
        await query.reload();
      }
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  function save(change: OntologyDiscoveryRequest) {
    return commit(
      change,
      (opts) => client.ontology.saveDiscovery(change, opts),
      change.operation === "view",
    );
  }
  function group(payload: OntologyGroupRequest, id?: string) {
    return commit({ id, payload }, (opts) =>
      id
        ? client.ontology.updateTypeGroup(id, payload, opts)
        : client.ontology.createTypeGroup(payload, opts),
    );
  }
  const viewed = selected && isDiscoverable(selected) ? selected.apiName : null;
  useEffect(() => {
    if (!viewed) {
      lastSeen.current = null;
      return;
    }
    const tag = version + "/" + viewed;
    if (!home || busy || editor || lastSeen.current === tag) return;
    lastSeen.current = tag;
    void save({ operation: "view", objectType: viewed });
  });
  return {
    home,
    selectable,
    busy,
    editor,
    show,
    warning,
    save,
    group,
    error: query.error,
    stale: !!query.data && !home,
    loading: query.isLoading,
    refresh: query.reload,
    refreshing: query.isRefreshing,
  };
}

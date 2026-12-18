import {
  useFoundryLiteClient,
  type FoundryLiteOntologyObjectView as View,
} from "@foundry-lite/sdk/react";
import { useRef } from "react";
import { useLocation } from "react-router";
import { useScreenQuery } from "@/lib/use-screen-query";
import { idFilter } from "../lib/exploration-filters";

export function useOpenExploration(
  params: URLSearchParams,
  views: Record<string, View>,
  dataVersion: number,
) {
  const client = useFoundryLiteClient();
  const location = useLocation();
  const id = params.get("exploration");
  const raw = params.get("version");
  const version = raw === null ? undefined : Number(raw);
  const requested = id !== null || raw !== null;
  const invalid =
    requested &&
    (!id ||
      !!location.hash ||
      params.getAll("exploration").length !== 1 ||
      params.getAll("version").length > 1 ||
      Array.from(params.keys()).some(
        (key) => !["exploration", "version"].includes(key),
      ) ||
      (raw !== null &&
        (!/^[1-9]\d{0,9}$/.test(raw) || Number(raw) > 2147483647)));
  const ready = Object.keys(views).length > 0;
  // Refresh the rows and check current grants without replacing an in-progress edit.
  const opened = useRef<{ key: string; version: number } | null>(null);
  const routeKey = JSON.stringify([location.key, id, version]);
  const query = useScreenQuery(
    ["open-exploration", id, version, location.key, dataVersion],
    async () => {
      if (!id || invalid) throw new Error("정확한 탐색 링크를 확인하세요.");
      const pinned =
        opened.current?.key === routeKey ? opened.current.version : version;
      const file = await client.explorations.get(id, { version: pinned });
      const view = views[file.exploration.objectType];
      if (
        !view ||
        id !== file.exploration.id ||
        (pinned !== undefined && file.version !== pinned)
      )
        throw new Error("저장된 버전을 확인할 수 없습니다.");
      const fixed = file.exploration.kind === "list";
      const { layout, objectIds } = file.document;
      if (fixed !== Array.isArray(objectIds) || fixed === !!layout)
        throw new Error("저장된 범위를 확인할 수 없습니다.");
      return {
        file,
        scope: fixed ? idFilter(view, objectIds ?? []) : undefined,
      };
    },
    {
      enabled: ready && requested && !invalid,
      onSuccess: ({ file }) => {
        opened.current = { key: routeKey, version: file.version };
      },
    },
  );
  return {
    requested,
    invalid,
    version,
    query,
    file: query.data?.file,
    scope: query.data?.scope,
  };
}

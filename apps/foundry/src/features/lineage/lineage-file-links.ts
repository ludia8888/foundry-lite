import type { ResourceBrowserSnapshot } from "@foundry-lite/sdk";
import { emptyView, unique } from "./graph-tools";
import { datasetNodeId, type LineageGraphModel } from "./lineage-model";
export const fileRoute = (rid: string) =>
  "/lineage?graphRid=" + encodeURIComponent(rid);

type Target =
  | { kind: "file"; rid: string }
  | { kind: "nodes"; href: string; count: number }
  | { kind: "error"; message: string };
function fromLocation(value: string) {
  if (!value.startsWith("/") && !/^https?:/i.test(value)) return value;
  try {
    const url = new URL(value, location.origin);
    if (url.origin !== location.origin) return "";
    if (url.pathname === "/lineage")
      return url.searchParams.get("graphRid") ?? "";
    if (url.pathname === "/projects")
      return (
        url.searchParams.get("rid") ?? url.searchParams.get("lookup") ?? ""
      );
    if (url.pathname === "/datasets") return url.searchParams.get("ref") ?? "";
  } catch {
    return "";
  }
  return "";
}
export function clipboardTarget(
  input: string,
  library: ResourceBrowserSnapshot,
  model: LineageGraphModel,
  branch: string,
): Target {
  const tokens = unique(
    input
      .split(/[,\r\n]/)
      .map((k) => k.trim())
      .filter(Boolean)
      .map(fromLocation),
  );
  const failure: Target = {
    kind: "error",
    message:
      "현재 열 수 있는 그래프 한 개 또는 데이터셋만 입력해 주세요. 외부 주소는 열 수 없습니다.",
  };
  if (!tokens.length || tokens.includes("")) return failure;
  const byRid = new Map(
    library.items.filter((r) => r.status === "active").map((r) => [r.rid, r]),
  );
  const first = byRid.get(tokens[0]);
  if (first?.resourceType === "data_lineage" && tokens.length === 1)
    return { kind: "file", rid: first.rid };
  const lookup = new Map<string, string>();
  for (const node of model.nodes) {
    if (node.kind !== "dataset") continue;
    lookup.set(node.id, node.id);
    if (node.datasetId) lookup.set(node.datasetId, node.id);
    if (node.datasetRef) lookup.set(node.datasetRef, node.id);
  }
  const ids: string[] = [];
  for (const token of tokens) {
    const resource = byRid.get(token);
    const id =
      resource?.resourceType === "dataset"
        ? lookup.get(datasetNodeId(resource.sourceRef))
        : lookup.get(token);
    if (!id) return failure;
    ids.push(id);
  }
  const state = { ...emptyView(), ids: unique(ids) };
  const hash = "#graph=" + encodeURIComponent(JSON.stringify(state));
  if (hash.length > 18000 || state.ids.length > 1000)
    return {
      kind: "error",
      message: "한 번에 여는 데이터셋 수를 줄여 주세요.",
    };
  const query =
    branch === "main" ? "" : "?branch=" + encodeURIComponent(branch);
  return {
    kind: "nodes",
    count: state.ids.length,
    href: "/lineage" + query + hash,
  };
}

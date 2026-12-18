import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import { useScreenQuery } from "@/lib/use-screen-query";

export function useLineageGraphSource(branch: string, versionId?: string) {
  const client = useFoundryLiteClient();
  return useScreenQuery(["lineage", "graph", branch, versionId], () =>
    client.operations.lineage.graph({ branch, versionId }),
  );
}

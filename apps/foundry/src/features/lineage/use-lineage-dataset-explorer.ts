import {
  foundryLiteDatasetExplorerView,
  useFoundryLiteClient,
  type FoundryLiteDatasetExplorerData,
  type FoundryLiteDatasetExplorerState,
} from "@foundry-lite/sdk/react";
import { createDatasetExplorerRecipe } from "@foundry-lite/sdk/screen-recipes";
import { useCallback, useMemo } from "react";

import { useLineageQuery } from "@/features/lineage/use-lineage-query";

interface LineageDatasetExplorerSelection {
  namespace: string | null;
  name: string | null;
  previewLimit: number;
  version?: string;
  includePreview: boolean;
  includeHealth: boolean;
}

/** Only fetch the selected dock, pinned to the exact graph head. Health is dataset-wide. */
export function useLineageDatasetExplorer(
  selection: LineageDatasetExplorerSelection,
): FoundryLiteDatasetExplorerState {
  const client = useFoundryLiteClient();
  const recipe = useMemo(() => createDatasetExplorerRecipe(client), [client]);
  const {
    namespace,
    name,
    previewLimit,
    version,
    includePreview,
    includeHealth,
  } = selection;

  const load =
    useCallback(async (): Promise<FoundryLiteDatasetExplorerData> => {
      if (!namespace || !name || !version)
        throw new Error("데이터셋 버전이 필요합니다.");
      const selected = { namespace, name, previewLimit, version };
      const [inspection, previewRows, qualitySummary] = await Promise.all([
        includePreview ? recipe.inspect(selected) : null,
        includePreview ? recipe.preview(selected) : [],
        includeHealth ? recipe.qualitySummary(selected) : null,
      ]);
      return {
        datasets: [],
        versions: [],
        lineage: [],
        inspection,
        previewRows,
        qualitySummary,
      };
    }, [
      recipe,
      namespace,
      name,
      version,
      previewLimit,
      includePreview,
      includeHealth,
    ]);

  const query = useLineageQuery<FoundryLiteDatasetExplorerData>(
    [
      "lineage",
      "dataset-explorer",
      namespace,
      name,
      version,
      previewLimit,
      includePreview,
      includeHealth,
    ],
    load,
    {
      enabled: !!(
        namespace &&
        name &&
        version &&
        (includePreview || includeHealth)
      ),
    },
  );
  const view = useMemo(
    () =>
      foundryLiteDatasetExplorerView(query.data, {
        namespace,
        name,
        previewLimit,
        version,
      }),
    [query.data, namespace, name, previewLimit, version],
  );
  return { ...query, ...view };
}

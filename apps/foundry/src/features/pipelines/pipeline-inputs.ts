import type {
  Dataset,
  DatasetInspectionPayload,
  PipelineSchemaColumn,
} from "@foundry-lite/sdk";

export type DatasetInput = {
  dataset: Dataset;
  fields: PipelineSchemaColumn[];
  version: DatasetInspectionPayload["version"];
};

export function datasetRef(dataset: Dataset) {
  return dataset.namespace + "." + dataset.name;
}

function validField(value: unknown): value is PipelineSchemaColumn {
  return (
    typeof value === "object" &&
    value !== null &&
    "name" in value &&
    typeof value.name === "string" &&
    value.name.length > 0 &&
    "type" in value &&
    typeof value.type === "string" &&
    value.type.length > 0
  );
}

export function verifyInput(
  dataset: Dataset,
  inspection: DatasetInspectionPayload,
): DatasetInput {
  const { columns } = inspection.schema;
  if (
    inspection.dataset_id !== dataset.id ||
    inspection.version.dataset_id !== dataset.id ||
    !inspection.version.id ||
    inspection.dataset !== datasetRef(dataset) ||
    !Array.isArray(columns) ||
    !columns.length ||
    !columns.every(validField)
  ) {
    throw new Error(
      "입력의 버전과 열 정보를 확인할 수 없습니다. 데이터셋을 다시 선택해 주세요.",
    );
  }
  const fields = columns.map(({ name, type, nullable }) => ({
    name,
    type,
    nullable,
  }));
  return { dataset, version: inspection.version, fields };
}

export async function prepareInputs(
  selected: readonly Dataset[],
  observed: ReadonlyMap<string, string>,
  inspect: (dataset: Dataset) => Promise<DatasetInspectionPayload>,
  isActive: () => boolean,
) {
  const ready: DatasetInput[] = [];
  const unique = new Map(selected.map((dataset) => [dataset.id, dataset]));
  for (const dataset of unique.values()) {
    if (!isActive()) return [];
    const input = verifyInput(dataset, await inspect(dataset));
    const expected = observed.get(dataset.id);
    if (expected && expected !== input.version.id) {
      throw new Error(
        datasetRef(dataset) +
          "의 버전이 바뀌었습니다. 최신 정보를 확인한 뒤 다시 추가해 주세요.",
      );
    }
    ready.push(input);
  }
  return isActive() ? ready : [];
}

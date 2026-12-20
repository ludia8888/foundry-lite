import type { Dataset } from "@foundry-lite/sdk";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import { Columns3, Info, Table2 } from "lucide-react";
import { useState } from "react";
import { ErrorState } from "@/components/shared/ErrorState";
import { useScreenQuery } from "@/lib/use-screen-query";
import { cn } from "@/lib/utils";
import { datasetRef, verifyInput, type DatasetInput } from "../pipeline-inputs";
import { displayCell } from "../pipeline-preview-model";
import { readCell } from "../preview-table-model";

type Tab = "about" | "fields" | "sample";
const tabs = [
  { name: "about", label: "기본 정보", icon: Info },
  { name: "fields", label: "열", icon: Columns3 },
  { name: "sample", label: "미리보기", icon: Table2 },
] as const;

function InputRows({ input }: { input: DatasetInput }) {
  const client = useFoundryLiteClient();
  const { dataset, version, fields } = input;
  const sample = useScreenQuery(
    ["pipeline-input-rows", dataset.id, version.id],
    () =>
      client.datasets.preview(dataset.namespace, dataset.name, {
        limit: 12,
        version: version.id,
      }),
  );
  if (sample.error)
    return (
      <ErrorState error={sample.error} onRetry={() => void sample.reload()} />
    );
  if (!sample.data) return <p className="p-3">표본을 불러오는 중…</p>;
  return (
    <>
      <div className="p-3 text-[11px] text-muted-foreground">
        버전 {version.version_number} · 표본 {sample.data.length}행
      </div>
      {!sample.data.length ? (
        <p className="p-3">미리볼 행이 없습니다.</p>
      ) : (
        <table
          className="w-full whitespace-nowrap text-left text-[11px]"
          aria-label="입력 데이터 미리보기"
        >
          <thead className="sticky top-0 bg-slate-100">
            <tr>
              {fields.map(({ name, type }) => (
                <th key={name} className="border p-2 font-medium">
                  {name}
                  <div className="text-[10px] font-normal text-slate-500">
                    {type}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sample.data.map((row, index) => (
              <tr key={index}>
                {fields.map(({ name }) => (
                  <td
                    key={name}
                    className="max-w-52 truncate border p-2 font-mono"
                  >
                    {displayCell(readCell(row, name))}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

function InputFacts({ input }: { input: DatasetInput }) {
  const { dataset, version, fields } = input;
  const pairs = [
    ["네임스페이스", dataset.namespace],
    ["버전", String(version.version_number)],
    ["수정일", new Date(version.created_at).toLocaleString("ko-KR")],
    [
      "크기",
      fields.length +
        "열 · " +
        version.row_count.toLocaleString("ko-KR") +
        "행",
    ],
    ["담당 팀", dataset.owner_team],
    ["분류", dataset.classification],
    ["기본 키", dataset.primary_key.join(", ")],
  ];
  return (
    <div className="p-4">
      <p className="mb-5 whitespace-pre-wrap break-words text-muted-foreground">
        {dataset.description || "설명이 없습니다."}
      </p>
      <dl className="grid grid-cols-[95px_1fr] gap-3">
        {pairs.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="break-all">{value || "—"}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function PipelineInputDetail({
  dataset,
  onVerified,
}: {
  dataset: Dataset;
  onVerified: (input: DatasetInput) => void;
}) {
  const client = useFoundryLiteClient();
  const [tab, setTab] = useState<Tab>("about");
  const detail = useScreenQuery(
    ["pipeline-input", dataset.id],
    async () =>
      verifyInput(
        dataset,
        await client.datasets.inspect(dataset.namespace, dataset.name),
      ),
    { onSuccess: onVerified },
  );
  const input = detail.data;
  return (
    <section
      aria-label="입력 정보"
      className="flex min-h-0 min-w-0 flex-col bg-white"
    >
      <div className="flex h-10 shrink-0 items-center gap-2 border-b px-3">
        <Table2 className="size-4 shrink-0 text-teal-700" />
        <strong className="truncate" title={datasetRef(dataset)}>
          {datasetRef(dataset)}
        </strong>
      </div>
      <div className="grid shrink-0 grid-cols-3 gap-1 border-b p-1">
        {tabs.map(({ name, label, icon: Icon }) => (
          <button
            type="button"
            key={name}
            onClick={() => setTab(name)}
            aria-pressed={tab === name}
            className={cn(
              "flex h-7 items-center justify-center gap-1 rounded-sm hover:bg-slate-100",
              tab === name && "bg-slate-200 font-semibold",
            )}
          >
            <Icon className="size-3" />
            {label}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {detail.error ? (
          <ErrorState
            error={detail.error}
            onRetry={() => void detail.reload()}
          />
        ) : !input ? (
          <p className="p-3">입력 정보를 확인하는 중…</p>
        ) : tab === "about" ? (
          <InputFacts input={input} />
        ) : tab === "sample" ? (
          <InputRows input={input} />
        ) : (
          <table className="w-full text-left" aria-label="입력 열">
            <thead className="sticky top-0 bg-slate-100">
              <tr>
                <th className="p-2">이름</th>
                <th className="p-2">유형</th>
                <th className="p-2">NULL 허용</th>
              </tr>
            </thead>
            <tbody>
              {input.fields.map(({ name, type, nullable }) => (
                <tr key={name} className="border-b">
                  <td className="break-all p-2 font-mono">{name}</td>
                  <td className="break-all p-2">{type}</td>
                  <td className="p-2">
                    {nullable === undefined ? "—" : nullable ? "예" : "아니요"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}

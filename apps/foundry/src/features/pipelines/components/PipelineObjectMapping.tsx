import { useState } from "react";
import { Box, CheckCircle2, KeyRound, Search } from "lucide-react";
import type { OntologyBranchDetailPayload } from "@foundry-lite/sdk";
import {
  ontologyDraftPropertyForColumn,
  type OntologyDatasetColumn,
} from "@foundry-lite/sdk/ontology-draft";
import {
  foundryLiteOntologyDraftValidationView,
  useFoundryLiteClient,
  useFoundryLiteMutation,
  useFoundryLiteProvidedDatasetColumnMapping,
  useFoundryLiteProvidedOntologyBranchMutations,
} from "@foundry-lite/sdk/react";
import {
  ALLOWED_PROPERTY_TYPES,
  coercePropertyType,
  parseDefinitionText,
  serializeObjectTypeIntoText,
} from "@/features/ontology/lib/object-type-draft";

type Props = {
  source: string;
  branch: OntologyBranchDetailPayload;
  reload: () => void;
  done: (id: string, name: string) => void;
};
const input =
  "block h-7 w-full min-w-0 rounded-sm border bg-background px-1.5 text-xs font-normal";
const action =
  "rounded-sm border bg-background px-2 py-1.5 font-medium hover:bg-muted disabled:opacity-50";
export function PipelineObjectMapping(props: Props) {
  const [namespace, name] = props.source.split(".");
  const mapping = useFoundryLiteProvidedDatasetColumnMapping({
    namespace,
    name,
  });
  if (mapping.error || (!mapping.hasColumns && !mapping.isLoading))
    return (
      <div className="space-y-2" role="alert">
        <p>
          현재 읽을 수 있는 열이 없습니다. 출력이라면 데이터셋 생성과 접근
          권한을 확인하세요.
        </p>
        <button className={action} onClick={() => void mapping.reload()}>
          열 다시 읽기
        </button>
      </div>
    );
  if (
    !mapping.inspection ||
    mapping.isLoading ||
    mapping.inspection.dataset !== props.source
  )
    return <p>열 확인 중…</p>;
  return (
    <MappingForm
      {...props}
      key={mapping.inspection.version.id}
      version={mapping.inspection.version.id}
      columnsSchema={mapping.inspection.schema}
      columns={mapping.columns}
      readColumns={() => void mapping.reload()}
    />
  );
}

function createProperty(column: OntologyDatasetColumn) {
  const property = ontologyDraftPropertyForColumn(column);
  return {
    column: column.name,
    apiName: property.apiName,
    type: coercePropertyType(property.type),
    include: true,
  };
}

function MappingForm({
  source,
  branch,
  reload,
  done,
  version,
  columnsSchema,
  columns,
  readColumns,
}: Props & {
  version: string;
  columnsSchema: Record<string, unknown>;
  columns: OntologyDatasetColumn[];
  readColumns: () => void;
}) {
  const client = useFoundryLiteClient();
  const [name, rename] = useState("");
  const [manual, setManual] = useState<string | null>(null);
  const [requiredRole, setRole] = useState("");
  const [key, setKey] = useState("");
  const [title, setTitle] = useState("");
  const [query, search] = useState("");
  const [fields, setFields] = useState(() => columns.map(createProperty));
  const included = fields.filter((f) => f.include);
  const primary = included.find((f) => f.column === key);
  const label = included.find((f) => f.column === title);
  const api =
    manual ??
    name
      .trim()
      .split(/[\s_-]+/)
      .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
      .join("");
  const definition = parseDefinitionText(branch.yamlText);
  const duplicate =
    Array.isArray(definition?.objectTypes) &&
    definition.objectTypes.some((o) => o?.apiName === api);
  const validNames =
    included.every((f) => f.apiName.trim() && f.apiName === f.apiName.trim()) &&
    new Set(included.map((f) => f.apiName)).size === included.length;
  const ready =
    primary &&
    label &&
    name.trim() &&
    api.trim() &&
    api === api.trim() &&
    !duplicate &&
    validNames;
  const yaml = ready
    ? serializeObjectTypeIntoText(
        {
          apiName: api,
          displayName: name.trim(),
          primaryKey: primary.apiName,
          titleProperty: label.apiName,
          backing: {
            dataset: source,
            mode: "snapshot",
            primaryKeyColumns: [key],
            ...(requiredRole.trim()
              ? { requiredRole: requiredRole.trim() }
              : {}),
          },
          properties: included.map(({ apiName, column, type }) => ({
            apiName,
            column,
            type,
          })),
        },
        branch.yamlText,
      )
    : null;
  const validate = useFoundryLiteMutation(
    async (text: string) => ({
      text,
      fingerprint: branch.contentFingerprint,
      report: await client.ontology.validate({ yaml: text }),
    }),
    { lockKey: () => "pipeline-object-validation:" + branch.id },
  );
  const review =
    validate.result?.text === yaml &&
    validate.result.fingerprint === branch.contentFingerprint &&
    !validate.error
      ? validate.result.report
      : null;
  const valid =
    review?.status === "valid" &&
    !foundryLiteOntologyDraftValidationView(review).isBlocked;
  const recheck = useFoundryLiteMutation(
    async (ref: string) => {
      const [namespace, table] = ref.split(".");
      const current = await client.datasets.inspect(namespace, table);
      return (
        current.dataset === ref &&
        current.version.id === version &&
        JSON.stringify(current.schema) === JSON.stringify(columnsSchema)
      );
    },
    { lockKey: () => "pipeline-object-source:" + branch.id },
  );
  const { update } = useFoundryLiteProvidedOntologyBranchMutations();
  const busy = update.isRunning || validate.isRunning || recheck.isRunning;
  const [attempt, setAttempt] = useState("");
  const failure = attempt === branch.contentFingerprint ? update.error : null;
  const conflict = failure?.status === 409;
  async function save() {
    if (!valid || !yaml || busy || conflict) return;
    if (!(await recheck.execute(source))) return;
    setAttempt(branch.contentFingerprint);
    const updated = await update.execute({
      branchId: branch.id,
      expectedFingerprint: branch.contentFingerprint,
      yamlText: yaml,
    });
    if (updated) done(updated.id, api);
  }
  function patch(
    column: string,
    change: Partial<ReturnType<typeof createProperty>>,
  ) {
    setFields((list) =>
      list.map((f) => (f.column === column ? { ...f, ...change } : f)),
    );
  }
  return (
    <fieldset className="min-w-0 space-y-2.5 border-t pt-3" disabled={busy}>
      <label className="block space-y-1">
        <span className="flex items-center gap-1 font-medium">
          <Box size={14} className="text-primary" />
          객체 이름
        </span>
        <input
          className={input}
          value={name}
          onChange={(e) => rename(e.target.value)}
          placeholder="예시 · 주문 항목"
        />
      </label>
      <label className="block space-y-1">
        객체 타입 API 이름
        <input
          className={input}
          value={api}
          onChange={(e) => setManual(e.target.value)}
          placeholder="OrderLine"
        />
      </label>
      {duplicate && (
        <p role="alert" className="text-destructive">
          브랜치에 이미 있는 객체 타입입니다.
        </p>
      )}
      <label className="block space-y-1">
        필수 역할 (선택)
        <input
          className={input}
          value={requiredRole}
          onChange={(e) => setRole(e.target.value)}
        />
      </label>
      <div className="grid grid-cols-2 gap-2">
        {[
          { label: "기본 키", value: key, select: setKey },
          { label: "제목", value: title, select: setTitle },
        ].map((o) => (
          <label key={o.label} className="min-w-0 space-y-1 font-medium">
            {o.label}
            <select
              className={input}
              aria-label={o.label}
              value={o.value}
              onChange={(e) => o.select(e.target.value)}
            >
              <option value="">열 선택</option>
              {included.map((f) => (
                <option key={f.column}>{f.column}</option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <div className="space-y-1 border-y py-2 text-[11px]">
        <div className="flex items-center gap-1">
          <CheckCircle2 size={12} className="text-emerald-700" />
          {included.length}/{fields.length}개 열 연결
          <span className="ml-auto text-muted-foreground">
            버전 {version.slice(-8)}
          </span>
        </div>
        <div className="text-muted-foreground">
          {valid ? "검증 통과 · " : null}브랜치 초안 · 현재 온톨로지에 미반영
        </div>
      </div>
      <label className="flex items-center gap-1 rounded-sm border px-1.5">
        <Search size={13} />
        <input
          type="search"
          value={query}
          onChange={(e) => search(e.target.value)}
          aria-label="연결할 속성 검색"
          placeholder="열 또는 속성 검색"
          className="h-7 min-w-0 flex-1 bg-transparent text-xs"
        />
      </label>
      <div className="max-h-52 divide-y overflow-y-auto rounded-sm border">
        {fields
          .filter((f) =>
            (f.column + " " + f.apiName)
              .toLowerCase()
              .includes(query.trim().toLowerCase()),
          )
          .map((f) => (
            <div key={f.column} className="space-y-1 p-1.5">
              <label className="flex items-center gap-1.5 break-all">
                <input
                  type="checkbox"
                  checked={f.include}
                  disabled={f.column === key || f.column === title}
                  aria-label={f.column + " 연결"}
                  onChange={(e) =>
                    patch(f.column, { include: e.target.checked })
                  }
                />
                {f.column}
                {f.column === key && (
                  <KeyRound size={12} className="text-amber-600" />
                )}
                {f.column === title && (
                  <span className="text-[10px] text-primary">제목</span>
                )}
              </label>
              {f.include && (
                <div className="grid grid-cols-[minmax(0,1fr)_90px] gap-1">
                  <input
                    aria-label={f.column + " 속성 이름"}
                    className={input}
                    value={f.apiName}
                    onChange={(e) =>
                      patch(f.column, { apiName: e.target.value })
                    }
                  />
                  <select
                    className={input}
                    aria-label={f.column + " 유형"}
                    value={f.type}
                    onChange={(e) =>
                      patch(f.column, {
                        type: coercePropertyType(e.target.value),
                      })
                    }
                  >
                    {ALLOWED_PROPERTY_TYPES.map((type) => (
                      <option key={type}>{type}</option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          ))}
      </div>
      {!validNames && (
        <p role="alert">각 속성 이름을 띄어쓰기나 중복 없이 입력하세요.</p>
      )}
      {validate.error || (review && !valid) ? (
        <p role="alert">
          검증을 통과하지 못했습니다. 이름, 기본 키와 속성 매핑을 확인하세요.
        </p>
      ) : (
        valid && (
          <p className="text-emerald-700" role="status">
            저장 위치 · {branch.name}
          </p>
        )
      )}
      {conflict ? (
        <p role="alert">
          다른 변경이 먼저 저장됐습니다. 다시 읽은 뒤 내 설정을 검증하세요.{" "}
          <button className="text-primary underline" onClick={reload}>
            브랜치 다시 읽기
          </button>
        </p>
      ) : (
        failure && (
          <p role="alert">
            저장하지 못했습니다. 권한을 확인한 후 다시 시도하세요.
          </p>
        )
      )}
      {(recheck.error || recheck.result === false) && (
        <p role="alert">
          입력 버전 또는 접근 권한이 바뀌었습니다.{" "}
          <button className="text-primary underline" onClick={readColumns}>
            열 다시 읽기
          </button>
        </p>
      )}
      <div className="sticky bottom-0 flex gap-2 bg-card py-2">
        <button
          className={action}
          disabled={!yaml}
          onClick={() => yaml && void validate.execute(yaml)}
        >
          매핑 검증
        </button>
        <button
          className="flex-1 rounded-sm bg-primary px-2 py-1.5 text-primary-foreground disabled:opacity-50"
          disabled={!valid || conflict || recheck.result === false}
          onClick={() => void save()}
        >
          브랜치에 저장
        </button>
      </div>
    </fieldset>
  );
}

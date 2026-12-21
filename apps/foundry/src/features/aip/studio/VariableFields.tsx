import type {
  AipAgentTool,
  AipVariable,
  OntologyCatalogObject,
} from "@foundry-lite/sdk";
import { Boxes, CircleHelp } from "lucide-react";
import type { Editor } from "./use-draft";

type ObjectCatalog = OntologyCatalogObject[];
function ObjectType({
  objects,
  value,
  onChange,
}: {
  objects: ObjectCatalog;
  value?: string;
  onChange: (v: string) => void;
}) {
  return (
    <label>
      Object type
      <select
        required
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">객체 유형 선택</option>
        {objects.map((o) => (
          <option key={o.apiName} value={o.apiName}>
            {o.apiName}
          </option>
        ))}
      </select>
    </label>
  );
}

function Properties({
  object,
  selected,
  onChange,
}: {
  object?: OntologyCatalogObject;
  selected?: string[];
  onChange: (v: string[]) => void;
}) {
  const values = selected ?? [];
  if (!object) return null;
  return (
    <details className="aip-property-select">
      <summary>
        <Boxes size={14} />
        Properties ·{" "}
        {values.length ? values.length + " selected" : "All visible"}
      </summary>
      <p>
        선택하지 않으면 모델에 허용되는 모든 속성을 가져옵니다. 마스킹된 값과
        민감한 속성은 제외됩니다.
      </p>
      <div>
        {object.properties.map((p) => (
          <label key={p.apiName} className="aip-check">
            <input
              type="checkbox"
              checked={values.includes(p.apiName)}
              onChange={(e) =>
                onChange(
                  e.target.checked
                    ? [...values, p.apiName]
                    : values.filter((v) => v !== p.apiName),
                )
              }
            />
            {p.apiName}
            <small>{p.dataType}</small>
          </label>
        ))}
      </div>
    </details>
  );
}

type VProps = {
  field: AipVariable;
  set: (v: AipVariable) => void;
  editor: Editor;
  index: number;
};
export function VariableFields({ field: f, set, editor, index }: VProps) {
  const { catalog, d } = editor;
  const objects = catalog?.objectTypes ?? [];
  const previous = d.variables?.slice(0, index) ?? [];
  const sets = previous.filter((v) =>
    ["object", "objectSet", "links", "selection"].includes(v.kind),
  );
  const scalars = [
    ...(d.inputs ?? []),
    ...previous.filter((v) => v.kind === "count" || v.kind === "sum"),
  ];
  const titles: Record<AipVariable["kind"], string> = {
    object: "Get object by ID",
    objectSet: "Filter object set",
    selection: "Application object set",
    links: "Search around",
    count: "Count",
    sum: "Sum",
  };
  const typeOf = (v?: AipVariable) =>
    v?.kind === "links"
      ? catalog?.linkTypes.find((l) => l.apiName === v.linkType)?.toObjectType
      : v?.objectType;
  const source = previous.find((v) => v.name === f.source);
  const priorType = typeOf(source);
  const links =
    catalog?.linkTypes.filter((l) => l.fromObjectType === priorType) ?? [];
  const object = objects.find(
    (o) => o.apiName === (f.kind === "sum" ? priorType : typeOf(f)),
  );
  function changeKind(kind: AipVariable["kind"]) {
    const base = { name: f.name, kind };
    set(
      kind === "object" || kind === "objectSet" || kind === "selection"
        ? {
            ...base,
            objectType: f.objectType || objects[0]?.apiName,
            input: kind === "object" ? scalars[0]?.name : undefined,
          }
        : { ...base, source: sets.at(-1)?.name },
    );
  }
  return (
    <>
      <label>
        Operation
        <select
          value={f.kind}
          onChange={(e) => changeKind(e.target.value as AipVariable["kind"])}
        >
          {Object.entries(titles).map(([key, name]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {f.kind === "object" ||
      f.kind === "objectSet" ||
      f.kind === "selection" ? (
        <ObjectType
          objects={objects}
          value={f.objectType}
          onChange={(v) =>
            set({ ...f, objectType: v, properties: [], property: undefined })
          }
        />
      ) : (
        <label>
          Source variable
          <select
            required
            value={f.source ?? ""}
            onChange={(e) =>
              set({
                ...f,
                source: e.target.value,
                linkType: undefined,
                property: undefined,
                properties: [],
              })
            }
          >
            <option value="">먼저 계산할 객체 선택</option>
            {sets.map((v) => (
              <option key={v.name} value={v.name}>
                {v.name} · {typeOf(v)}
              </option>
            ))}
          </select>
        </label>
      )}
      {f.kind === "selection" && (
        <small>
          앱 표의 현재 행이나 체크한 객체만 읽습니다. 미리보기의 Application
          state에서 ID로 시험하세요.
        </small>
      )}
      {f.kind === "links" && (
        <label>
          Link type
          <select
            required
            value={f.linkType ?? ""}
            onChange={(e) =>
              set({ ...f, linkType: e.target.value, properties: [] })
            }
          >
            <option value="">연결 선택</option>
            {links.map((l) => (
              <option key={l.apiName} value={l.apiName}>
                {l.apiName} → {l.toObjectType}
              </option>
            ))}
          </select>
        </label>
      )}
      {(f.kind === "sum" || f.kind === "objectSet") && (
        <label>
          {f.kind === "sum" ? "Numeric property" : "Filter property"}
          <select
            required={f.kind === "sum"}
            value={f.property ?? ""}
            onChange={(e) =>
              set({ ...f, property: e.target.value || undefined })
            }
          >
            <option value="">
              {f.kind === "sum" ? "합계 속성 선택" : "All objects"}
            </option>
            {object?.properties
              .filter(
                (p) =>
                  f.kind !== "sum" ||
                  ((!source?.properties?.length ||
                    source.properties.includes(p.apiName)) &&
                    /int|decimal|float|long|double|number/i.test(p.dataType)),
              )
              .map((p) => (
                <option value={p.apiName} key={p.apiName}>
                  {p.apiName} · {p.dataType}
                </option>
              ))}
          </select>
        </label>
      )}
      {(f.kind === "object" || (f.kind === "objectSet" && !!f.property)) && (
        <label>
          {f.kind === "object" ? "Object ID from" : "Equals"}
          <select
            required
            value={f.input ?? ""}
            onChange={(e) => set({ ...f, input: e.target.value })}
          >
            <option value="">입력 선택</option>
            {scalars.map((v) => (
              <option key={v.name} value={v.name}>
                {v.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {(f.kind === "links" ||
        f.kind === "objectSet" ||
        f.kind === "selection") && (
        <label>
          Limit
          <input
            type="number"
            min={1}
            max={20}
            value={f.limit ?? 5}
            onChange={(e) => set({ ...f, limit: Number(e.target.value) })}
          />
        </label>
      )}
      {f.kind === "sum" || f.kind === "count" ? (
        <div className="aip-notice">
          <CircleHelp size={15} />앞 단계에서 가져온 객체만 계산합니다. 원본
          전체 합계와 다를 수 있습니다.
        </div>
      ) : (
        <Properties
          object={object}
          selected={f.properties}
          onChange={(properties) => set({ ...f, properties })}
        />
      )}
    </>
  );
}
export function ToolFields({
  field: f,
  set,
  objects,
}: {
  field: AipAgentTool;
  set: (v: AipAgentTool) => void;
  objects: ObjectCatalog;
}) {
  const object = objects.find((o) => o.apiName === f.objectType);
  return (
    <>
      <label>
        Tool type
        <select
          value={f.kind}
          onChange={(e) =>
            set({
              ...f,
              kind: e.target.value as AipAgentTool["kind"],
              actionType: undefined,
            })
          }
        >
          <option value="lookup">Get object</option>
          <option value="search">Search objects</option>
          <option value="action">Propose action</option>
        </select>
      </label>
      <ObjectType
        objects={objects}
        value={f.objectType}
        onChange={(objectType) =>
          set({ ...f, objectType, actionType: undefined, properties: [] })
        }
      />
      {f.kind === "action" && (
        <>
          <label>
            Action
            <select
              required
              value={f.actionType ?? ""}
              onChange={(e) => set({ ...f, actionType: e.target.value })}
            >
              <option value="">검토할 작업 선택</option>
              {object?.actions
                .filter((a) => a.enabled)
                .map((a) => (
                  <option value={a.apiName} key={a.apiName}>
                    {a.apiName}
                  </option>
                ))}
            </select>
          </label>
          <div className="aip-notice">
            대상은 미리 계산한 객체여야 합니다. 공개 후 사람이 검토를 요청할 수
            있습니다.
          </div>
        </>
      )}
      <label>
        Description
        <textarea
          value={f.description ?? ""}
          maxLength={500}
          onChange={(e) => set({ ...f, description: e.target.value })}
          placeholder="이 도구를 사용할 상황과 인수"
        />
      </label>
      <Properties
        object={object}
        selected={f.properties}
        onChange={(properties) => set({ ...f, properties })}
      />
    </>
  );
}

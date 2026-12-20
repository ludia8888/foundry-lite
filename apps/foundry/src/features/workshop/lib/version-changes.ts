import type { WidgetKind } from "./app-model";
import { widgetLabel } from "./widget-catalog";

type Data = Record<string, unknown>;
type ChangeKind = "added" | "removed" | "changed" | "moved";

type Element = {
  key: string;
  group: string;
  label: string;
  path: string[];
  parent: string;
  index: number;
  data: Data;
};

export type LayoutChange = {
  key: string;
  group: string;
  label: string;
  kinds: ChangeKind[];
  before?: Element;
  after?: Element;
  fields: string[];
};

const labels: Record<string, string> = {
  pages: "페이지",
  sections: "영역",
  widgets: "위젯",
  variables: "변수",
  overlays: "오버레이",
};
const slots: Record<string, string> = {
  left: "왼쪽",
  center: "가운데",
  right: "오른쪽",
};
export const changeLabels: Record<ChangeKind, string> = {
  added: "추가",
  removed: "삭제",
  changed: "수정",
  moved: "이동",
};

function isRecord(value: unknown): value is Data {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function stable(value: unknown, space?: number) {
  return JSON.stringify(
    value,
    (_, v: unknown) =>
      isRecord(v)
        ? Object.fromEntries(
            Object.keys(v)
              .sort()
              .map((k) => [k, v[k]]),
          )
        : v,
    space,
  );
}

function elements(definition: Data) {
  const nodes = new Map<string, Element>();
  const walk = (
    data: Data,
    kind: string,
    parent: string,
    path: string[],
    index: number,
  ) => {
    const fields = { ...data };
    if (kind === "widgets") {
      // The loader mirrors config bindings into two legacy aliases. Only the
      // effective binding should appear when a template is saved a second time.
      if (!isRecord(fields.config)) {
        const legacy: Data = {};
        for (const name of ["objectApiName", "actionApiName"]) {
          if (typeof fields[name] === "string") legacy[name] = fields[name];
        }
        fields.config = legacy;
      }
      delete fields.objectApiName;
      delete fields.actionApiName;
    }
    const config = isRecord(fields.config) ? fields.config : {};
    const base = kind + "/" + String(data.id ?? index);
    let key = base;
    // Imported templates can reuse an id in two different containers.
    if (nodes.has(key)) key = parent + "/" + base + "/" + index;
    const group = labels[kind] ?? kind;
    const typeName =
      kind === "widgets" && typeof data.kind === "string"
        ? widgetLabel(data.kind as WidgetKind)
        : data.kind;
    const label = String(
      data.name || data.title || config.title || typeName || group,
    );
    const parts = kind === "앱" ? [] : [...path, label];
    nodes.set(key, {
      key,
      group,
      label,
      path: parts,
      parent,
      index,
      data: fields,
    });
    if (kind === "앱") {
      delete fields.version;
      delete fields.savedAt;
      if (!Array.isArray(fields.pages) && isRecord(fields.page))
        fields.pages = [fields.page];
      delete fields.page;
      const header = fields.header;
      if (isRecord(header) && isRecord(header.slots)) {
        const short = { ...header };
        delete short.slots;
        fields.header = short;
        for (const [slot, section] of Object.entries(header.slots)) {
          if (isRecord(section))
            walk(
              section,
              "sections",
              "header/" + slot,
              ["머리글", slots[slot] ?? slot],
              0,
            );
        }
      }
    }
    for (const child of Object.keys(labels)) {
      const list = fields[child];
      if (!Array.isArray(list) || !list.every(isRecord)) continue;
      delete fields[child];
      list.forEach((item, i) => walk(item, child, key, parts, i));
    }
  };
  walk(definition, "앱", "", [], 0);
  return nodes;
}

const fieldLabels = new Map(
  Object.entries({
    name: "이름",
    title: "제목",
    metric: "집계 방법",
    metricProperty: "집계할 속성",
    groupByProperty: "분류 기준",
    objectApiName: "연결된 객체",
    actionApiName: "실행할 작업",
    filterProperty: "필터 기준",
    isDefault: "기본 페이지",
    text: "본문",
  }),
);
const metrics = new Map(
  Object.entries({
    count: "건수",
    sum: "합계",
    min: "최솟값",
    max: "최댓값",
    avg: "평균",
  }),
);
function settingLabel(key: string, value: unknown): string {
  if (typeof value === "boolean") return value ? "켜짐" : "꺼짐";
  if (value === undefined || value === null || value === "") return "미설정";
  if (key === "metric") return metrics.get(String(value)) ?? String(value);
  return String(value);
}

export function settingSummary(change: LayoutChange) {
  const before = change.before?.data;
  const after = change.after?.data;
  if (!before || !after) return [];
  const summaries: { label: string; from: string; to: string }[] = [];
  for (const [key, label] of fieldLabels) {
    const a = isRecord(before.config) ? before.config[key] : before[key];
    const b = isRecord(after.config) ? after.config[key] : after[key];
    if (
      a === b ||
      isRecord(a) ||
      isRecord(b) ||
      Array.isArray(a) ||
      Array.isArray(b)
    )
      continue;
    const from = settingLabel(key, a);
    const to = settingLabel(key, b);
    if (from !== to) summaries.push({ label, from, to });
  }
  return summaries;
}

export function changedSettings(change: LayoutChange, item: Element) {
  const fields: Data = {};
  if (change.kinds.includes("moved")) {
    fields["위치"] =
      item.path.slice(0, -1).join(" › ") + " · " + (item.index + 1);
  }
  for (const name of change.fields) {
    if (!Object.hasOwn(item.data, name)) continue;
    const data = item.data[name];
    const other = (item === change.before ? change.after : change.before)?.data[
      name
    ];
    if (name === "config" && isRecord(data) && isRecord(other)) {
      fields.config = Object.fromEntries(
        Object.entries(data).filter(
          ([key, value]) => stable(value) !== stable(other[key]),
        ),
      );
    } else fields[name] = data;
  }
  return stable(fields, 2);
}

function retainedOrder(
  nodes: Map<string, Element>,
  other: Map<string, Element>,
) {
  const count = new Map<string, number>();
  const order = new Map<string, number>();
  for (const node of nodes.values()) {
    if (other.get(node.key)?.parent !== node.parent) continue;
    const group = node.parent + ":" + node.group;
    const rank = count.get(group) ?? 0;
    order.set(node.key, rank);
    count.set(group, rank + 1);
  }
  return order;
}

export function layoutChanges(from: Data, to: Data): LayoutChange[] {
  const before = elements(from),
    after = elements(to);
  const first = retainedOrder(before, after),
    last = retainedOrder(after, before);
  const changes: LayoutChange[] = [];
  for (const key of new Set([...after.keys(), ...before.keys()])) {
    const a = before.get(key),
      b = after.get(key);
    const node = b ?? a;
    if (!node) continue;
    const fields = Array.from(
      new Set([...Object.keys(a?.data ?? {}), ...Object.keys(b?.data ?? {})]),
    ).filter((f) => stable(a?.data[f]) !== stable(b?.data[f]));
    const kinds: ChangeKind[] = [];
    if (!a) kinds.push("added");
    else if (!b) kinds.push("removed");
    else {
      if (fields.length) kinds.push("changed");
      if (a.parent !== b.parent || first.get(key) !== last.get(key))
        kinds.push("moved");
    }
    if (kinds.length)
      changes.push({
        key,
        kinds,
        before: a,
        after: b,
        group: node.group,
        label: node.label,
        fields,
      });
  }
  return changes;
}

import type { AppDefinition, AppWidget, WidgetConfig } from "../lib/app-model";
import { actionTables, sourceTable } from "../lib/action-bindings";

type Props = {
  definition: AppDefinition;
  widget: AppWidget;
  patch: (update: Partial<WidgetConfig>) => void;
};

function Options({
  label,
  value,
  items,
  change,
}: {
  label: string;
  value: string;
  items: [string, string][];
  change: (value: string) => void;
}) {
  return (
    <label className="block space-y-1 text-[11px] font-medium text-[#404854]">
      <span>{label}</span>
      <select
        className="h-8 w-full rounded border bg-white px-2 text-xs font-normal"
        value={value}
        onChange={(event) => change(event.currentTarget.value)}
      >
        {items.map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}

function EventScreen({ definition, widget, patch }: Props) {
  const table = widget.kind === "objectTable";
  const field = table ? "selectionOverlayId" : "successOverlayId";
  const value = widget.config[field] ?? "";
  if (!definition.overlays.length && !value) return null;
  const items: [string, string][] = [
    ["", "열지 않음"],
    ...definition.overlays.map(({ id, name }): [string, string] => [id, name]),
  ];
  if (value && !items.some(([id]) => id === value))
    items.push([value, "삭제된 화면 · 다시 선택"]);
  return (
    <Options
      label={table ? "행을 열 때 표시할 화면" : "처리 성공 후 열 화면"}
      value={value}
      items={items}
      change={(id) => patch({ [field]: id || null })}
    />
  );
}

function TableSettings({ widget, patch, ...other }: Props) {
  return (
    <fieldset className="space-y-3 border-t pt-2 text-xs">
      <legend className="pr-2 text-[11px] font-bold text-slate-600">
        행 선택
      </legend>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={widget.config.autoSelectFirst !== false}
          onChange={(e) => patch({ autoSelectFirst: e.target.checked })}
        />
        처음에 첫 행을 현재 행으로 표시
      </label>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={widget.config.enableMultiSelect !== false}
          onChange={(e) => patch({ enableMultiSelect: e.target.checked })}
        />
        여러 행 체크 허용
      </label>
      <p className="text-[11px] leading-relaxed text-muted-foreground">
        행을 열어도 체크한 항목은 유지됩니다. 필터로 숨긴 행은 체크가
        해제됩니다.
      </p>
      <EventScreen widget={widget} patch={patch} {...other} />
    </fieldset>
  );
}

function ButtonSettings({ widget, definition, patch }: Props) {
  const {
    actionSource: source,
    actionLayout,
    invalidActionDisplay,
  } = widget.config;
  const tables = actionTables(definition, widget);
  const current = sourceTable(definition, widget);
  const options: [string, string][] = [["", "페이지에서 현재 보고 있는 행"]];
  for (const [index, table] of tables.entries()) {
    const name = table.config.title || "표 " + (index + 1);
    options.push(["active:" + table.id, name + " · 현재 행"]);
    if (table.config.enableMultiSelect !== false)
      options.push(["selected:" + table.id, name + " · 체크한 항목"]);
  }
  if (source && !current)
    options.push(["missing", "연결이 끊긴 표 · 다시 선택"]);
  const value = source
    ? current
      ? source.output + ":" + source.tableId
      : "missing"
    : "";
  return (
    <fieldset className="space-y-3 border-t pt-2 text-xs">
      <legend className="pr-2 text-[11px] font-bold text-slate-600">
        실행 버튼
      </legend>
      <Options
        label="처리할 대상"
        value={value}
        items={options}
        change={(item) => {
          if (item === "missing") return;
          patch({
            actionSource: item
              ? {
                  tableId: item.slice(item.indexOf(":") + 1),
                  output: item.startsWith("active:") ? "active" : "selected",
                }
              : null,
          });
        }}
      />
      {source && !current ? (
        <p role="alert" className="text-xs text-red-700">
          같은 데이터의 표를 선택하거나 표에서 여러 행 체크를 켜세요.
        </p>
      ) : (
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          {source?.output === "selected"
            ? "체크한 항목에 같은 값을 적용합니다. 먼저 모든 항목의 실행 조건을 확인합니다. 최대 500건입니다."
            : "선택한 한 건이 입력 양식에 자동으로 표시됩니다."}
        </p>
      )}
      <Options
        label="버튼 배치"
        value={actionLayout ?? "inline"}
        items={[
          ["inline", "나란히"],
          ["menu", "메뉴"],
          ["split", "첫 버튼과 메뉴"],
        ]}
        change={(v) =>
          patch({
            actionLayout:
              v === "menu" ? "menu" : v === "split" ? "split" : "inline",
          })
        }
      />
      <Options
        label="실행할 수 없는 버튼"
        value={invalidActionDisplay ?? "disabled"}
        items={[
          ["disabled", "비활성화"],
          ["hidden", "숨기기"],
        ]}
        change={(v) =>
          patch({
            invalidActionDisplay: v === "hidden" ? "hidden" : "disabled",
          })
        }
      />
      <EventScreen definition={definition} widget={widget} patch={patch} />
    </fieldset>
  );
}

export function SelectionInspector(props: Props) {
  if (props.widget.kind === "objectTable") return <TableSettings {...props} />;
  if (props.widget.kind === "buttonGroup") return <ButtonSettings {...props} />;
  return null;
}

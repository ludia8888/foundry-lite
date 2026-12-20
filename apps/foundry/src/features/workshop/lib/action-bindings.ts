import {
  collectPageWidgets,
  type AppDefinition,
  type AppWidget,
} from "./app-model";

export function actionTables(
  definition: AppDefinition,
  button: AppWidget,
): AppWidget[] {
  const page = definition.pages.find((page) =>
    collectPageWidgets(page).some((widget) => widget.id === button.id),
  );
  if (!page || !button.config.objectApiName) return [];
  return collectPageWidgets(page).filter(
    (widget) =>
      widget.kind === "objectTable" &&
      widget.config.objectApiName === button.config.objectApiName,
  );
}

export function sourceTable(definition: AppDefinition, button: AppWidget) {
  const source = button.config.actionSource;
  if (!source || !["active", "selected"].includes(source.output)) return null;
  const tables = actionTables(definition, button).filter(
    (table) => table.id === source.tableId,
  );
  if (tables.length !== 1) return null;
  const table = tables[0];
  return source.output === "selected" &&
    table.config.enableMultiSelect === false
    ? null
    : table;
}

/** Apply the strictest confirmation setting for the same action, including alternate entry points. */
export function humanActions(definition: AppDefinition) {
  const sections = [
    ...Object.values(definition.header.slots),
    ...definition.pages.flatMap((page) => page.sections),
    ...definition.overlays.flatMap((overlay) => overlay.sections),
  ];
  return new Set(
    sections.flatMap((section) =>
      section.widgets.flatMap(
        (widget) => widget.config.humanApprovalActionApiNames ?? [],
      ),
    ),
  );
}

export function bindingIssue(definition: AppDefinition): string | null {
  for (const page of definition.pages)
    for (const widget of collectPageWidgets(page)) {
      if (!["buttonGroup", "objectTable", "actionForm"].includes(widget.kind))
        continue;
      const config = widget.config;
      const label =
        config.title ||
        (widget.kind === "buttonGroup"
          ? "다음 업무"
          : widget.kind === "actionForm"
            ? "업무 처리 양식"
            : "표");
      const issue = (text: string) =>
        page.name + " · " + label + "에서 " + text;
      if (config.actionSource && !sourceTable(definition, widget))
        return issue("처리할 표와 행을 다시 연결하세요.");
      if (
        widget.kind === "actionForm" &&
        config.actionSource &&
        !config.actionApiName
      )
        return issue("실행할 업무를 지정하세요.");
      const overlay = config.successOverlayId || config.selectionOverlayId;
      if (overlay && !definition.overlays.some((item) => item.id === overlay))
        return issue("열 화면을 다시 선택하세요.");
    }
  return null;
}

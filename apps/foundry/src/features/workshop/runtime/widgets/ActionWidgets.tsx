import type { GenericObject } from "@foundry-lite/sdk";
import type {
  FoundryLiteOntologyActionView as Action,
  FoundryLiteOntologyObjectView as View,
} from "@foundry-lite/sdk/react";
import { useState } from "react";
import { themeVariables } from "../../lib/theme";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { groupActionReason } from "../../../objects/lib/action-selection";
import { humanActions, sourceTable } from "../../lib/action-bindings";
import { activeIdFor } from "../../lib/table-selection";
import { InlineActionTable } from "./InlineActionTable";
import { useHeaderPosition } from "../module-header-context";
import { ActionControls, type ButtonOption } from "./ActionControls";
import {
  useWorkshopPreview,
  useWorkshopActionAccess,
  useWorkshopRuntimeApplicationId,
} from "../runtime-application-context";
import {
  businessActionName,
  businessObjectTitle,
  businessObjectTypeName,
} from "../../lib/business-display";
import { useRuntimeDispatch, useRuntimeState } from "../../lib/runtime-state";
import { actionsForObject } from "../../lib/ontology-context";
import { RuntimeActionForm, GroupActionForm } from "../action-form-loader";
import { useWorkshopRuntimeDefinition } from "../runtime-application-context";
import {
  actionViewFor,
  objectViewFor,
  useWidgetObjects,
  WidgetFrame,
  WidgetPlaceholder,
  type WidgetRuntimeProps,
} from "./widget-kit";

const MISSING_OBJECT = (
  <WidgetPlaceholder
    label="업무 데이터 연결이 필요합니다"
    hint="AI FDE에게 이 화면에서 어떤 업무를 처리할지 알려주세요."
  />
);

/** 액션 폼: 선택 객체에 단일 액션을 폼으로 실행 (검증·멱등·낙관적 잠금). */
export function ActionFormWidget(props: WidgetRuntimeProps) {
  const { widget } = props;
  const objectApiName = widget.config.objectApiName ?? null;
  const { rows, reason, batch } = useTargets(props);
  const view = objectViewFor(props, objectApiName);
  const dispatch = useRuntimeDispatch();
  const definition = useWorkshopRuntimeDefinition();
  const actionView = actionViewFor(props, widget.config.actionApiName);

  if (!objectApiName) return MISSING_OBJECT;

  const object = reason ? null : rows[0];
  function applied() {
    dispatch({ type: "bumpData" });
    if (widget.config.successOverlayId)
      dispatch({
        type: "openOverlay",
        overlayId: widget.config.successOverlayId,
      });
  }

  return (
    <WidgetFrame
      title={
        widget.config.title ||
        (actionView
          ? businessActionName(
              actionView.apiName,
              actionView,
              definition.presentation,
            )
          : "업무 처리")
      }
      className="min-h-[200px]"
      bodyClassName={batch ? "p-0" : "p-3"}
    >
      {!actionView ||
      actionView.targetObjectApiName !== objectApiName ||
      !view ||
      !actionView.isEnabled ? (
        <WidgetPlaceholder
          label="실행할 업무가 정해지지 않았습니다"
          hint="누가 어떤 일을 할 수 있어야 하는지 AI FDE에게 알려주세요."
        />
      ) : batch ? (
        <InlineActionTable
          key={JSON.stringify([
            actionView.apiName,
            props.ontologyVersion,
            widget.config.actionSource,
          ])}
          view={view}
          action={actionView}
          rows={rows}
          reason={reason}
          config={widget.config}
          version={props.ontologyVersion}
        />
      ) : !object ? (
        <WidgetPlaceholder
          label={
            widget.config.actionSource && reason
              ? reason
              : "처리할 업무를 선택해 주세요"
          }
          hint="목록에서 업무를 선택하면 가능한 다음 행동을 보여드립니다."
        />
      ) : (
        <RuntimeActionForm
          key={JSON.stringify([
            actionView.apiName,
            object.objectId,
            object.objectVersion,
          ])}
          actionView={actionView}
          targetObject={object}
          targetView={objectViewFor(props, objectApiName)}
          onApplied={applied}
          onCancel={() => {
            const source = widget.config.actionSource;
            dispatch(
              source
                ? {
                    type: "clearActiveRow",
                    tableId: source.tableId,
                    objectId: object.objectId,
                  }
                : { type: "selectObject", objectId: null },
            );
          }}
          requiresHumanConfirmation={humanActions(definition).has(
            actionView.apiName,
          )}
        />
      )}
    </WidgetFrame>
  );
}

type Launch = {
  action: Action;
  rows: GenericObject[];
  view: View;
  version?: string;
  batch: boolean;
  confirmation: boolean;
};

function useTargets({ widget }: WidgetRuntimeProps) {
  const { config } = widget;
  const definition = useWorkshopRuntimeDefinition();
  const state = useRuntimeState();
  const type = config.objectApiName ?? null;
  const source = config.actionSource;
  const table = sourceTable(definition, widget);
  const { objects, allObjects } = useWidgetObjects(
    type,
    table?.config.variableFilters,
  );
  const output = table ? state.tables.get(table.id) : null;
  const mounted = !!output && output.objectType === type;
  const batch = source?.output === "selected";
  const id = source ? (output?.active ?? null) : activeIdFor(state, type);
  const rows = source
    ? mounted
      ? objects.filter((row) =>
          batch ? output.checked.has(row.objectId) : row.objectId === id,
        )
      : []
    : allObjects.filter((row) => row.objectId === id);
  const count = batch ? (output?.checked.size ?? 0) : id ? 1 : 0;
  let reason: string | null = null;
  if (source && !table) reason = "처리할 대상과 표의 연결을 확인하세요.";
  else if (source && !mounted) reason = "연결된 표를 먼저 여세요.";
  else if (count !== rows.length)
    reason = "표의 대상이 변경되었습니다. 다시 선택하세요.";
  else if (!rows.length)
    reason = batch ? "표에서 처리할 항목을 체크하세요." : "처리할 행을 여세요.";
  else if (count > 500)
    reason = "한 번에 500건까지 처리할 수 있습니다. 체크한 항목을 줄여 주세요.";
  return { rows, reason, batch, table };
}

function SingleAction({
  launch,
  close,
}: {
  launch: Launch;
  close: (refresh: boolean, applied: boolean) => void;
}) {
  const [busy, setBusy] = useState(false);
  const { action, rows, confirmation } = launch;
  const definition = useWorkshopRuntimeDefinition();
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close(false, false);
      }}
    >
      <DialogContent
        style={themeVariables(definition.theme.preset)}
        className="max-h-[90dvh] overflow-y-auto sm:max-w-[520px]"
      >
        <DialogHeader>
          <DialogTitle>
            {businessActionName(
              action.apiName,
              action,
              definition.presentation,
            )}
          </DialogTitle>
          <DialogDescription>
            현재 행 한 건에 적용합니다. 제출 전에 대상과 값을 확인하세요.
          </DialogDescription>
        </DialogHeader>
        <RuntimeActionForm
          actionView={action}
          targetObject={rows[0]}
          targetView={launch.view}
          onApplied={() => close(true, true)}
          onCancel={() => close(false, false)}
          onBusyChange={setBusy}
          requiresHumanConfirmation={confirmation}
        />
      </DialogContent>
    </Dialog>
  );
}

function ButtonForm({
  launch,
  close,
}: {
  launch: Launch;
  close: (refresh: boolean, applied: boolean) => void;
}) {
  const { presentation } = useWorkshopRuntimeDefinition();
  if (!launch.batch) return <SingleAction launch={launch} close={close} />;
  return (
    <GroupActionForm
      action={launch.action}
      label={businessActionName(
        launch.action.apiName,
        launch.action,
        presentation,
      )}
      allowRowInputs
      view={launch.view}
      rows={launch.rows}
      version={launch.version}
      selected
      close={close}
    />
  );
}

function configuredActions(props: WidgetRuntimeProps, objectType: string) {
  const { actionApiNames } = props.widget.config;
  // Only older definitions with no list opt in to discovery. An explicit empty list means no buttons.
  const names =
    actionApiNames ?? actionsForObject(props.actionViews, objectType);
  return Array.from(new Set(names))
    .map((name) => actionViewFor(props, name))
    .filter((view): view is Action => view?.targetObjectApiName === objectType);
}

function batchBlock(batch: boolean, preview: boolean, managed: boolean) {
  if (!batch) return null;
  if (preview) return "편집 미리보기에서는 일괄 처리를 실행할 수 없습니다.";
  if (managed) return "이 업무 앱에서는 승인 절차에 따라 한 건씩 처리하세요.";
  return null;
}

/** A form holds the exact visible row versions that the user clicked. A fresh query must not silently replace them. */
export function ButtonGroupWidget(props: WidgetRuntimeProps) {
  const header = useHeaderPosition();
  const { widget, ontologyVersion: version } = props;
  const { config } = widget;
  const objectType = config.objectApiName ?? null;
  const view = objectViewFor(props, objectType);
  const definition = useWorkshopRuntimeDefinition();
  const dispatch = useRuntimeDispatch();
  const preview = useWorkshopPreview();
  const managed = !!useWorkshopRuntimeApplicationId();
  const access = useWorkshopActionAccess();
  const [launch, setLaunch] = useState<Launch | null>(null);
  const { rows, reason, batch, table } = useTargets(props);

  if (!objectType || !view) return MISSING_OBJECT;
  const confirm = humanActions(definition);
  const stale = access.data?.stale;
  const status = stale
    ? "작업 설정이 바뀌었습니다. 앱을 다시 여세요."
    : access.error
      ? "실행 권한을 확인할 수 없습니다."
      : access.isLoading || access.isRefreshing
        ? "실행 권한 확인 중…"
        : null;
  const block = reason || batchBlock(batch, preview, managed) || status;
  const options: ButtonOption[] = configuredActions(props, objectType).map(
    (action) => {
      const denied =
        !action.isEnabled ||
        (!managed && !preview && !access.data?.allowed.has(action.apiName));
      const restriction = batch
        ? confirm.has(action.apiName)
          ? "사람의 확인이 필요한 작업은 한 건씩 처리하세요."
          : groupActionReason(action)
        : null;
      return {
        action,
        name: businessActionName(
          action.apiName,
          action,
          definition.presentation,
        ),
        reason:
          block || (denied ? "이 작업을 실행할 권한이 없습니다." : restriction),
      };
    },
  );
  const visible = options.filter(
    (item) => !item.reason || config.invalidActionDisplay !== "hidden",
  );
  const hint =
    block ||
    (options.length && options.every((item) => item.reason)
      ? options[0].reason
      : null);
  function open(action: Action) {
    if (
      !view ||
      !options.some((item) => item.action === action && !item.reason)
    )
      return;
    setLaunch({
      action,
      rows,
      view,
      version,
      batch,
      confirmation: confirm.has(action.apiName),
    });
  }
  function close(refresh: boolean, applied: boolean) {
    setLaunch(null);
    if (refresh) dispatch({ type: "bumpData" });
    if (applied && config.successOverlayId)
      dispatch({ type: "openOverlay", overlayId: config.successOverlayId });
  }
  if (header) {
    return (
      <div
        role="group"
        aria-label={config.title || "헤더 작업"}
        className="max-w-full"
      >
        {hint && (
          <p className="sr-only" role="status">
            {hint}
          </p>
        )}
        <ActionControls
          options={visible}
          layout={config.actionLayout}
          onClick={open}
        />
        {access.error && (
          <button
            type="button"
            aria-label="권한 다시 확인"
            className="rounded bg-white p-1 text-xs text-blue-800"
            onClick={() => void access.reload()}
          >
            {header === "icons" ? "↻" : "권한 다시 확인"}
          </button>
        )}
        {launch && <ButtonForm launch={launch} close={close} />}
      </div>
    );
  }
  const label =
    table?.config.title ||
    businessObjectTypeName(objectType, view, definition.presentation);
  return (
    <WidgetFrame
      title={config.title || "다음 업무"}
      bodyClassName="p-3 space-y-2.5"
    >
      <div
        role="status"
        className="flex flex-wrap items-center gap-1.5 text-xs"
      >
        <span className="truncate font-medium text-slate-600">{label}</span>
        <span className="rounded bg-blue-50 px-2 py-1 font-semibold text-blue-900">
          {batch
            ? "체크한 항목 " + rows.length + "건"
            : rows[0]
              ? "현재 행 · " +
                businessObjectTitle(rows[0], view, definition.presentation)
              : "현재 행 없음"}
        </span>
      </div>
      {!options.length ? (
        <WidgetPlaceholder label="지금 실행할 수 있는 업무가 없습니다" />
      ) : (
        <ActionControls
          options={visible}
          layout={config.actionLayout}
          onClick={open}
        />
      )}
      {hint && (
        <p className="text-xs leading-5 text-muted-foreground">{hint}</p>
      )}
      {access.error && (
        <button
          type="button"
          className="text-xs font-semibold text-blue-700"
          onClick={() => void access.reload()}
        >
          권한 다시 확인
        </button>
      )}
      {launch && <ButtonForm launch={launch} close={close} />}
    </WidgetFrame>
  );
}

import type { GenericObject } from "@foundry-lite/sdk";
import type {
  FoundryLiteOntologyActionView as Action,
  FoundryLiteOntologyObjectView as View,
} from "@foundry-lite/sdk/react";
import { useState } from "react";
import { GroupActionForm } from "../action-form-loader";
import { groupActionReason } from "../../../objects/lib/action-selection";
import type { WidgetConfig } from "../../lib/app-model";
import {
  businessObjectTypeName,
  businessPropertyName,
} from "../../lib/business-display";
import { humanActions } from "../../lib/action-bindings";
import { useRuntimeDispatch } from "../../lib/runtime-state";
import {
  useWorkshopPreview,
  useWorkshopRuntimeDefinition,
  useWorkshopRuntimeApplicationId,
  useWorkshopActionAccess,
} from "../runtime-application-context";
import { WidgetPlaceholder } from "./widget-kit";

type Props = {
  view: View;
  action: Action;
  rows: GenericObject[];
  reason: string | null;
  version?: string;
  config: WidgetConfig;
};
type Selection = { key: string; rows: GenericObject[] };

function useRestriction(
  action: Action,
  access: ReturnType<typeof useWorkshopActionAccess>,
) {
  const preview = useWorkshopPreview();
  const managed = !!useWorkshopRuntimeApplicationId();

  const definition = useWorkshopRuntimeDefinition();
  if (preview) return "편집 미리보기에서는 일괄 처리를 실행할 수 없습니다.";
  if (managed) return "이 업무 앱에서는 승인 절차에 따라 한 건씩 처리하세요.";
  if (humanActions(definition).has(action.apiName))
    return "사람의 확인이 필요한 작업은 한 건씩 처리하세요.";
  if (access.isLoading || access.isRefreshing) return "실행 권한 확인 중…";
  if (access.data?.stale) return "작업 설정이 바뀌었습니다. 앱을 다시 여세요.";
  if (access.error) return "실행 권한을 확인할 수 없습니다.";
  if (!access.data?.allowed.has(action.apiName))
    return "이 작업을 실행할 권한이 없습니다.";
  return groupActionReason(action);
}

/** Show the latest checked rows until the first input. After that, preserve the
 * original draft while preventing writes against a different selection. */
export function InlineActionTable({
  action,
  view,
  rows,
  reason,
  config,
  version,
}: Props) {
  const dispatch = useRuntimeDispatch();
  const { presentation } = useWorkshopRuntimeDefinition();
  const access = useWorkshopActionAccess();
  const block = useRestriction(action, access);
  const [saved, setSaved] = useState<Selection | null>(null);
  const [epoch, setEpoch] = useState(0);
  if (block)
    return (
      <div className="pb-2 text-center">
        <WidgetPlaceholder label={block} />
        {access.error && (
          <button
            type="button"
            className="text-xs font-semibold text-blue-700"
            onClick={() => void access.reload()}
          >
            권한 다시 확인
          </button>
        )}
      </div>
    );
  if (reason && !saved) return <WidgetPlaceholder label={reason} />;
  const options = config.inlineInput ?? {
    layout: "table",
    canSwitch: true,
    allowCsv: false,
  };
  const signature = JSON.stringify(
    rows.map((row) => [row.objectId, row.objectVersion]),
  );
  const original = saved ?? { key: signature, rows };
  const isStale = !!reason || signature !== original.key;
  function close(refresh: boolean, applied: boolean) {
    setSaved(null);
    setEpoch((value) => value + 1);
    if (refresh) dispatch({ type: "bumpData" });
    if (applied && config.successOverlayId)
      dispatch({ type: "openOverlay", overlayId: config.successOverlayId });
  }
  return (
    <GroupActionForm
      key={epoch + ":" + original.key}
      action={action}
      view={view}
      rows={original.rows}
      version={version}
      close={close}
      selected
      allowRowInputs
      inline={{
        ...options,
        objectName: businessObjectTypeName(view.apiName, view, presentation),
        propertyName: (key) =>
          businessPropertyName(view.apiName, key, view, presentation),
        isStale,
        pin: () => setSaved((current) => current ?? original),
      }}
    />
  );
}

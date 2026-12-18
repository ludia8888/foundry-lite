import {
  idempotencyKey as createIdempotencyKey,
  type GenericObject,
  type OsdkActionPayload,
  type OsdkActionType,
} from "@foundry-lite/sdk";
import {
  useFoundryLiteMutation,
  useFoundryLiteClient,
  useFoundryLiteOsdkClient,
  useFoundryLiteProvidedActionForm,
  useFoundryLiteSession,
  type FoundryLiteOntologyActionView,
  type FoundryLiteOntologyObjectView,
} from "@foundry-lite/sdk/react";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useCallback, useEffect, useMemo, useState } from "react";

import { humanActions } from "../lib/action-bindings";
import { ErrorState } from "@/components/shared/ErrorState";
import { StatusPill } from "@/components/shared/StatusPill";
import {
  businessActionName,
  businessObjectTitle,
} from "../lib/business-display";
import {
  useWorkshopPreview,
  useWorkshopRuntimeApplicationId,
  useWorkshopRuntimeDefinition,
} from "./runtime-application-context";

/** apply 성공 evidence 형태. */
type ActionRunResult = {
  status?: string;
  actionRunId?: string;
  newObjectVersion?: number;
  objectEditId?: string;
  idempotentReplay?: boolean;
};

/** 제출 시점에 고정한 apply 요청: 재제출 시 그대로 재전송해 idempotent replay를 얻는다. */
type PinnedRequest = {
  actionType: OsdkActionType;
  payload: OsdkActionPayload<OsdkActionType>;
  idempotencyKey: string;
  expectedObjectVersion: number;
};

interface RuntimeActionFormProps {
  actionView: FoundryLiteOntologyActionView;
  targetObject: GenericObject;
  targetView: FoundryLiteOntologyObjectView | null;
  onApplied: () => void;
  onCancel: () => void;
  onBusyChange?: (busy: boolean) => void;
  requiresHumanConfirmation?: boolean;
}

/**
 * 런타임 액션 폼 위젯: 파라미터 입력 → 실행(apply).
 * Technical concurrency/idempotency details stay behind the product surface.
 */
export function RuntimeActionForm({
  actionView,
  targetObject,
  targetView,
  onApplied,
  onCancel,
  onBusyChange,
  requiresHumanConfirmation: extraConfirmation = false,
}: RuntimeActionFormProps) {
  const initialIdempotencyKey = useMemo(
    () => createIdempotencyKey(actionView.apiName, targetObject.objectId),
    [actionView.apiName, targetObject.objectId],
  );
  const form = useFoundryLiteProvidedActionForm(actionView, {
    targetObject,
    initialIdempotencyKey,
  });
  const osdk = useFoundryLiteOsdkClient();
  const client = useFoundryLiteClient();
  const isPreview = useWorkshopPreview();
  const applicationId = useWorkshopRuntimeApplicationId();
  const definition = useWorkshopRuntimeDefinition();
  const requiresHumanConfirmation =
    extraConfirmation || humanActions(definition).has(actionView.apiName);
  const session = useFoundryLiteSession();
  const [pinnedRequest, setPinnedRequest] = useState<PinnedRequest | null>(
    null,
  );
  const [runEvidence, setRunEvidence] = useState<ActionRunResult | null>(null);
  const [successRequestId, setSuccessRequestId] = useState<string | null>(null);
  const [isConfirmationOpen, setIsConfirmationOpen] = useState(false);

  const issueIdempotencyKey = useCallback(
    () => createIdempotencyKey(actionView.apiName, targetObject.objectId),
    [actionView.apiName, targetObject.objectId],
  );

  const applyMutation = useFoundryLiteMutation(
    async (request: PinnedRequest) => {
      if (!applicationId)
        return osdk(request.actionType).applyAction(request.payload);
      const payload = request.payload as {
        objectType?: string;
        params?: Record<string, unknown>;
      };
      return client.aip.pilot.startAction(
        applicationId,
        request.actionType.apiName,
        {
          target: {
            objectType: payload.objectType ?? targetObject.objectType,
            objectId: targetObject.objectId,
          },
          expectedObjectVersion: request.expectedObjectVersion,
          params: payload.params ?? {},
        },
        { idempotencyKey: request.idempotencyKey, waitSeconds: 30 },
      );
    },
    {
      onSuccess: (result) => {
        setRunEvidence(result as ActionRunResult);
        setIsConfirmationOpen(false);
        if (result.status === "succeeded" || result.status === "reconciled")
          onApplied();
      },
      onError: (error) => {
        // 재시도 가능(네트워크/5xx)은 동일 payload 재전송이 안전 → 고정 유지.
        // 그 외(검증 실패 등)는 키가 소모되었으므로 새 키로 재구성.
        if (error.retryable) return;
        setPinnedRequest(null);
        form.setIdempotencyKey(issueIdempotencyKey());
      },
    },
  );

  useEffect(() => {
    onBusyChange?.(applyMutation.isRunning);
  }, [applyMutation.isRunning, onBusyChange]);
  const lastResponse = session.lastResponse;
  useEffect(() => {
    if (
      lastResponse?.ok &&
      lastResponse.path.includes("/api/actions/") &&
      lastResponse.path.endsWith("/apply")
    ) {
      setSuccessRequestId(lastResponse.requestId);
    }
  }, [lastResponse]);

  const buildRequest = (submitIdempotencyKey: string): PinnedRequest | null => {
    const actionType = form.runtimeActionType as OsdkActionType | null;
    if (
      !actionType ||
      !form.payload ||
      form.targetObjectId === null ||
      form.expectedObjectVersion === null
    ) {
      return null;
    }
    return {
      actionType,
      idempotencyKey: submitIdempotencyKey,
      expectedObjectVersion: form.expectedObjectVersion,
      payload: {
        ...form.payload,
        idempotencyKey: submitIdempotencyKey,
      } as OsdkActionPayload<OsdkActionType>,
    };
  };

  const isWaiting = [
    "queued",
    "running",
    "cancelling",
    "commit_pending",
  ].includes(runEvidence?.status ?? "");
  const succeeded =
    runEvidence?.status === "succeeded" || runEvidence?.status === "reconciled";
  const handleSubmit = () => {
    if (isPreview || applyMutation.isRunning || (runEvidence && !isWaiting))
      return;
    if (requiresHumanConfirmation && !isConfirmationOpen) {
      setIsConfirmationOpen(true);
      return;
    }
    const request =
      pinnedRequest ??
      (form.idempotencyKey ? buildRequest(form.idempotencyKey) : null);
    if (!request) return;
    if (!pinnedRequest) setPinnedRequest(request);
    void applyMutation.execute(request);
  };

  return (
    <div className="space-y-3">
      <div className="rounded-xl bg-[var(--workshop-subtle,#f6f8fa)] p-3.5">
        <div className="text-[10px] font-bold tracking-wide text-[#748195]">
          처리할 업무
        </div>
        <div className="mt-1.5 truncate text-[14px] font-bold text-[var(--workshop-ink,#1c2127)]">
          {businessObjectTitle(
            targetObject,
            targetView,
            definition.presentation,
          )}
        </div>
        <div className="mt-1 text-[10px] text-[#748195]">
          현재 화면에 선택된 항목만 변경됩니다.
        </div>
      </div>

      <fieldset
        className="space-y-3"
        disabled={!!pinnedRequest || applyMutation.isRunning}
        onChange={() => setIsConfirmationOpen(false)}
      >
        {form.parameterFields.length > 0 ? (
          form.parameterFields
            .filter((field) => field.isVisible)
            .map((field) => (
              <div key={field.name} className="space-y-1">
                <label className="flex items-center gap-1 text-xs font-medium">
                  {field.label}
                  {field.isRequired ? (
                    <span className="text-destructive">*</span>
                  ) : null}
                </label>
                {field.inputKind === "checkbox" ? (
                  <Checkbox
                    aria-label={field.label}
                    disabled={!!pinnedRequest}
                    checked={field.value === true}
                    onCheckedChange={(checked) => {
                      setIsConfirmationOpen(false);
                      form.setParam(field.name, checked === true);
                    }}
                  />
                ) : field.inputKind === "number" ? (
                  <Input
                    type="number"
                    aria-label={field.label}
                    className="h-8 text-xs"
                    value={field.hasValue ? String(field.value) : ""}
                    onChange={(event) =>
                      form.setParam(
                        field.name,
                        event.target.value === ""
                          ? undefined
                          : Number(event.target.value),
                      )
                    }
                  />
                ) : field.inputKind === "json" ? (
                  <Textarea
                    aria-label={field.label}
                    className="min-h-16 text-[11px]"
                    value={
                      typeof field.value === "string"
                        ? field.value
                        : JSON.stringify(field.value ?? "")
                    }
                    onChange={(event) =>
                      form.setParam(field.name, event.target.value)
                    }
                    placeholder="필요한 정보를 입력해 주세요"
                  />
                ) : (
                  <Input
                    aria-label={field.label}
                    className="h-8 text-xs"
                    value={typeof field.value === "string" ? field.value : ""}
                    onChange={(event) =>
                      form.setParam(field.name, event.target.value)
                    }
                    placeholder={field.label}
                  />
                )}
              </div>
            ))
        ) : (
          <p className="text-[11px] text-muted-foreground">
            추가로 입력할 정보가 없습니다.
          </p>
        )}
      </fieldset>
      {applyMutation.error ? <ErrorState error={applyMutation.error} /> : null}

      {requiresHumanConfirmation && isConfirmationOpen ? (
        <div className="space-y-2 rounded-xl border border-[#d99a3d] bg-[#fff8e8] p-3.5">
          <p className="text-[13px] font-bold text-[#7a4b08]">
            {definition.presentation.feedback.approvalTitle}
          </p>
          <p className="text-[11px] leading-5 text-[#6d5a3d]">
            대상, 입력값, 현재 버전을 확인하세요. “확인하고 실행”을 누르기
            전에는 아무것도 바뀌지 않습니다.
          </p>
        </div>
      ) : null}

      {runEvidence && !succeeded ? (
        <div
          role="alert"
          className="rounded border border-amber-200 bg-amber-50 p-3 text-xs"
        >
          {isWaiting
            ? "처리 중입니다. 같은 요청의 결과를 다시 확인하세요."
            : "완료되지 않았습니다. 실행 기록을 확인한 뒤 다시 시작하세요."}
          <div className="mt-2 break-all">
            {runEvidence.status} · {runEvidence.actionRunId}
          </div>
        </div>
      ) : runEvidence ? (
        <div className="space-y-1 rounded-xl border border-success/40 bg-success/5 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill intent="success">
              {definition.presentation.feedback.successTitle}
            </StatusPill>
            {runEvidence.idempotentReplay ? (
              <StatusPill intent="info">안전하게 재확인됨</StatusPill>
            ) : null}
          </div>
          <p className="text-[11px] text-muted-foreground">
            변경 내용은 운영 기록에 안전하게 남았습니다.
          </p>
          <details className="text-[10px] text-muted-foreground">
            <summary className="cursor-pointer">운영 기록 번호 보기</summary>
            <div className="mt-1 space-y-0.5 font-mono">
              {runEvidence.actionRunId ? (
                <div>{runEvidence.actionRunId}</div>
              ) : null}
              {runEvidence.objectEditId ? (
                <div>{runEvidence.objectEditId}</div>
              ) : null}
              {successRequestId ? <div>{successRequestId}</div> : null}
            </div>
          </details>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-end gap-2">
        {form.hasRequiredParameters && !form.hasAllRequiredParameters ? (
          <StatusPill intent="warning">필수 정보가 남아 있습니다</StatusPill>
        ) : null}
        <button
          type="button"
          className="h-10 rounded-xl border px-4 text-[13px] font-semibold text-foreground hover:bg-muted/60"
          disabled={applyMutation.isRunning}
          onClick={onCancel}
        >
          취소
        </button>
        <button
          type="button"
          className="h-10 rounded-xl bg-[var(--workshop-accent)] px-4 text-[13px] font-bold text-white shadow-sm hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50"
          disabled={
            isPreview ||
            (!!runEvidence && !isWaiting) ||
            (pinnedRequest === null && !form.canSubmitAction) ||
            applyMutation.isRunning
          }
          onClick={handleSubmit}
        >
          {isPreview
            ? "미리보기에서는 실행할 수 없습니다"
            : applyMutation.isRunning
              ? "실행 중..."
              : runEvidence
                ? isWaiting
                  ? "진행 상황 다시 확인"
                  : succeeded
                    ? "처리 완료"
                    : "처리 중단"
                : pinnedRequest
                  ? "같은 내용 다시 시도"
                  : requiresHumanConfirmation && isConfirmationOpen
                    ? "확인하고 실행"
                    : requiresHumanConfirmation
                      ? "내용 검토"
                      : businessActionName(
                          actionView.apiName,
                          actionView,
                          definition.presentation,
                        )}
        </button>
      </div>
    </div>
  );
}

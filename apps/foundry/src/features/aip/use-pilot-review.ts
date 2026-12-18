import {
  idempotencyKey,
  type AipPilotPlan,
  type AipPilotPlanRequest,
  type AipPilotApplicationBundle,
} from "@foundry-lite/sdk";
import { useState } from "react";

import type { AipWorkspace } from "./use-aip-workspace";

type Reviewed = {
  form: string;
  plan: AipPilotPlan;
  key: string;
  bundle?: AipPilotApplicationBundle;
  failed?: boolean;
};

/** Bind a reviewed plan and its generation key to the exact input, including edits made in flight. */
export function usePilotReview(
  workspace: AipWorkspace,
  input: AipPilotPlanRequest,
  form: string,
) {
  const { planPilot, generatePilot } = workspace;
  const [reviewed, setReviewed] = useState<Reviewed | null>(null);
  const current = reviewed?.form === form ? reviewed : null;
  const stale = Boolean(reviewed && !current);
  const busy = planPilot.isRunning || generatePilot.isRunning;
  const invalid =
    input.applicationName.length === 0
      ? "앱 이름을 입력하세요."
      : input.domainDescription.length === 0
        ? "이 앱에서 처리할 일을 적어 주세요."
        : Array.from(input.applicationName).length > 255
          ? "앱 이름은 255자까지 입력할 수 있습니다."
          : Array.from(input.domainDescription).length > 10000
            ? "업무 설명은 10,000자까지 입력할 수 있습니다."
            : null;

  const review = async () => {
    if (busy || invalid || current?.bundle || current?.failed) return;
    setReviewed(null);
    const plan = await planPilot.execute(input);
    if (plan) {
      setReviewed({
        form,
        plan,
        key: idempotencyKey("aip-pilot-generate", plan.slug),
      });
    }
  };

  const generate = async () => {
    if (busy || !current || current.bundle) return;
    const { plan, key } = current;
    const bundle = await generatePilot.execute({ plan, key });
    setReviewed((value) =>
      value?.key === key
        ? { ...value, bundle: bundle ?? undefined, failed: !bundle }
        : value,
    );
  };

  return {
    review,
    generate,
    invalid,
    canReview: !busy && !invalid && !current?.bundle && !current?.failed,
    stale,
    plan: current?.plan ?? null,
    bundle: current?.bundle,
    generationError: current?.failed ? generatePilot.error : null,
  };
}

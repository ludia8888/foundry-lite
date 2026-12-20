import type { ObjectFilter } from "@foundry-lite/sdk";
import type { FoundryLiteOntologyObjectView as View } from "@foundry-lite/sdk/react";
import type { ReactNode } from "react";

import { ErrorState } from "@/components/shared/ErrorState";
import { LoadingState } from "@/components/shared/LoadingState";

import { useLinkedFilter } from "../hooks/use-exploration-results";

interface LinkChartProps {
  fromTypeName: string;
  target: View;
  linkApiName: string;
  primary?: ObjectFilter;
  secondary?: ObjectFilter;
  isComparing: boolean;
  dataVersion: number;
  children: (left?: ObjectFilter, right?: ObjectFilter) => ReactNode;
}

export function LinkDistributionCard({
  fromTypeName,
  target,
  linkApiName,
  primary,
  secondary,
  isComparing,
  dataVersion,
  children,
}: LinkChartProps) {
  const origin = { fromTypeName, linkApiName, originId: "chart" };
  const left = useLinkedFilter(
    target,
    { ...origin, sourceFilter: primary },
    dataVersion,
  );
  const right = useLinkedFilter(
    target,
    isComparing ? { ...origin, sourceFilter: secondary } : null,
    dataVersion,
  );
  if (left.error)
    return (
      <ErrorState error={left.error} onRetry={left.reload} className="p-4" />
    );
  if (right.error)
    return (
      <ErrorState error={right.error} onRetry={right.reload} className="p-4" />
    );
  if (!left.data || (isComparing && !right.data))
    return <LoadingState rowCount={3} className="p-4" />;
  return children(left.data, right.data ?? undefined);
}

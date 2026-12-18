import { retryWithBackoff } from "@foundry-lite/sdk";
import { useScreenQuery, type ScreenQueryState } from "@/lib/use-screen-query";

export type ProjectsQueryState<TData> = ScreenQueryState<TData>;

/** Switching projects invalidates previous rows immediately, even for late server responses. */
export function useProjectsQuery<TData>(
  key: readonly unknown[],
  load: () => Promise<TData>,
): ProjectsQueryState<TData> {
  return useScreenQuery(key, () => retryWithBackoff(load));
}

import {
  normalizeFoundryLiteError,
  retryWithBackoff,
  type FoundryLiteApiError,
} from "@foundry-lite/sdk";
import type { FoundryLiteQueryState } from "@foundry-lite/sdk/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

/** Scope responses to this selection and discard late results on navigation. */
export function useLineageQuery<TData>(
  key: readonly unknown[],
  load: () => Promise<TData>,
  options: { enabled?: boolean } = {},
): FoundryLiteQueryState<TData> {
  const { enabled = true } = options;
  const [data, setData] = useState<TData | null>(null);
  const [error, setError] = useState<FoundryLiteApiError | null>(null);
  const [isLoading, setIsLoading] = useState(enabled);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [settledKey, setSettledKey] = useState<string | null>(null);
  const requestKey = useMemo(() => JSON.stringify(key), [key]);
  const generationRef = useRef(0);
  const hasDataRef = useRef(false);
  const loadRef = useRef(load);

  useEffect(() => {
    loadRef.current = load;
  }, [load]);

  const reload = useCallback(async (): Promise<TData | null> => {
    const generation = generationRef.current + 1;
    generationRef.current = generation;
    if (hasDataRef.current) setIsRefreshing(true);
    else setIsLoading(true);
    try {
      const nextData = await retryWithBackoff(() => loadRef.current());
      if (generationRef.current !== generation) return nextData;
      hasDataRef.current = true;
      setData(nextData);
      setSettledKey(requestKey);
      setError(null);
      return nextData;
    } catch (caught) {
      if (generationRef.current === generation) {
        setData(null);
        setSettledKey(requestKey);
        setError(normalizeFoundryLiteError(caught));
      }
      return null;
    } finally {
      if (generationRef.current === generation) {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    }
  }, [requestKey]);

  useEffect(() => {
    if (!enabled) {
      setSettledKey(null);
      return;
    }
    void reload();
    return () => {
      generationRef.current += 1;
    };
  }, [enabled, reload]);
  const current = enabled && settledKey === requestKey;
  return {
    data: current ? data : null,
    error: current ? error : null,
    isLoading: enabled && (!current || isLoading),
    isRefreshing: current && isRefreshing,
    requestId: current ? (error?.requestId ?? null) : null,
    retryable: current && !!error?.retryable,
    reload,
  };
}

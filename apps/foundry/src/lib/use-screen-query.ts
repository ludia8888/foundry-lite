import type { FoundryLiteApiError } from "@foundry-lite/sdk";
import { normalizeFoundryLiteError } from "@foundry-lite/sdk";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

export interface ScreenQueryState<TData> {
  data: TData | null;
  error: FoundryLiteApiError | null;
  isLoading: boolean;
  isRefreshing: boolean;
  requestId: string | null;
  retryable: boolean;
  reload: () => Promise<void>;
}

interface ScreenQueryOptions<TData> {
  enabled?: boolean;
  onSuccess?: (data: TData) => void;
}

/** 요청이 바뀌거나 화면을 떠나면 이전 응답이 새 조회 결과에 섞이지 않도록 한다. */
export function useScreenQuery<TData>(
  key: readonly unknown[],
  load: () => Promise<TData>,
  options: ScreenQueryOptions<TData> = {},
): ScreenQueryState<TData> {
  const { enabled = true, onSuccess } = options;
  const [data, setData] = useState<TData | null>(null);
  const [error, setError] = useState<FoundryLiteApiError | null>(null);
  const [isLoading, setIsLoading] = useState(enabled);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const requestKey = useMemo(() => JSON.stringify(key), [key]);

  const loadRef = useRef(load);
  loadRef.current = load;
  const onSuccessRef = useRef(onSuccess);
  onSuccessRef.current = onSuccess;
  const [resultKey, setResultKey] = useState<string | null>(null);
  const hasDataRef = useRef(false);
  const runSequenceRef = useRef(0);

  const reload = useCallback(async () => {
    const sequence = runSequenceRef.current + 1;
    runSequenceRef.current = sequence;
    if (hasDataRef.current) setIsRefreshing(true);
    else setIsLoading(true);
    try {
      const nextData = await loadRef.current();
      if (sequence !== runSequenceRef.current) return;
      setResultKey(requestKey);
      hasDataRef.current = true;
      setData(nextData);
      setError(null);
      onSuccessRef.current?.(nextData);
    } catch (caught) {
      if (sequence !== runSequenceRef.current) return;
      setResultKey(requestKey);
      setData(null);
      hasDataRef.current = false;
      setError(normalizeFoundryLiteError(caught));
    } finally {
      if (sequence === runSequenceRef.current) {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    }
  }, [requestKey]);

  useEffect(() => {
    if (!enabled) {
      setResultKey(null);
      hasDataRef.current = false;
      return;
    }
    void reload();
    return () => {
      runSequenceRef.current += 1;
    };
  }, [enabled, reload]);

  const current = resultKey === requestKey && enabled;
  return {
    data: current ? data : null,
    error: current ? error : null,
    isLoading: enabled && (!current || isLoading),
    isRefreshing: current && isRefreshing,
    requestId: current ? (error?.requestId ?? null) : null,
    retryable: current && (error?.retryable ?? false),
    reload,
  };
}

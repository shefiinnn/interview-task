import { useEffect, useState } from "react";
import { api, errorMessage } from "./api";

type RequestState<T> = { path: string; version: number; data?: T; error?: string };

export function useApi<T>(path: string | null) {
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<RequestState<T> | null>(null);
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    api<T>(path, { signal: controller.signal }).then(
      data => { if (!controller.signal.aborted) setResult({ path, version, data }); },
      error => { if (!controller.signal.aborted) setResult({ path, version, error: errorMessage(error) }); },
    );
    return () => controller.abort();
  }, [path, version]);
  const current = path && result?.path === path && result.version === version ? result : null;
  return {
    data: current?.data,
    error: current?.error,
    loading: Boolean(path && !current),
    reload: () => setVersion(value => value + 1),
  };
}

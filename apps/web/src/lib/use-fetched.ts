// Reading JSON from Core in a component: once, or again every so often while the page is shown.
import { useCallback, useEffect, useState } from "react";

/**
 * `url`'s JSON, read now, when `again` changes and, with `every` (ms), that often while the page is visible; `reload`
 * reads it at once. The last answer stays until the next one. Undefined until the first, and for no `url`; `failed`
 * while the last read got no answer.
 */
export function useFetched<T>(
  url: string | undefined,
  every = 0,
  again?: unknown,
): { value: T | undefined; failed: boolean; reload: () => void } {
  const [state, setState] = useState<{ url: string; value: T }>();
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: tick and again ask for a fresh read.
  useEffect(() => {
    if (url === undefined) return;
    let live = true;
    const read = async () => {
      const response = await fetch(url).catch(() => undefined);
      if (!live) return;
      setFailed(response?.ok !== true);
      if (response?.ok !== true) return;
      const value = (await response.json()) as T;
      if (live) setState({ url, value });
    };
    void read();
    if (every <= 0)
      return () => {
        live = false;
      };
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void read();
    }, every);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [url, every, tick, again]);
  const reload = useCallback(() => setTick((value) => value + 1), []);
  return {
    value: state !== undefined && state.url === url ? state.value : undefined,
    failed,
    reload,
  };
}

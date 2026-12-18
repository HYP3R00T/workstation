// Reading JSON from Core in a component: once, or again every so often while the page is shown.
import { useCallback, useEffect, useState } from "react";

/**
 * `url`'s JSON, read now and, with `every` (ms), again that often while the page is visible; `reload` reads it at
 * once. Undefined until the first answer, and for no `url`.
 */
export function useFetched<T>(
  url: string | undefined,
  every = 0,
): { value: T | undefined; reload: () => void } {
  const [state, setState] = useState<{ url: string; value: T }>();
  const [tick, setTick] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: tick asks for a fresh read.
  useEffect(() => {
    if (url === undefined) return;
    let live = true;
    const read = async () => {
      if (document.visibilityState !== "visible") return;
      const response = await fetch(url).catch(() => undefined);
      if (response?.ok !== true || !live) return;
      const value = (await response.json()) as T;
      if (live) setState({ url, value });
    };
    void read();
    if (every <= 0)
      return () => {
        live = false;
      };
    const timer = setInterval(() => void read(), every);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [url, every, tick]);
  const reload = useCallback(() => setTick((value) => value + 1), []);
  return {
    value: state !== undefined && state.url === url ? state.value : undefined,
    reload,
  };
}

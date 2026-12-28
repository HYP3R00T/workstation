// Reading JSON from Core in a component: once, or again every so often while the page is shown.
import { useCallback, useEffect, useRef, useState } from "react";
import { keptAnswer, readAnswer, shareAnswer } from "./kept-answers.ts";

/**
 * `url`'s JSON, read now, when `again` changes and, with `every` (ms), that often while the page is visible; `reload`
 * reads it at once. The last answer stays until the next one, also when the page was left and is opened again soon.
 * Undefined until the first, and for no `url`; `failed` while the last read got no answer. `onAnswer` is told of every
 * answer, also one that says the same again, with when it was asked for.
 */
export function useFetched<T>(
  url: string | undefined,
  every = 0,
  again?: unknown,
  onAnswer?: (value: T, askedAt: number) => void,
): { value: T | undefined; failed: boolean; reload: () => void } {
  const [state, setState] = useState<
    { url: string; text: string; value: T } | undefined
  >(() => shownOf<T>(url));
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  const opened = useRef<string>(undefined);
  // Another address: what is kept of it shows at once, not after a first draw without it.
  if (url !== undefined && state?.url !== url) {
    const kept = shownOf<T>(url);
    if (kept !== undefined) setState(kept);
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: tick and again ask for a fresh read; onAnswer is not one to.
  useEffect(() => {
    if (url === undefined) return;
    let live = true;
    const read = async (reading: ReturnType<typeof readAnswer>) => {
      const answer = await reading;
      if (!live) return;
      setFailed(answer === undefined);
      if (answer === undefined) return;
      const { text, value } = answer;
      onAnswer?.(value as T, answer.askedAt);
      setState((before) =>
        before?.url === url && before.text === text
          ? before
          : { url, text, value: value as T },
      );
    };
    // The first read may be one under way; every later one, as after a change, is new.
    void read(opened.current === url ? readAnswer(url) : shareAnswer(url));
    opened.current = url;
    if (every <= 0)
      return () => {
        live = false;
      };
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void read(readAnswer(url));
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

function shownOf<T>(url: string | undefined) {
  const kept = keptAnswer(url);
  return url === undefined || kept === undefined
    ? undefined
    : { url, text: kept.text, value: kept.value as T };
}

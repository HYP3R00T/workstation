// What a widget that is a file reads of Workstation or of its studio, and where its links lead. It has no network, so what it reads stays in it; a
// link leads only to a place in the app, or to an address that came with its data, never to one it put together.
import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { placeOf } from "@/features/apps/navigation/places.ts";
import { leadsOut } from "@/features/apps/studios/frame-paths.ts";
import { listen } from "@/features/apps/studios/runtime.ts";
import { request } from "@/lib/api.ts";
import { usePlanChanges } from "@/state/core/machine.ts";
import { WidgetPlaceContext } from "./place.ts";

const EVERY_MS = 60_000;
/** Changes in the workspace come in bursts while agents work. */
const QUIET_MS = 1_000;
/** Whether it is one of Workstation's own; the others are the routes of the widget's studio. */
export const isApp = (path: string) => path.startsWith("/api/");
/** These follow the workspace, whose changes the page is told of at once. */
const LIVE = /^\/api\/(workspace|activity)(\?|$)/;
/** Core says when this one changed. */
const PLANS = /^\/api\/usage\/subscriptions(\?|$)/;

/**
 * Reads each of `paths` now and as it changes, and tells the frame. Returns what was read, as text, and why nothing may
 * be read here when Core refuses it.
 */
export function useWidgetReads(
  paths: readonly string[],
  /** Where Core answers one. */
  address: (path: string) => string,
  tell: (message: object) => void,
  /** The studio the widget is from. */
  studio?: string,
): {
  known: () => readonly string[];
  refused: string | undefined;
  /** What went wrong in the studio when it was asked. */
  failed: string | undefined;
} {
  const { workspace } = useContext(WidgetPlaceContext);
  const texts = useRef(new Map<string, string>());
  const [no, setNo] = useState<Readonly<Record<string, string>>>({});
  /** What a studio answers is read again only when it says that it changed: asking it more often would keep it awake. */
  const old = useRef(new Set<string>());
  const read = useCallback(
    async (path: string) => {
      if (document.visibilityState !== "visible") return;
      if (!isApp(path)) {
        if (texts.current.has(path) && !old.current.has(path)) return;
        old.current.delete(path);
      }
      const answer = await request<unknown>("GET", address(path));
      if (!answer.ok) {
        if (answer.status === 403 || !isApp(path))
          setNo((now) => ({ ...now, [path]: answer.problem }));
        return;
      }
      setNo((now) => {
        const { [path]: was, ...others } = now;
        return was === undefined ? now : others;
      });
      const { value } = answer;
      const text = JSON.stringify(value);
      if (value === undefined || texts.current.get(path) === text) return;
      texts.current.set(path, text);
      tell({ read: { path, value } });
    },
    [tell, address],
  );
  useEffect(() => {
    if (studio === undefined) return;
    return listen(studio, (type) => {
      if (type !== "data") return;
      for (const path of paths)
        if (!isApp(path)) {
          old.current.add(path);
          void read(path);
        }
    });
  }, [studio, paths, read]);
  useEffect(() => {
    const all = () => {
      for (const path of paths) void read(path);
    };
    all();
    const timer = setInterval(all, EVERY_MS);
    document.addEventListener("visibilitychange", all);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", all);
    };
  }, [paths, read]);
  const live = paths.some((path) => LIVE.test(path));
  const soon = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(soon.current), []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a change of the workspace is the reason
  useEffect(() => {
    if (!live || soon.current !== undefined) return;
    soon.current = setTimeout(() => {
      soon.current = undefined;
      for (const path of paths) if (LIVE.test(path)) void read(path);
    }, QUIET_MS);
  }, [live, workspace, paths, read]);
  const plans = usePlanChanges();
  useEffect(() => {
    if (plans === 0) return;
    for (const path of paths) if (PLANS.test(path)) void read(path);
  }, [plans, paths, read]);
  return {
    known: useCallback(() => [...texts.current.values()], []),
    refused: paths.every((path) => isApp(path) && path in no)
      ? no[paths[0] ?? ""]
      : undefined,
    failed: Object.entries(no).find(([path]) => !isApp(path))?.[1],
  };
}

/** Opens a place in the app, or an address found in `known`; returns why not. */
export function go(
  address: string,
  known: readonly string[],
): string | undefined {
  if (address.startsWith("#/") && placeOf(address) !== undefined) {
    location.hash = address;
    return undefined;
  }
  if (!leadsOut(address, known)) return "This link is not from its data.";
  window.open(address, "_blank", "noopener,noreferrer");
  return undefined;
}

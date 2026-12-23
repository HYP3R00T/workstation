// What an own widget reads of Workstation, and where its links lead. It has no network, so what it reads stays in it; a
// link leads only to a place in the app, or to an address that came with its data, never to one it put together.
import { useCallback, useContext, useEffect, useRef } from "react";
import { placeOf } from "@/features/navigation/places.ts";
import { leadsOut } from "@/features/studios/frame-paths.ts";
import { read as fetchJson } from "@/lib/api.ts";
import { WidgetPlaceContext } from "./place.ts";

const EVERY_MS = 60_000;
/** Changes in the workspace come in bursts while agents work. */
const QUIET_MS = 1_000;
/** These follow the workspace, whose changes the page is told of at once. */
const LIVE = /^\/api\/(workspace|activity)(\?|$)/;

/** Reads each of `paths` now and as it changes, and tells the frame; returns what was read, as text. */
export function useWidgetReads(
  paths: readonly string[],
  tell: (message: object) => void,
): () => readonly string[] {
  const { workspace } = useContext(WidgetPlaceContext);
  const texts = useRef(new Map<string, string>());
  const read = useCallback(
    async (path: string) => {
      if (document.visibilityState !== "visible") return;
      const value = await fetchJson<unknown>(path);
      const text = JSON.stringify(value);
      if (value === undefined || texts.current.get(path) === text) return;
      texts.current.set(path, text);
      tell({ read: { path, value } });
    },
    [tell],
  );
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
  return useCallback(() => [...texts.current.values()], []);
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

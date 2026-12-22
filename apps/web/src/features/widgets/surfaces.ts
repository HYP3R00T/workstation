// Where the widgets sit: Core's word, and the moves that change it. A change shows at once, and Core's answer settles it.
import type { Placed, WidgetState } from "@workstation/protocol";
import { useSyncExternalStore } from "react";
import { call } from "@/lib/api.ts";

let state: WidgetState | undefined;
const listeners = new Set<() => void>();

/** Takes what Core says of the widgets, from the app's stream. */
export function showWidgets(next: WidgetState): void {
  state = next;
  for (const listener of listeners) listener();
}

/** Undefined until Core has said. */
export function useWidgetState(): WidgetState | undefined {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}

/** Arranges a surface, or with no layout puts it back to how it starts; resolves to the problem, if there is one. */
export async function arrange(
  surface: string,
  layout?: readonly Placed[],
): Promise<string | undefined> {
  const before = state;
  if (before === undefined) return undefined;
  const { [surface]: _was, ...others } = before.surfaces;
  const mine = {
    ...before,
    surfaces:
      layout === undefined ? others : { ...others, [surface]: [...layout] },
  };
  showWidgets(mine);
  const problem = await call("PUT", "/api/surfaces", { surface, layout });
  // Only what is still mine is taken back: Core may have said something newer.
  if (problem !== undefined && state === mine) showWidgets(before);
  return problem;
}

// What Core says of the widgets: where they sit, the owner's own ones and their data. A change of place shows at once,
// and Core's answer settles it.
import {
  OWN_WIDGET,
  type Placed,
  type WidgetState,
} from "@workstation/protocol";
import { useSyncExternalStore } from "react";
import { call } from "@/lib/api.ts";

let state: WidgetState | undefined;
const data = new Map<string, unknown>();
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Takes what Core says of the widgets, from the app's stream. */
export function showWidgets(next: WidgetState): void {
  state = next;
  for (const listener of listeners) listener();
}

/** Takes new data of one of the owner's own widgets. */
export function showWidgetData(id: string, next: unknown): void {
  data.set(id, next);
  for (const listener of listeners) listener();
}

export function useWidgetData(id: string): unknown {
  return useSyncExternalStore(subscribe, () => data.get(id));
}

/** Undefined until Core has said. */
export function useWidgetState(): WidgetState | undefined {
  return useSyncExternalStore(subscribe, () => state);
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

/** The address of one of the owner's own widgets, by its ID. */
export const widgetPath = (id: string, part = ""): string =>
  `/api/widgets/${id.slice(OWN_WIDGET.length)}${part}`;

export const originalWidget = (id: string): Promise<string | undefined> =>
  call("POST", widgetPath(id, "/original"));

export const deleteWidget = (id: string): Promise<string | undefined> =>
  call("DELETE", widgetPath(id));

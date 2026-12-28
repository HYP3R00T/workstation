// Whether an update runs, for every place that shows one: the status bar with its hover card, and Preferences. It is true
// from the click on, before Core has answered, so all of them change in the same moment.
import { createStore } from "@/lib/store.ts";

export const updating = createStore(false);

/** The click is on its way to Core. */
let isAsking = false;
/** When Core said that it started: what was asked before that knows nothing of it. */
let startedAt = Number.NEGATIVE_INFINITY;

/** What Core says of it, with when it was asked. */
export function heardOfUpdate(running: boolean, askedAt: number): void {
  if (!isAsking && askedAt > startedAt) updating.set(running);
}

/** Starts an update with `ask`, which gives why Core refused. Then nothing runs after all. */
export async function startUpdating(
  ask: () => Promise<string | undefined>,
): Promise<string | undefined> {
  isAsking = true;
  updating.set(true);
  const refused = await ask();
  isAsking = false;
  startedAt = Date.now();
  if (refused !== undefined) updating.set(false);
  return refused;
}

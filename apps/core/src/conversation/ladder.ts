// The model ladder: which model a coordinator's worker starts on, read from the outcome ledger (work.ts). The rungs are
// the models in the owner's picker, cheapest first by list price. A worker starts on the cheapest rung below its
// parent's model that has held quality for its kind of work; with no such evidence it keeps the parent's model. A
// failed grade (grade.ts) moves it one rung up. See docs/discovery/outcomes-and-models.md.
import type { WorkItem, WorkKind } from "@workstation/protocol";

/** One model in the picker, as "provider/model", with its list price per million tokens in and out together. */
export type Rung = { ref: string; cost: number };

/** How far back the ledger counts, how many finished rows make evidence, and the share that must be good or ok. */
const WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
const EVIDENCE = 3;
const HOLDS = 0.8;

/** The picker's models cheapest first, the picker's order breaking ties. */
export function rungsOf(models: readonly Rung[]): Rung[] {
  return models
    .map((rung, index) => ({ rung, index }))
    .sort((a, b) => a.rung.cost - b.rung.cost || a.index - b.index)
    .map((item) => item.rung);
}

/** Whether `ref` has done enough work of this kind lately, and well enough, to be trusted with more. */
export function holds(
  work: readonly WorkItem[],
  kind: WorkKind,
  ref: string,
  now: number,
): boolean {
  const done = work.filter(
    (item) =>
      item.kind === kind &&
      item.model === ref &&
      item.outcome !== undefined &&
      now - item.updatedAt <= WINDOW_MS,
  );
  if (done.length < EVIDENCE) return false;
  const kept = done.filter(
    (item) => item.outcome === "good" || item.outcome === "ok",
  ).length;
  return kept / done.length >= HOLDS;
}

/** The model a worker starts on: the cheapest rung below `current` that holds for `kind`, or `current`. */
export function startingRung(
  rungs: readonly Rung[],
  work: readonly WorkItem[],
  kind: WorkKind,
  current: string,
  now: number,
): string {
  const at = rungs.find((rung) => rung.ref === current);
  if (at === undefined) return current;
  return (
    rungs.find(
      (rung) => rung.cost < at.cost && holds(work, kind, rung.ref, now),
    )?.ref ?? current
  );
}

/** One rung up from `current`: the next dearer model in the picker, or undefined at the top or off the ladder. */
export function nextRung(
  rungs: readonly Rung[],
  current: string,
): string | undefined {
  const at = rungs.find((rung) => rung.ref === current);
  if (at === undefined) return undefined;
  return rungs.find((rung) => rung.cost > at.cost)?.ref;
}

// The readings of the computer's load that this page knows, for the lines in the status bar and its pop-up. Every answer
// about the machine brings the last half minute, and the pop-up fills in the five minutes before. They are kept outside
// React, because the lines are drawn many times a second and nothing else needs to be.
import type { LoadSample, MachineLoad } from "@workstation/protocol";

const KEEP = 5 * 60_000;
/** An older Core sends no readings, and looks every five seconds. */
const OLD_EVERY = 4900;
/** A newest reading older than this, or from the future, means that Core's clock is not this one's. */
const LATE = 3000;

let readings: readonly LoadSample[] = [];
/** How far this clock is ahead of Core's. */
let ahead = 0;

/** Oldest first. */
export const loadReadings = () => readings;

/** Now, by the clock of the readings. */
export const readingTime = (now = Date.now()) => now - ahead;

/** Both lists as one, each moment once, oldest first and no more than five minutes. */
export function joined(
  one: readonly LoadSample[],
  other: readonly LoadSample[],
): LoadSample[] {
  const all = new Map([...one, ...other].map((item) => [item.at, item]));
  const list = [...all.values()].sort((a, b) => a.at - b.at);
  const from = (list.at(-1)?.at ?? 0) - KEEP;
  return list.filter(({ at }) => at > from);
}

export function addReadings(more: readonly LoadSample[]): void {
  readings = joined(readings, more);
}

/** What an answer about the machine says of its load. */
export function takeLoad(
  { recent, cpu, memoryUsed: memory }: MachineLoad,
  now = Date.now(),
): void {
  if (recent === undefined) {
    if (now - (readings.at(-1)?.at ?? 0) >= OLD_EVERY)
      addReadings([{ at: now, cpu, memory }]);
    return;
  }
  const newest = recent.at(-1);
  if (newest === undefined) return;
  const age = readingTime(now) - newest.at;
  if (age < 0 || age > LATE) ahead += age;
  addReadings(recent);
}

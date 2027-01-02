// How long a download still takes, from how it went in the last half minute.

/** A moment and how much was there then, from 0 to 1. */
export type Look = { at: number; share: number };

/** What of the looks still counts for the speed. */
const RECENT_MS = 30_000;
/** Less than this says little: a download starts slowly, or in a rush. */
const ENOUGH_MS = 4_000;

/** The looks with the new one; those of an earlier download or too long ago are left out. */
export function looked(looks: readonly Look[], now: Look): Look[] {
  const before = looks.at(-1);
  if (before !== undefined && now.share < before.share) return [now];
  return [...looks.filter(({ at }) => now.at - at <= RECENT_MS), now];
}

/** Such as "about 2 min left"; undefined while it cannot be told. */
export function timeLeft(looks: readonly Look[]): string | undefined {
  const [first, last] = [looks[0], looks.at(-1)];
  if (first === undefined || last === undefined) return undefined;
  const took = last.at - first.at;
  const came = last.share - first.share;
  if (took < ENOUGH_MS || came <= 0) return undefined;
  const seconds = ((1 - last.share) * took) / came / 1000;
  if (seconds < 50) return "less than a minute left";
  const minutes = Math.round(seconds / 60);
  return minutes < 90
    ? `about ${Math.max(1, minutes)} min left`
    : `about ${Math.round(minutes / 60)} hours left`;
}

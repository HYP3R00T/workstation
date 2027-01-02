// The line of the computer's load: a curve through every reading, which never goes past one, so what moves between two
// of them is no more than the way from the one to the other.

/** One reading: when, and the share in percent. */
export type Point = { at: number; share: number };

/** Two readings further apart have a gap between them, as after sleep: the line breaks. */
const GAP = 15_000;
/** How often the page asks Core, and a little for the answer. */
const ASKED = 1250;

const gapAfter = (points: readonly Point[], index: number): boolean => {
  const [one, next] = [points[index], points[index + 1]];
  return one === undefined || next === undefined || next.at - one.at > GAP;
};

/** How steep the curve is at a reading, per millisecond; level where the readings turn, and at an end. */
function slope(points: readonly Point[], index: number): number {
  const [before, here, after] = [
    points[index - 1],
    points[index],
    points[index + 1],
  ];
  if (before === undefined || here === undefined || after === undefined)
    return 0;
  if (gapAfter(points, index - 1) || gapAfter(points, index)) return 0;
  const a = (here.share - before.share) / (here.at - before.at);
  const b = (after.share - here.share) / (after.at - here.at);
  return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
}

/** The index of the last reading at or before a moment; -1 before the first. */
function lastBefore(points: readonly Point[], at: number): number {
  let low = 0;
  let high = points.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((points[middle]?.at ?? 0) <= at) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}

/** The curve's value at a moment; undefined before the first reading, after the last and in a gap. */
export function shareAt(
  points: readonly Point[],
  at: number,
): number | undefined {
  const index = lastBefore(points, at);
  const [one, next] = [points[index], points[index + 1]];
  if (one === undefined) return undefined;
  if (one.at === at) return one.share;
  if (next === undefined || gapAfter(points, index)) return undefined;
  const long = next.at - one.at;
  const u = (at - one.at) / long;
  const [u2, u3] = [u * u, u * u * u];
  return (
    (2 * u3 - 3 * u2 + 1) * one.share +
    (u3 - 2 * u2 + u) * long * slope(points, index) +
    (3 * u2 - 2 * u3) * next.share +
    (u3 - u2) * long * slope(points, index + 1)
  );
}

/** How often Core looks: each second, or each five in an older one. */
export function everyOf(points: readonly Point[]): number {
  const [one, last] = [points.at(-2), points.at(-1)];
  return one !== undefined && last !== undefined && last.at - one.at > 3000
    ? 5000
    : 1000;
}

/**
 * The moment at the head of the line: so late that the reading after the next one is known too, which the curve needs.
 * With less motion, the reading before it, so the line steps. It never goes past what is known.
 */
export function headOf(
  points: readonly Point[],
  now: number,
  still = false,
): number | undefined {
  const last = points.at(-1);
  if (last === undefined) return undefined;
  const at = Math.min(last.at, now - 2 * everyOf(points) - ASKED);
  return still ? points[lastBefore(points, at)]?.at : at;
}

/** A level that follows a jumping share slowly, so that a short peak does not change the colour. */
export const steadied = (
  before: number | undefined,
  share: number,
  seconds: number,
): number =>
  before === undefined
    ? share
    : before + (share - before) * Math.min(1, seconds * 2);

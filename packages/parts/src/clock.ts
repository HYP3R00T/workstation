// Times in a video or a sound, in seconds, and the steps a ruler shows them in.

/** 75.32 seconds as "1:15.3", or with no parts of a second "1:15". */
export function clock(seconds: number, parts = 0): string {
  const factor = 10 ** parts;
  const all = Math.max(0, Math.round(seconds * factor));
  const whole = Math.floor(all / factor);
  const two = (value: number) => String(value).padStart(2, "0");
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor(whole / 60) % 60;
  const rest =
    parts === 0 ? "" : `.${String(all % factor).padStart(parts, "0")}`;
  return hours > 0
    ? `${hours}:${two(minutes)}:${two(whole % 60)}${rest}`
    : `${minutes}:${two(whole % 60)}${rest}`;
}

const STEPS = [
  0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600,
];

/** How far apart a ruler's marks are, in seconds, for each to have `room` px. */
export const rulerStep = (pxPerSecond: number, room = 64): number =>
  STEPS.find((step) => step * pxPerSecond >= room) ?? 7200;

/** The nearest of `points` within `reach`, or the time as it is. */
export function snapped(
  time: number,
  points: readonly number[],
  reach: number,
): number {
  let best = time;
  let far = reach;
  for (const point of points) {
    const away = Math.abs(point - time);
    if (away <= far) {
      best = point;
      far = away;
    }
  }
  return best;
}

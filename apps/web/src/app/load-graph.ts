// The lines of the CPU and memory graphs: samples placed by their time in the last five minutes.
import type { LoadSample } from "@workstation/protocol";

/** What the graphs cover. */
export const SPAN = 5 * 60_000;
/** Two samples further apart than this have a gap between them, as after sleep: the line breaks. */
const GAP = 15_000;

/** How far along the graph a time is, from 0 (five minutes ago) to 1 (now). */
export const along = (at: number, now: number) => 1 - (now - at) / SPAN;

/** The line as SVG path data in a `width` by `height` box, values from 0 to `max`. */
export function linePath(
  samples: readonly LoadSample[],
  value: (sample: LoadSample) => number,
  max: number,
  now: number,
  width: number,
  height: number,
): string {
  return samples
    .map((sample, index) => {
      const before = samples[index - 1];
      const start = before === undefined || sample.at - before.at > GAP;
      const x = Math.max(0, along(sample.at, now)) * width;
      const y = height - Math.min(1, value(sample) / max) * height;
      return `${start ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join("");
}

/** The sample nearest to a place along the graph (0 to 1). */
export function nearest(
  samples: readonly LoadSample[],
  place: number,
  now: number,
): LoadSample | undefined {
  let best: LoadSample | undefined;
  for (const sample of samples)
    if (
      best === undefined ||
      Math.abs(along(sample.at, now) - place) <
        Math.abs(along(best.at, now) - place)
    )
      best = sample;
  return best;
}

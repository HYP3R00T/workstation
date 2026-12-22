// The numbers behind a chart: round axis steps, and labels that fit.

/** Round ticks from at most `low` to at least `high`, about `count` of them. */
export function ticksFor(low: number, high: number, count = 4): number[] {
  if (low === high) return ticksFor(Math.min(0, low), Math.max(1, high), count);
  const rough = (high - low) / count;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step =
    [1, 2, 2.5, 5, 10].map((n) => n * power).find((n) => n >= rough) ??
    10 * power;
  const first = Math.floor(low / step);
  const last = Math.ceil(high / step);
  return Array.from({ length: last - first + 1 }, (_, n) =>
    Number(((first + n) * step).toPrecision(12)),
  );
}

/** Every how many labels one is shown, so that they do not touch. */
export function labelEvery(
  labels: readonly string[],
  width: number,
  letter = 6.5,
): number {
  const longest = Math.max(...labels.map((label) => label.length)) * letter;
  return Math.max(1, Math.ceil((longest + 12) / (width / labels.length)));
}

const compact = new Intl.NumberFormat(undefined, {
  notation: "compact",
  maximumFractionDigits: 2,
});

export const shortNumber = (value: number): string =>
  Math.abs(value) >= 10_000
    ? compact.format(value)
    : value.toLocaleString(undefined, { maximumFractionDigits: 3 });

// Where each fill of the context bar ends.

/** Where each part's fill ends: the running total of the parts up to and including it, as a share of the scale. */
export function layersOf(
  parts: readonly { tokens: number }[],
  scale: number,
): number[] {
  let sum = 0;
  return parts.map((part) => {
    sum += part.tokens;
    return Math.min(1, scale > 0 ? sum / scale : 0);
  });
}

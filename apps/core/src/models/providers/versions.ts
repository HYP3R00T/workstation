// Which of two versions of a model family is newer, read from their ids.

/** The numbers in an id, for "newest": claude-opus-5-5 is [5, 5]. A dated snapshot's 8-digit date never wins. */
function version(id: string): number[] {
  return (id.match(/\d+/g) ?? []).map(Number).filter((part) => part < 1e7);
}

export function newer(a: string, b: string): boolean {
  const left = version(a);
  const right = version(b);
  for (let at = 0; at < Math.max(left.length, right.length); at++) {
    const difference = (left[at] ?? -1) - (right[at] ?? -1);
    if (difference !== 0) return difference > 0;
  }
  return a < b;
}

/** The newest of `ids` in a family. */
export function newestOf(
  family: RegExp,
  ids: readonly string[],
): string | undefined {
  return ids
    .filter((id) => family.test(id))
    .reduce<string | undefined>(
      (best, id) => (best === undefined || newer(id, best) ? id : best),
      undefined,
    );
}

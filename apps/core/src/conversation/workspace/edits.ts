// Small edits the workspace changes share.

/** `items` with the one called `id` changed. */
export function replaced<T extends { id: string | number }>(
  items: readonly T[],
  id: T["id"],
  next: T | ((item: T) => T),
): T[] {
  return items.map((item) =>
    item.id !== id ? item : typeof next === "function" ? next(item) : next,
  );
}

/** Sets something's own instructions from a patch: undefined leaves them, blank text removes them. */
export function setInstructions(
  target: { instructions?: string | undefined },
  text: string | undefined,
): void {
  if (text === undefined) return;
  if (text.trim() === "") delete target.instructions;
  else target.instructions = text;
}

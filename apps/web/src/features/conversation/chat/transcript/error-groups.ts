// Errors in a turn, grouped so a run of the same failure is one row: what it is in plain words, with the raw text kept
// behind the row. The same error repeated, or one that differs only in numbers and ids (a request ID,
// a retry-after), counts as one.
import { type Failure, failureOf } from "@workstation/protocol";

/** The error without its numbers, ids and spacing, so near-identical ones compare equal. */
export function signature(text: string): string {
  return text
    .toLowerCase()
    .replace(/[0-9a-f]{8,}/g, "#")
    .replace(/\d+(\.\d+)?/g, "#")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 240);
}

export type ErrorEntry = { id: number; error: string };

export type ErrorGroup = Failure & {
  key: string;
  /** How many times it happened in a row. */
  count: number;
  /** The newest one's text, shown raw when the row opens. */
  text: string;
  firstId: number;
  lastId: number;
};

/** Runs of the same error, in order. */
export function groupErrors(entries: readonly ErrorEntry[]): ErrorGroup[] {
  const groups: (ErrorGroup & { sig: string })[] = [];
  for (const entry of entries) {
    const sig = signature(entry.error);
    const last = groups.at(-1);
    if (last !== undefined && last.sig === sig) {
      last.count += 1;
      last.text = entry.error;
      last.lastId = entry.id;
      continue;
    }
    groups.push({
      ...failureOf(entry.error),
      sig,
      key: `${entry.id}-error`,
      count: 1,
      text: entry.error,
      firstId: entry.id,
      lastId: entry.id,
    });
  }
  return groups.map(({ sig: _sig, ...group }) => group);
}

/**
 * Whether a group of errors was followed by an answer: a later item of the turn that has text and no error. Such a
 * group is history, shown quietly.
 */
export function answeredAfter(
  group: Pick<ErrorGroup, "lastId">,
  items: readonly {
    id: number;
    hasText: boolean;
    error: string | undefined;
  }[],
): boolean {
  return items.some(
    (item) =>
      item.id > group.lastId && item.hasText && item.error === undefined,
  );
}

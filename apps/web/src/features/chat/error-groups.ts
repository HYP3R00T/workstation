// Errors in a turn, grouped so a run of the same failure is one row: what kind it is (a provider rate limit, a server
// fault, a refused sign-in, anything else), whether trying again may help, and a short human summary to show first, with
// the raw text kept behind the row. The same error repeated, or one that differs only in numbers and ids (a request ID,
// a retry-after), counts as one.

export type ErrorKind =
  | "rate-limit"
  | "overloaded"
  | "server"
  | "auth"
  | "other";

export type ErrorInfo = {
  kind: ErrorKind;
  /** Another attempt may succeed: rate limits and server-side faults. */
  retryable: boolean;
  summary: string;
};

/** What an error text says about itself. */
export function classifyError(text: string): ErrorInfo {
  const lower = text.toLowerCase();
  if (
    /\b429\b|rate.?limit|resource_exhausted|too many requests|quota/.test(lower)
  )
    return {
      kind: "rate-limit",
      retryable: true,
      summary: "Provider rate-limited",
    };
  if (/overloaded|\b529\b|capacity/.test(lower))
    return {
      kind: "overloaded",
      retryable: true,
      summary: "Provider overloaded",
    };
  if (
    /\b(500|502|503|504)\b|internal server error|bad gateway|unavailable|timed? ?out|timeout/.test(
      lower,
    )
  )
    return {
      kind: "server",
      retryable: true,
      summary: "Provider had a server error",
    };
  if (
    /\b(401|403)\b|unauthori[sz]ed|forbidden|invalid.{0,20}(api )?key|sign.?in/.test(
      lower,
    )
  )
    return {
      kind: "auth",
      retryable: false,
      summary: "Provider refused the sign-in",
    };
  const first = text.trim().split("\n")[0] ?? "";
  return {
    kind: "other",
    retryable: false,
    summary: first.length > 90 ? `${first.slice(0, 89)}…` : first || "Error",
  };
}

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

export type ErrorGroup = ErrorInfo & {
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
      ...classifyError(entry.error),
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

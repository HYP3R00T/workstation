// What providers say of a subscription's plan in their answers: how much of each window is used, and that it ran out.
export type Response = { status: number; headers: Record<string, string> };

/** In a response: which of the provider's accounts it came from. */
export const ACCOUNT_HEADER = "x-workstation-account";

/** A window the provider reported: its length, the share used and when it starts over. */
export type PlanWindow = {
  hours: number;
  usedPercent: number;
  resetsAt?: number;
};

const MINUTE = 60_000;
export const WEEK_HOURS = 7 * 24;
/** Without a reset time from the provider, its next request is tried again after this long. */
const TRY_AGAIN = 30 * MINUTE;
/** A provider asking to wait this long is out of allowance, not briefly busy. */
const LONG_WAIT = 10 * MINUTE;

const number = (value: unknown): number | undefined => {
  const parsed =
    typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof parsed === "number" && Number.isFinite(parsed)
    ? parsed
    : undefined;
};

function planWindow(
  hours: number | undefined,
  usedPercent: number | undefined,
  resetSeconds: number | undefined,
): PlanWindow[] {
  if (hours === undefined || usedPercent === undefined) return [];
  return [
    {
      hours,
      usedPercent,
      ...(resetSeconds === undefined ? {} : { resetsAt: resetSeconds * 1000 }),
    },
  ];
}

/** The plan's windows in an answer's headers: Claude's, or ChatGPT's through its Codex sign-in. Empty when absent. */
export function windowsInHeaders(
  headers: Record<string, string>,
): PlanWindow[] {
  const claude = (["5h", "7d"] as const).flatMap((key) => {
    const share = number(
      headers[`anthropic-ratelimit-unified-${key}-utilization`],
    );
    return planWindow(
      key === "5h" ? 5 : WEEK_HOURS,
      share === undefined ? undefined : share * 100,
      number(headers[`anthropic-ratelimit-unified-${key}-reset`]),
    );
  });
  const chatgpt = ["primary", "secondary"].flatMap((key) => {
    const minutes = number(headers[`x-codex-${key}-window-minutes`]);
    return planWindow(
      minutes ? minutes / 60 : undefined,
      number(headers[`x-codex-${key}-used-percent`]),
      number(headers[`x-codex-${key}-reset-at`]),
    );
  });
  return [...claude, ...chatgpt];
}

/** The same windows in the rate-limit event ChatGPT's Codex service sends in its stream. */
export function windowsInEvent(event: unknown): PlanWindow[] {
  const found = event as {
    type?: string;
    rate_limits?: Record<string, Record<string, unknown> | null>;
  } | null;
  if (found?.type !== "codex.rate_limits") return [];
  return ["primary", "secondary"].flatMap((key) => {
    const item = found.rate_limits?.[key];
    const minutes = number(item?.window_minutes);
    return planWindow(
      minutes ? minutes / 60 : undefined,
      number(item?.used_percent),
      number(item?.reset_at),
    );
  });
}

/** Claude Code says "You've hit your session limit", or weekly. */
const LIMIT = /usage[_ ]limit|(hit|reached) your (\S+ )?limit/i;

/**
 * When a failed request ran into the subscription's limit: until when it lasts, and whether the provider said so.
 * Undefined for any other failure, a short rate limit included, which the usual retries handle.
 */
export function limitReached(
  error: string,
  response: Response | undefined,
  now: number,
): { until: number; known: boolean } | undefined {
  const headers = response?.headers ?? {};
  const wait = (number(headers["retry-after"]) ?? 0) * 1000;
  const refused =
    response?.status === 429 &&
    (headers["anthropic-ratelimit-unified-status"] === "rejected" ||
      wait >= LONG_WAIT);
  if (!refused && !LIMIT.test(error)) return undefined;
  const minutes = number(/try again in ~?(\d+) min/i.exec(error)?.[1]);
  const full = windowsInHeaders(headers)
    .filter((window) => window.usedPercent >= 100)
    .map((window) => window.resetsAt ?? 0);
  const until = Math.max(
    (number(headers["anthropic-ratelimit-unified-reset"]) ?? 0) * 1000,
    wait >= LONG_WAIT ? now + wait : 0,
    minutes === undefined ? 0 : now + minutes * MINUTE,
    ...full,
  );
  return until > now
    ? { until, known: true }
    : { until: now + TRY_AGAIN, known: false };
}

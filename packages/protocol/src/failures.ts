// A provider's error in plain words, with what to do next. Providers word the same few troubles in many ways; this reads
// them once for the chat, the lists, Activity and the agents. What it does not know keeps the provider's own words.

export type FailureKind =
  | "sign-in"
  | "limit"
  | "credit"
  | "busy"
  | "too-long"
  | "network"
  | "server"
  | "model"
  | "unknown";

export type Failure = {
  kind: FailureKind;
  /** What happened, without a full stop. */
  title: string;
  /** What to do, as a sentence; none when nobody can say. */
  next?: string;
};

/** A status code on its own, not part of an id, a date or a count. */
const status = (codes: string) =>
  `(?<![\\w.:-])(?:${codes})(?![\\w]|[.,:-]\\d)`;

/** The first that matches says what it is: the more exact ones come first. */
const KINDS: readonly [pattern: RegExp, failure: Failure][] = [
  [
    /prompt is too long|request_too_large|context_length|context window|context length|input token count|maximum prompt length|reduce the length|too many tokens/i,
    {
      kind: "too-long",
      title: "The conversation is too long for this model",
      next: "Summarize it, or choose a model with more room.",
    },
  ],
  [
    /credit balance|insufficient.{0,20}(credit|funds|balance)|insufficient_quota|payment required|out of budget|billing/i,
    {
      kind: "credit",
      title: "The account has no credit left",
      next: "Add credit with the provider, or choose another model.",
    },
  ],
  [
    /usage[_ ]limit|(hit|reached) your (\S+ )?limit|quota|(monthly|weekly|daily) .{0,20}(limit|allowance)/i,
    {
      kind: "limit",
      title: "The account's limit is reached",
      next: "Wait for it to reset, or choose another model.",
    },
  ],
  [
    /^Claude Code is not (signed in|installed)/,
    {
      kind: "sign-in",
      title: "Claude Code is not ready",
      next: "Install it, or run `claude` in a terminal and sign in there.",
    },
  ],
  [
    new RegExp(
      `${status("401")}|unauthori[sz]ed|authentication|invalid_grant|(invalid|expired|missing|revoked).{0,24}(key|token|credential)|(key|token|session).{0,24}(expired|revoked|invalid)|no api key|sign.?in|log.?in again`,
      "i",
    ),
    {
      kind: "sign-in",
      title: "The sign-in has expired or is not valid",
      next: "Sign in again under Models & providers.",
    },
  ],
  [
    /model.{0,60}(not found|does not exist|not available|not supported|no longer|deprecated)|(unknown|invalid) model|no endpoints found/i,
    {
      kind: "model",
      title: "The provider does not offer this model",
      next: "Choose another model.",
    },
  ],
  [
    new RegExp(`${status("403")}|forbidden|permission`, "i"),
    {
      kind: "sign-in",
      title: "The provider refused this account",
      next: "Check what the account may use, or choose another model.",
    },
  ],
  [
    new RegExp(
      `${status("429|529")}|rate.?limit|too many requests|resource.?exhausted|overloaded|at capacity|high demand|server_busy|currently busy`,
      "i",
    ),
    {
      kind: "busy",
      title: "The provider is overloaded",
      next: "Try again in a minute, or choose another model.",
    },
  ],
  [
    /fetch failed|network|ECONN|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|getaddrinfo|socket|connection (error|refused|reset|closed)|timed? ?out|timeout|terminated/i,
    {
      kind: "network",
      title: "The provider could not be reached",
      next: "Check the internet connection, then try again.",
    },
  ],
  [
    new RegExp(
      `${status("5\\d\\d")}|internal.?(server.?)?error|server.?error|bad gateway|unavailable|api_error|provider returned (an )?error`,
      "i",
    ),
    {
      kind: "server",
      title: "The provider had a fault",
      next: "Try again, or choose another model.",
    },
  ],
];

/** How Core adds to an error when a limit ends, where it knows. */
export const resetNote = (at: number): string =>
  `Resets at ${new Date(at).toISOString().slice(0, 16)}Z.`;

/** "at 14:05", with the day when it is not today. */
function resetText(at: number, now: number): string {
  const date = new Date(at);
  const time = date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
  return date.toDateString() === new Date(now).toDateString()
    ? `at ${time}`
    : `on ${date.toLocaleDateString([], { weekday: "long" })} at ${time}`;
}

const MOST = 160;

/** What a provider says itself: the message in its JSON, or its first line. */
function ownWords(text: string): string {
  const message = /"message"\s*:\s*"((?:[^"\\]|\\.)+)"/.exec(text)?.[1];
  const line = (message ?? text.trim().split("\n")[0] ?? "")
    .replace(/\\"/g, '"')
    .trim()
    .replace(/\.$/, "");
  return line.length > MOST ? `${line.slice(0, MOST - 1)}…` : line;
}

export function failureOf(text: string, now = Date.now()): Failure {
  const known = KINDS.find(([pattern]) => pattern.test(text))?.[1];
  if (known === undefined)
    return { kind: "unknown", title: ownWords(text) || "Unknown error" };
  if (known.kind !== "limit") return known;
  const at = Date.parse(/Resets at (\S+Z)\./.exec(text)?.[1] ?? "");
  return Number.isNaN(at) || at <= now
    ? known
    : {
        ...known,
        next: `It resets ${resetText(at, now)}. Until then, choose another model.`,
      };
}

/** The same as one text: "The provider is overloaded. Try again in a minute, or choose another model." */
export function failureWords(text: string, now?: number): string {
  const { title, next } = failureOf(text, now);
  return next === undefined ? title : `${title}. ${next}`;
}

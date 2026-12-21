// The delegation order: which backends take delegated work, in what order, and which are out of tokens for now.
// "workstation" is the built-in sub-agent; the others are coding agents installed on the machine. `delegate` with agent
// "auto" walks the installed ones in the owner's order and moves on when one runs out of tokens. The design note is
// docs/discovery/agents-personas-and-project-coordinator.md, section 4.4.
import type {
  DelegateAgentId,
  DelegationBackend,
  DelegationOrder,
} from "@workstation/protocol";

export const AUTO = "auto";
export const DEFAULT_ORDER: DelegationOrder = [
  { backend: "workstation", enabled: true },
  { backend: "claude-code", enabled: true },
  { backend: "codex", enabled: true },
  { backend: "antigravity", enabled: true },
];

/** The order as it applies: with external agents off (Preferences, Agents), only Workstation's own worker is on. */
export function effectiveOrder(
  order: DelegationOrder,
  external: boolean,
): DelegationOrder {
  return external
    ? order
    : order.map((item) =>
        item.backend === "workstation" ? item : { ...item, enabled: false },
      );
}

/** Core sets this from the stored order and the external-agents switch. */
export const delegation: { order: () => DelegationOrder } = {
  order: () => DEFAULT_ORDER,
};

/** The coding agents of the order that are switched on, first first. */
export function vendorOrder(): DelegateAgentId[] {
  return delegation
    .order()
    .filter((item) => item.enabled && item.backend !== "workstation")
    .map((item) => item.backend as DelegateAgentId);
}

/** Out-of-tokens agents are skipped for this long. */
const EXHAUSTED_MS = 60 * 60 * 1000;
const out = new Map<string, { until: number; reason: string }>();

export function exhausted(id: string): string | undefined {
  const found = out.get(id);
  if (found === undefined) return undefined;
  if (found.until <= Date.now()) {
    out.delete(id);
    return undefined;
  }
  return found.reason;
}

export function markExhausted(id: string, reason: string): void {
  out.set(id, { until: Date.now() + EXHAUSTED_MS, reason });
}

export function clearExhausted(id?: string): void {
  if (id === undefined) out.clear();
  else out.delete(id);
}

/** What the page shows for a backend now. */
export function exhaustedInfo(
  id: DelegationBackend,
): { until: number; reason: string } | undefined {
  return exhausted(id) === undefined ? undefined : out.get(id);
}

/**
 * Whether a failed run's text says the agent is out of tokens or cannot be used (usage limits, rate limits, quota,
 * credits, sign-in), as opposed to failing at the task. Returns a short reason, or undefined.
 */
export function outOfTokens(text: string): string | undefined {
  const rules: [RegExp, string][] = [
    [
      /usage limit|hit your limit|limit reached|out of (?:tokens|credits|usage)/i,
      "usage limit reached",
    ],
    [/rate.?limit|too many requests|\b429\b/i, "rate limited"],
    [
      /quota|insufficient (?:credit|fund)|billing|credit balance/i,
      "out of quota or credits",
    ],
    [
      /not (?:logged|signed) in|please (?:log ?in|sign ?in)|unauthori[sz]ed|\b401\b|authentication (?:failed|required)|invalid api key/i,
      "not signed in",
    ],
  ];
  for (const [pattern, reason] of rules) if (pattern.test(text)) return reason;
  return undefined;
}

/**
 * Whether a run that returned nothing or failed did so because the agent's own permission or sandbox checks refused
 * its tool calls (they cannot ask anyone in a one-shot run), as opposed to failing at the task. An empty report with
 * failed tool calls counts too.
 */
export function isBlocked(text: string, noReport: boolean): boolean {
  if (
    /denied|not permitted|permission|not allowed|blocked|sandbox|restricted|refused|requires? approval/i.test(
      text,
    )
  )
    return true;
  return noReport;
}

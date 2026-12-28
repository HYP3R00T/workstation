// How much of a Claude account's plan is used, asked of Claude Code itself: the same as its /usage. No model answers, so
// it costs nothing. Anthropic calls the message experimental: look at it at an update.
import { tmpdir } from "node:os";
import { RequestError } from "../../../base/shared/errors.ts";
import { Probe } from "../connections/probe.ts";

/** A window of the plan: its length, the share used and when it starts over. */
type Used = { hours: number; usedPercent: number; resetsAt?: number };

const WINDOWS = [
  ["five_hour", 5],
  ["seven_day", 7 * 24],
] as const;

/** The windows in its answer; those it does not know are left out. */
export function windowsIn(limits: unknown): Used[] {
  const found = (limits ?? {}) as Record<
    string,
    { utilization?: unknown; resets_at?: unknown } | null | undefined
  >;
  return WINDOWS.flatMap(([name, hours]) => {
    const window = found[name];
    if (typeof window?.utilization !== "number") return [];
    const resetsAt = Date.parse(String(window.resets_at));
    return [
      {
        hours,
        usedPercent: window.utilization,
        ...(Number.isNaN(resetsAt) ? {} : { resetsAt }),
      },
    ];
  });
}

/** `env` says whose plan it is. */
export async function askPlan(
  command: string,
  env: Record<string, string>,
): Promise<Used[]> {
  const probe = new Probe(command, ["--strict-mcp-config"], {
    cwd: tmpdir(),
    env,
  });
  try {
    const { rate_limits } = await probe.ask({
      subtype: "get_usage",
      skip_behaviors: true,
    });
    const windows = windowsIn(rate_limits);
    if (windows.length > 0) return windows;
  } catch {
    // Said below: its own words are about the message, not the account.
  } finally {
    probe.end();
  }
  throw new RequestError(
    502,
    "Claude Code did not say how much is used. Try again in a few minutes.",
  );
}

// What the numbers of usage say in words: today against the other days, and what is left of a subscription.
import type { SubscriptionUsage, UsageDay } from "@workstation/protocol";

/** The mean of the days before today that Core counted; undefined when there are none, or nothing was spent on them. */
export function averageBefore(days: readonly UsageDay[]): number | undefined {
  const counted = days.slice(0, -1).flatMap((day) => day.tokens ?? []);
  const mean =
    counted.reduce((all, tokens) => all + tokens, 0) / counted.length;
  return mean > 0 ? mean : undefined;
}

/** "3.4x your average day". */
export function againstAverage(tokens: number, average: number): string {
  const times = tokens / average;
  return `${times >= 10 ? Math.round(times) : times.toFixed(1)}x your average day`;
}

export const windowName = (hours: number) =>
  hours === 168
    ? "7 days"
    : hours > 48
      ? `${Math.round(hours / 24)} days`
      : `${hours} hours`;

/** "8:40 PM" today, "Thu 8:40 PM" on another day. */
export function resetTime(at: number, now: number): string {
  const today = new Date(at).toDateString() === new Date(now).toDateString();
  return new Date(at).toLocaleString(undefined, {
    ...(today ? {} : { weekday: "short" }),
    hour: "numeric",
    minute: "2-digit",
  });
}

type Window = SubscriptionUsage["windows"][number];

/** "38% left, resets 8:40 PM"; undefined when the provider has not said what is used. */
export function leftText(window: Window, now: number): string | undefined {
  const { usedPercent, resetsAt } = window;
  if (usedPercent === undefined) return undefined;
  const left = Math.max(0, Math.round(100 - usedPercent));
  return `${left}% left${resetsAt === undefined ? "" : `, resets ${resetTime(resetsAt, now)}`}`;
}

/** "At its limit until 8:40 PM"; undefined while it is not. */
export function limitText(
  item: SubscriptionUsage,
  now: number,
): string | undefined {
  if (item.out === undefined) return undefined;
  return `At its limit${item.out.known ? " until" : ", next try"} ${resetTime(item.out.until, now)}`;
}

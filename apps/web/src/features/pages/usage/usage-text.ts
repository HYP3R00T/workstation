// What the numbers of usage say in words: today against the other days, and how much of a subscription is used.
import type {
  PlanNews,
  SubscriptionUsage,
  UsageDay,
} from "@workstation/protocol";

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

/** "62% used, resets 8:40 PM"; undefined when the provider has not said what is used. */
export function usedText(window: Window, now: number): string | undefined {
  const { usedPercent, resetsAt } = window;
  if (usedPercent === undefined) return undefined;
  const used = Math.min(100, Math.round(usedPercent));
  return `${used}% used${resetsAt === undefined ? "" : `, resets ${resetTime(resetsAt, now)}`}`;
}

/** "At its limit until 8:40 PM"; undefined while it is not. */
export function limitText(
  item: SubscriptionUsage,
  now: number,
): string | undefined {
  if (item.out === undefined) return undefined;
  return `At its limit${item.out.known ? " until" : ", next try"} ${resetTime(item.out.until, now)}`;
}

/** What the owner is told when the Claude account in use is nearly full or at its limit. */
export function planNewsText(
  {
    account,
    out,
    hours,
    usedPercent,
    resetsAt,
    next,
    chosen = false,
    others,
  }: PlanNews,
  now: number,
): { title: string; text: string } {
  const window = hours === undefined ? "plan" : windowName(hours);
  const resets =
    resetsAt === undefined
      ? ""
      : ` ${account} resets ${resetTime(resetsAt, now)}.`;
  return {
    title:
      out || usedPercent === undefined
        ? `${account} reached its limit`
        : `${account}: ${Math.round(usedPercent)}% of its ${window} used`,
    text:
      next !== undefined
        ? chosen
          ? `${next} answers from the next message on, except where you chose ${account}.${resets}`
          : out
            ? `Retry the stopped answer: ${next} goes on with it.${resets}`
            : `${next} answers from the next message on.${resets}`
        : `${others > 0 ? "It stays in use." : "Agents stop at the limit."}${resets}`,
  };
}

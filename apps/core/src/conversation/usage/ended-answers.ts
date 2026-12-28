// The answers in a conversation's items: each one's last words, how it ended and how long it took.
import type { ActivityEvent, Item } from "@workstation/protocol";

const TEXT = 200;

/** One plain line of an answer: no Markdown marks, cut to fit. */
export function oneLine(text: string): string {
  const line = text
    .replace(/```[\s\S]*?(```|$)/g, " ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[#*_`>|]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return line.length > TEXT ? `${line.slice(0, TEXT - 1)}…` : line;
}

type Answered = Pick<ActivityEvent, "at" | "outcome" | "text" | "ms">;

/**
 * The answers in a page of items, oldest first: each one's last words, how it ended and how long it took. An answer is
 * everything the agent did for one message, its tool rounds and retries included.
 */
export function answersIn(items: readonly Item[]): Answered[] {
  const answers: Answered[] = [];
  let from: number | undefined;
  for (const item of items) {
    if (item.kind === "user" || item.kind === "note") from = undefined;
    if (item.kind !== "assistant") continue;
    const { workStartedAt, workFinishedAt: to } = item;
    if (workStartedAt === undefined || to === undefined) continue;
    const before = from === undefined ? undefined : answers.pop();
    from ??= workStartedAt;
    const words = item.blocks
      .flatMap((block) => (block.type === "text" ? [block.text.text] : []))
      .join(" ");
    const text = oneLine(item.error ?? words) || before?.text;
    answers.push({
      at: to,
      ms: Math.max(0, to - from),
      outcome:
        item.stopReason === "error"
          ? "failed"
          : // One that ends on a tool call was cut off there.
            item.stopReason === "aborted" || item.stopReason === "toolUse"
            ? "stopped"
            : "answered",
      ...(text === undefined ? {} : { text }),
    });
  }
  return answers;
}

// What happened on this machine, for the Activity page: each answer that ended (who, how it went, how long, what it
// spent), a subscription handing its work to another, and Core starting. Durable keeps every conversation, but not one
// list across them, so Core writes a line as each thing ends. Kept owner-only beside Core's other files, newest last.
import { readFile } from "node:fs/promises";
import type { ActivityEvent, Item } from "@workstation/protocol";
import type { Logger } from "../../base/logging/logger.ts";
import { writePrivateFile } from "../../base/storage/home.ts";

const KEEP = 1000;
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

export class ActivityLog {
  readonly #file: string;
  readonly #log: Logger;
  #events: ActivityEvent[] = [];
  #saving: Promise<void> = Promise.resolve();
  /** No file was there: the caller may fill in what the conversations still say. */
  fresh = false;

  private constructor(file: string, log: Logger) {
    this.#file = file;
    this.#log = log;
  }

  static async open(file: string, log: Logger): Promise<ActivityLog> {
    const activity = new ActivityLog(file, log);
    try {
      const raw: unknown = JSON.parse(await readFile(file, "utf8"));
      if (Array.isArray(raw)) activity.#events = raw as ActivityEvent[];
    } catch {
      activity.fresh = true;
    }
    return activity;
  }

  add(...events: Omit<ActivityEvent, "id">[]): void {
    if (events.length === 0) return;
    let id = Math.max(0, ...this.#events.map((event) => event.id));
    this.#events = [
      ...this.#events,
      ...events.map((event) => ({ ...event, id: ++id })),
    ]
      .sort((a, b) => a.at - b.at)
      .slice(-KEEP);
    this.#saving = this.#saving
      .then(() =>
        writePrivateFile(this.#file, `${JSON.stringify(this.#events)}\n`),
      )
      .catch((error: unknown) =>
        this.#log.warn("could not save the activity", { error }),
      );
  }

  /** The newest events, newest first. */
  list(limit: number): ActivityEvent[] {
    return this.#events.slice(-limit).reverse();
  }

  close(): Promise<void> {
    return this.#saving;
  }
}

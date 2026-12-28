// What happened on this machine, for the Activity page: each answer that ended (who, how it went, how long, what it
// spent), a subscription handing its work to another, and Core starting. Durable keeps every conversation, but not one
// list across them, so Core writes a line as each thing ends. Kept owner-only beside Core's other files, newest last.
import { readFile } from "node:fs/promises";
import type { ActivityEvent } from "@workstation/protocol";
import type { Logger } from "../logging/logger.ts";
import { writePrivateFile } from "./home.ts";

const KEEP = 1000;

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

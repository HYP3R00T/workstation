// Schedules: one record each, kept in Core's own file, with one timer set to the next due time. A schedule sends its
// prompt (exactly as typed, so `$skill` and `#agent` expand) into an existing conversation or a fresh one each run.
// The owner (the web app) and an agent (the `schedule` tool) use the same store.
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import type {
  CreateSchedule,
  Provenance,
  Schedule,
  UpdateSchedule,
} from "@workstation/protocol";
import {
  provenance,
  ScheduleMissed,
  ScheduleRun,
  ScheduleWhen,
  ScheduleWhere,
} from "@workstation/protocol";
import { z } from "zod";
import type { Logger } from "../../logging/logger.ts";
import { writePrivateFile } from "../../storage/home.ts";
import { checkWhen, nextDue } from "./next.ts";

/** What a schedule needs of Core to run: kept small so tests can stand in for the host. */
export type ScheduleRunner = {
  /**
   * Sends the prompt to a conversation as a follow-up, `from` the schedule: it waits if a run is going. Throws if there
   * is none.
   */
  send(
    conversationId: number,
    text: string,
    from: Provenance,
  ): Promise<{ queued: boolean }>;
  /** Starts a fresh conversation, in a section or on its own, with the prompt as its first message, `from` the schedule. */
  start(
    sectionId: string | undefined,
    text: string,
    title: string | undefined,
    from: Provenance,
  ): Promise<void>;
};

/** A schedule's messages: Core's, on the owner's standing order, which wakes the agent and approves nothing new. */
export function scheduleProvenance(item: {
  id: string;
  title?: string | undefined;
}): Provenance {
  return provenance(
    {
      kind: "schedule",
      id: item.id,
      ...(item.title === undefined || item.title === ""
        ? {}
        : { name: item.title }),
    },
    "schedule",
  );
}

/** A schedule's run as the owner's inbox lists it: in the conversation it went to, under the schedule's name. */
export function scheduleItem(
  conversationId: number,
  text: string,
  from: Provenance,
): { kind: "schedule"; conversationId: number; title: string; text: string } {
  const source = from.source;
  const name =
    source.kind === "schedule" && source.name !== undefined
      ? source.name
      : "Schedule";
  return { kind: "schedule", conversationId, title: name, text };
}

export class ScheduleError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const Stored = z.object({
  id: z.string(),
  title: z.string().optional(),
  prompt: z.string(),
  when: ScheduleWhen,
  where: ScheduleWhere,
  missed: ScheduleMissed,
  enabled: z.boolean(),
  createdAt: z.number(),
  nextAt: z.number().optional(),
  lastRunAt: z.number().optional(),
  lastStatus: z.enum(["started", "queued", "failed"]).optional(),
  lastError: z.string().optional(),
  done: z.boolean().optional(),
  runs: z.array(ScheduleRun).optional(),
});
const File = z.object({ schedules: z.array(z.unknown()) });

/** Runs kept per schedule. */
const RUNS_KEPT = 10;

/** setTimeout's longest delay; a later time is reached by waking and setting it again. */
const LONGEST = 2 ** 31 - 1;

export type SchedulerOptions = {
  path: string;
  runner: ScheduleRunner;
  log: Logger;
  now?: () => number;
};

export class Scheduler {
  readonly #path: string;
  readonly #runner: ScheduleRunner;
  readonly #log: Logger;
  readonly #now: () => number;
  #items: Schedule[] = [];
  #timer: NodeJS.Timeout | undefined;
  #chain: Promise<unknown> = Promise.resolve();
  #saving: Promise<void> = Promise.resolve();
  #closed = false;
  #started = false;

  private constructor(options: SchedulerOptions) {
    this.#path = options.path;
    this.#runner = options.runner;
    this.#log = options.log;
    this.#now = options.now ?? Date.now;
  }

  static async open(options: SchedulerOptions): Promise<Scheduler> {
    const scheduler = new Scheduler(options);
    await scheduler.#load();
    return scheduler;
  }

  async #load(): Promise<void> {
    let text: string;
    try {
      text = await readFile(this.#path, "utf8");
    } catch {
      return;
    }
    try {
      const file = File.parse(JSON.parse(text));
      // A record that no longer reads is dropped, and logged, rather than stopping Core.
      for (const raw of file.schedules) {
        const parsed = Stored.safeParse(raw);
        if (parsed.success) this.#items.push(parsed.data);
        else this.#log.warn("dropped a schedule that could not be read");
      }
    } catch (error) {
      this.#log.warn("could not read the schedules file", {
        error: String(error),
      });
    }
  }

  /**
   * Writes the file, one write at a time: a change and a timer's run can both save at once, and two writes through the
   * same temporary file would trip over each other. Each write takes the schedules as they are when its turn comes.
   */
  #save(): Promise<void> {
    const write = this.#saving
      .catch(() => {})
      .then(() =>
        writePrivateFile(
          this.#path,
          `${JSON.stringify({ schedules: this.#items }, null, 2)}\n`,
        ),
      );
    this.#saving = write;
    return write;
  }

  /**
   * Begins running: what came due while Core was off is run once late (or skipped, as each schedule says; a one-off
   * always runs), then the timer is set.
   */
  async start(): Promise<void> {
    if (this.#started) return;
    this.#started = true;
    const now = this.#now();
    const late = this.#items.filter(
      (item) =>
        item.enabled &&
        !item.done &&
        item.nextAt !== undefined &&
        item.nextAt <= now,
    );
    for (const item of late) {
      if (item.when.kind === "once" || item.missed === "run")
        await this.#fire(item.id);
      else this.#advance(item, now);
    }
    await this.#save();
    this.#arm();
  }

  list(): Schedule[] {
    return this.#items.map((item) => ({ ...item }));
  }

  get(id: string): Schedule | undefined {
    const found = this.#items.find((item) => item.id === id);
    return found === undefined ? undefined : { ...found };
  }

  async create(input: CreateSchedule): Promise<Schedule> {
    const now = this.#now();
    this.#check(input.when, now);
    const enabled = input.enabled !== false;
    const item: Schedule = {
      id: randomUUID().slice(0, 8),
      ...(input.title === undefined || input.title === ""
        ? {}
        : { title: input.title }),
      prompt: input.prompt,
      when: input.when,
      where: input.where,
      missed: input.missed ?? "run",
      enabled,
      createdAt: now,
    };
    this.#setNext(item, now);
    this.#items.push(item);
    await this.#save();
    this.#arm();
    return { ...item };
  }

  async update(id: string, patch: UpdateSchedule): Promise<Schedule> {
    const item = this.#find(id);
    const now = this.#now();
    if (patch.when !== undefined) this.#check(patch.when, now);
    if (patch.title !== undefined) {
      if (patch.title === "") delete item.title;
      else item.title = patch.title;
    }
    if (patch.prompt !== undefined) item.prompt = patch.prompt;
    if (patch.where !== undefined) item.where = patch.where;
    if (patch.missed !== undefined) item.missed = patch.missed;
    if (patch.enabled !== undefined) item.enabled = patch.enabled;
    if (patch.when !== undefined) {
      item.when = patch.when;
      delete item.done;
      item.createdAt = now;
    }
    // Switching a finished one-off on again, or any change of rule, works out the next time afresh.
    if (item.done === true && patch.enabled === true) delete item.done;
    this.#setNext(item, now);
    await this.#save();
    this.#arm();
    return { ...item };
  }

  async remove(id: string): Promise<void> {
    this.#find(id);
    this.#items = this.#items.filter((item) => item.id !== id);
    await this.#save();
    this.#arm();
  }

  /** Runs a schedule once now, as a test: its own times stay as they are. */
  async runNow(id: string): Promise<Schedule> {
    this.#find(id);
    await this.#fire(id, true);
    await this.#save();
    return { ...this.#find(id) };
  }

  /** When a rule would next run, from now; throws the reason when the rule is not valid. For the form's preview. */
  preview(when: ScheduleWhen): number | undefined {
    const now = this.#now();
    this.#check(when, now);
    return nextDue(when, now, now);
  }

  /** Stops the timer and waits for a run in progress. */
  async close(): Promise<void> {
    this.#closed = true;
    clearTimeout(this.#timer);
    await this.#chain;
  }

  #find(id: string): Schedule {
    const found = this.#items.find((item) => item.id === id);
    if (found === undefined) throw new ScheduleError(404, "No such schedule.");
    return found;
  }

  #check(when: ScheduleWhen, now: number): void {
    try {
      checkWhen(when, now);
    } catch (error) {
      throw new ScheduleError(
        400,
        error instanceof Error ? error.message : "That time rule is not valid.",
      );
    }
  }

  /** Sets `nextAt` from the rule: none when the schedule is off or finished. */
  #setNext(item: Schedule, from: number): void {
    delete item.nextAt;
    if (!item.enabled || item.done === true) return;
    const next = nextDue(item.when, from, item.createdAt);
    if (next !== undefined) item.nextAt = next;
  }

  #advance(item: Schedule, from: number): void {
    this.#setNext(item, from);
  }

  /** One timer, set to the earliest due time, set again after every change. */
  #arm(): void {
    clearTimeout(this.#timer);
    if (this.#closed || !this.#started) return;
    const due = this.#items
      .filter(
        (item) =>
          item.enabled && item.done !== true && item.nextAt !== undefined,
      )
      .map((item) => item.nextAt as number);
    if (due.length === 0) return;
    const delay = Math.max(0, Math.min(...due) - this.#now());
    this.#timer = setTimeout(
      () => {
        this.#chain = this.#chain.then(() => this.#tick());
      },
      Math.min(delay, LONGEST),
    );
    this.#timer.unref();
  }

  async #tick(): Promise<void> {
    if (this.#closed) return;
    const now = this.#now();
    for (const item of [...this.#items]) {
      if (
        item.enabled &&
        item.done !== true &&
        item.nextAt !== undefined &&
        item.nextAt <= now
      )
        await this.#fire(item.id);
    }
    await this.#save().catch((error) =>
      this.#log.warn("could not save the schedules", { error: String(error) }),
    );
    this.#arm();
  }

  /** Runs one schedule now and works out its next time. A failure is recorded on it and never stops the rest. */
  async #fire(id: string, manual = false): Promise<void> {
    const item = this.#items.find((found) => found.id === id);
    if (item === undefined) return;
    const now = this.#now();
    try {
      const from = scheduleProvenance(item);
      if (item.where.kind === "conversation") {
        const sent = await this.#runner.send(
          item.where.conversationId,
          item.prompt,
          from,
        );
        item.lastStatus = sent.queued ? "queued" : "started";
      } else {
        await this.#runner.start(
          item.where.sectionId,
          item.prompt,
          item.title,
          from,
        );
        item.lastStatus = "started";
      }
      delete item.lastError;
    } catch (error) {
      item.lastStatus = "failed";
      item.lastError = error instanceof Error ? error.message : String(error);
      this.#log.warn(`schedule ${item.id} failed`, { error: item.lastError });
    }
    item.lastRunAt = now;
    item.runs = [
      {
        at: now,
        status: item.lastStatus ?? "started",
        ...(item.lastError === undefined ? {} : { error: item.lastError }),
        ...(manual ? { manual: true } : {}),
      },
      ...(item.runs ?? []),
    ].slice(0, RUNS_KEPT);
    if (manual) return;
    if (item.when.kind === "once") {
      item.done = true;
      delete item.nextAt;
    } else this.#setNext(item, now);
  }
}

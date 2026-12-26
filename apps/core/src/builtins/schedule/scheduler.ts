// Schedules: one record each, kept in Core's own file, with one timer set to the next due time. A schedule sends its
// prompt (exactly as typed, so `$skill` and `#agent` expand) into an existing conversation or a fresh one each run.
// The owner (the web app) and an agent (the `schedule` tool) use the same store.

import { randomUUID } from "node:crypto";
import { copyFile, readFile } from "node:fs/promises";
import type {
  CreateSchedule,
  Provenance,
  UpdateSchedule,
} from "@workstation/protocol";
import { provenance, Schedule, type ScheduleWhen } from "@workstation/protocol";
import { z } from "zod";
import { ASK_AGAIN_MS } from "../../fence/room.ts";
import type { Logger } from "../../logging/logger.ts";
import { RequestError } from "../../shared/errors.ts";
import { given } from "../../shared/given.ts";
import { writePrivateFile } from "../../storage/home.ts";
import { type EventWhen, isEvent, type Look, promptWith } from "./events.ts";
import { type Found, Offline } from "./found.ts";
import { checkWhen, nextDue } from "./next.ts";

/** What a schedule needs of Core to run: kept small so tests can stand in for the host. */
export type ScheduleRunner = {
  /** Whether a run that has waited since then may start now, by the memory that is left. */
  admits?(since: number, where: Schedule["where"]): boolean;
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
  ): Promise<{ conversationId: number }>;
  /** Looks for what an event rule waits for. */
  look: Look;
  /** Tells the owner, once, that a schedule keeps failing. */
  failing(item: Schedule): Promise<void>;
};

/** A schedule as it is kept: with what an event rule has seen. */
const Stored = Schedule.extend({ seen: z.array(z.string()).optional() });

type Stored = z.infer<typeof Stored>;

/** What everyone else sees of it. */
function shown({ seen: _seen, ...item }: Stored): Schedule {
  // An event has no time of its own; the next look is Core's business.
  if (isEvent(item.when)) delete item.nextAt;
  return item;
}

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

export class ScheduleError extends RequestError {}

const File = z.object({ schedules: z.array(z.unknown()) });

/** Runs kept per schedule. */
const RUNS_KEPT = 10;

/** An event rule that ran this often within `STORM_MS` most likely starts itself, and is switched off. */
const STORM = RUNS_KEPT;
const STORM_MS = 30 * 60_000;

/** Failures in a row before the owner hears of it. */
const TELL_AFTER = 2;

/** GitHub items remembered as seen. */
const SEEN_KEPT = 300;

/** setTimeout's longest delay; a later time is reached by waking and setting it again. */
const LONGEST = 2 ** 31 - 1;

type SchedulerOptions = {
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
  #items: Stored[] = [];
  /** Of a newer version: kept as they are, for when it is back. */
  #unread: unknown[] = [];
  /** Event rules that take what is there now as seen at their next look. */
  readonly #afresh = new Set<string>();
  /** The schedule whose run is going in a conversation. */
  readonly #going = new Map<number, string>();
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
      // A record that does not read here is left alone.
      for (const raw of file.schedules) {
        const parsed = Stored.safeParse(raw);
        if (parsed.success) this.#items.push(parsed.data);
        else {
          this.#unread.push(raw);
          this.#log.warn("left a schedule alone that could not be read");
        }
      }
    } catch (error) {
      await copyFile(this.#path, `${this.#path}.unread`);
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
          `${JSON.stringify({ schedules: [...this.#items, ...this.#unread] }, null, 2)}\n`,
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
      // It was due and only waited for memory: the timer takes it, however late it is.
      if (item.waitsSince !== undefined) continue;
      // Looking can take a while, on GitHub: the timer does it at once, and Core starts meanwhile.
      if (isEvent(item.when)) {
        if (item.missed === "skip") this.#afresh.add(item.id);
        continue;
      }
      if (item.when.kind !== "once" && item.missed !== "run")
        this.#setNext(item, now);
      else if (!this.#waits(item, now)) await this.#fire(item.id);
    }
    await this.#save();
    this.#arm();
  }

  list(): Schedule[] {
    return this.#items.map(shown);
  }

  get(id: string): Schedule | undefined {
    const found = this.#items.find((item) => item.id === id);
    return found === undefined ? undefined : shown(found);
  }

  /** `studio` marks one a studio brought. */
  async create(
    input: CreateSchedule,
    studio?: Schedule["studio"],
  ): Promise<Schedule> {
    const now = this.#now();
    this.#check(input.when, now);
    const enabled = input.enabled !== false;
    // Nobody's mail is looked at for one that is off; switching it on looks first.
    const seen =
      enabled || input.when.kind !== "mail"
        ? await this.#baseline(input.when)
        : undefined;
    const item: Stored = {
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
      ...given({ seen, studio }),
    };
    this.#setNext(item, now);
    this.#items.push(item);
    await this.#save();
    this.#arm();
    return shown(item);
  }

  async update(
    id: string,
    patch: UpdateSchedule,
    studio?: Schedule["studio"],
  ): Promise<Schedule> {
    const item = this.#find(id);
    if (studio !== undefined) item.studio = studio;
    const now = this.#now();
    if (patch.when !== undefined) this.#check(patch.when, now);
    // What came while it was off, or before the rule changed, is not news.
    const seen =
      patch.when !== undefined || (patch.enabled === true && !item.enabled)
        ? await this.#baseline(patch.when ?? item.when)
        : item.seen;
    if (seen === undefined) delete item.seen;
    else item.seen = seen;
    if (patch.enabled === true) delete item.failures;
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
    return shown(item);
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
    return shown(this.#find(id));
  }

  /** When a rule would next run, from now; throws the reason when the rule is not valid. For the form's preview. */
  async preview(when: ScheduleWhen): Promise<number | undefined> {
    const now = this.#now();
    this.#check(when, now);
    if (isEvent(when)) {
      await this.#baseline(when);
      return undefined;
    }
    return nextDue(when, now, now);
  }

  /** Stops the timer and waits for a run in progress. */
  async close(): Promise<void> {
    this.#closed = true;
    clearTimeout(this.#timer);
    await this.#chain;
  }

  /** A conversation's run ended: `error` when it failed. It counts for the schedule that started it. */
  async ended(conversationId: number, error?: string): Promise<void> {
    const item = this.#items.find(
      (found) => found.id === this.#going.get(conversationId),
    );
    if (item === undefined) return;
    this.#going.delete(conversationId);
    if (error === undefined) delete item.failures;
    else {
      item.lastStatus = "failed";
      item.lastError = error;
      const [run] = item.runs ?? [];
      if (run !== undefined) Object.assign(run, { status: "failed", error });
      await this.#failed(item);
    }
    await this.#save();
  }

  /** Counts a failure, and tells the owner once per row of them. */
  async #failed(item: Stored): Promise<void> {
    item.failures = (item.failures ?? 0) + 1;
    if (item.failures === TELL_AFTER) await this.#tell(item);
  }

  async #tell(item: Stored): Promise<void> {
    await this.#runner
      .failing(shown(item))
      .catch((error: unknown) =>
        this.#log.warn("could not tell that a schedule fails", { error }),
      );
  }

  /** What an event rule finds now, as seen; throws the owner a reason when it cannot look. */
  async #baseline(when: ScheduleWhen): Promise<string[] | undefined> {
    if (!isEvent(when)) return undefined;
    try {
      return (await this.#runner.look(when)).map((found) => found.id);
    } catch (error) {
      throw new ScheduleError(
        400,
        error instanceof Error ? error.message : "Core cannot look there.",
      );
    }
  }

  /** What is new for an event rule since the last look, which is then seen. */
  async #news(item: Stored, when: EventWhen): Promise<Found[]> {
    const all = await this.#runner.look(when);
    if (this.#afresh.delete(item.id) || item.seen === undefined) {
      item.seen = all.map((found) => found.id);
      return [];
    }
    const seen = new Set(item.seen);
    const news = all.filter(
      (found) =>
        !seen.has(found.id) &&
        found.unfinished !== true &&
        (found.at ?? item.createdAt) >= item.createdAt,
    );
    item.seen =
      when.kind === "file"
        ? // What is there: a file that goes and comes back is new again.
          all
            .filter((found) => seen.has(found.id) || found.unfinished !== true)
            .map((found) => found.id)
        : [...news.map((found) => found.id), ...item.seen].slice(0, SEEN_KEPT);
    return news;
  }

  /** Looks, and runs the schedule when something is new. Returns whether there is anything to save. */
  async #watch(item: Stored, when: EventWhen): Promise<boolean> {
    const before = JSON.stringify(item.seen);
    try {
      const news = await this.#news(item, when);
      if (news.length > 0) {
        await this.#fire(item.id, false, news);
        const { runs = [] } = item;
        const oldest = runs[STORM - 1]?.at;
        if (
          oldest !== undefined &&
          this.#now() - oldest < STORM_MS &&
          runs.every((run) => run.manual !== true)
        ) {
          item.enabled = false;
          item.lastStatus = "failed";
          item.lastError = `It ran ${STORM} times within half an hour, so it was switched off. Its own work may start it again.`;
          await this.#tell(item);
        }
      } else if (
        item.lastStatus === "failed" &&
        item.runs?.[0]?.status !== "failed"
      ) {
        // It could not look before, and now it can.
        delete item.lastStatus;
        delete item.lastError;
        delete item.failures;
        this.#setNext(item, this.#now());
        return true;
      }
    } catch (error) {
      if (!(error instanceof Offline)) {
        item.lastStatus = "failed";
        item.lastError = error instanceof Error ? error.message : String(error);
        await this.#failed(item);
        this.#setNext(item, this.#now());
        return true;
      }
    }
    this.#setNext(item, this.#now());
    return JSON.stringify(item.seen) !== before;
  }

  #find(id: string): Stored {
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
  #setNext(item: Stored, from: number): void {
    delete item.nextAt;
    delete item.waitsSince;
    if (!item.enabled || item.done === true) return;
    const next = nextDue(item.when, from, item.createdAt);
    if (next !== undefined) item.nextAt = next;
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
      .map((item) =>
        item.waitsSince === undefined
          ? (item.nextAt as number)
          : this.#now() + ASK_AGAIN_MS,
      );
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

  /** Whether one that is due waits for memory. */
  #waits(item: Stored, now: number): boolean {
    const admitted =
      this.#runner.admits?.(item.waitsSince ?? now, item.where) !== false;
    if (admitted) delete item.waitsSince;
    else item.waitsSince ??= now;
    return !admitted;
  }

  async #tick(): Promise<void> {
    if (this.#closed) return;
    const now = this.#now();
    let changed = false;
    for (const item of [...this.#items]) {
      if (
        item.enabled &&
        item.done !== true &&
        item.nextAt !== undefined &&
        item.nextAt <= now
      ) {
        const waited = item.waitsSince !== undefined;
        if (this.#waits(item, now)) {
          changed ||= !waited;
          continue;
        }
        if (isEvent(item.when))
          changed = (await this.#watch(item, item.when)) || changed;
        else {
          await this.#fire(item.id);
          changed = true;
        }
      }
    }
    // A look that found nothing is not worth a write.
    if (!changed) return this.#arm();
    await this.#save().catch((error) =>
      this.#log.warn("could not save the schedules", { error: String(error) }),
    );
    this.#arm();
  }

  /** Runs one schedule now and works out its next time. A failure is recorded on it and never stops the rest. */
  async #fire(
    id: string,
    manual = false,
    news: readonly Found[] = [],
  ): Promise<void> {
    const item = this.#items.find((found) => found.id === id);
    if (item === undefined) return;
    const now = this.#now();
    try {
      const from = scheduleProvenance(item);
      // By hand, an event rule runs as if the newest thing there had just come.
      const found =
        manual && isEvent(item.when)
          ? (await this.#runner.look(item.when)).slice(0, 1)
          : news;
      const prompt = promptWith(item.prompt, item.when, found);
      if (item.where.kind === "conversation") {
        const sent = await this.#runner.send(
          item.where.conversationId,
          prompt,
          from,
        );
        item.lastStatus = sent.queued ? "queued" : "started";
        this.#going.set(item.where.conversationId, item.id);
      } else {
        const { conversationId } = await this.#runner.start(
          item.where.sectionId,
          prompt,
          item.title,
          from,
        );
        item.lastStatus = "started";
        this.#going.set(conversationId, item.id);
      }
      delete item.lastError;
    } catch (error) {
      item.lastStatus = "failed";
      item.lastError = error instanceof Error ? error.message : String(error);
      this.#log.warn(`schedule ${item.id} failed`, { error: item.lastError });
      await this.#failed(item);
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

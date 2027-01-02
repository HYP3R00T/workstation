// Schedules: one record each, kept in Core's own file, with one timer set to the next due time. A schedule sends its
// prompt (exactly as typed, so `$skill` and `#agent` expand) into an existing conversation or a fresh one each run.
// The owner (the web app) and an agent (the `schedule` tool) use the same store.

import { randomUUID } from "node:crypto";
import type {
  CreateSchedule,
  Schedule,
  ScheduleEnds,
  ScheduleWhen,
  UpdateSchedule,
} from "@workstation/protocol";
import type { Logger } from "../../../base/logging/logger.ts";
import { RequestError } from "../../../base/shared/errors.ts";
import { given } from "../../../base/shared/given.ts";
import { ASK_AGAIN_MS } from "../../../safety/fence/room.ts";
import { type EventWhen, isEvent, promptWith } from "./events.ts";
import { type Found, Offline } from "./found.ts";
import { checkWhen, nextDue } from "./next.ts";
import { quietPrompt, settle } from "./quiet.ts";
import type { ScheduleRunner } from "./runner.ts";
import {
  addRun,
  addSkip,
  endRuns,
  endsAfter,
  overBecause,
  RUNS_KEPT,
  stillWorks,
} from "./runs.ts";
import { scheduleProvenance } from "./sender.ts";
import { ScheduleFile, type Stored, shown } from "./stored.ts";

export class ScheduleError extends RequestError {}

/** An event rule that ran this often within `STORM_MS` most likely starts itself, and is switched off. */
const STORM = RUNS_KEPT;
const STORM_MS = 30 * 60_000;

/** Failures in a row before the owner hears of it. */
const TELL_AFTER = 2;

/** Why a run is left out. */
const STILL_WORKS = "the last run still works";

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
  readonly #file: ScheduleFile;
  readonly #runner: ScheduleRunner;
  readonly #log: Logger;
  readonly #now: () => number;
  #items: Stored[] = [];
  /** Event rules that take what is there now as seen at their next look. */
  readonly #afresh = new Set<string>();
  #timer: NodeJS.Timeout | undefined;
  #chain: Promise<unknown> = Promise.resolve();
  #closed = false;
  #started = false;

  private constructor(options: SchedulerOptions) {
    this.#file = new ScheduleFile(options.path, options.log);
    this.#runner = options.runner;
    this.#log = options.log;
    this.#now = options.now ?? Date.now;
  }

  static async open(options: SchedulerOptions): Promise<Scheduler> {
    const scheduler = new Scheduler(options);
    scheduler.#items = scheduler.#file.read();
    return scheduler;
  }

  #save(): Promise<void> {
    return this.#file.save(() => this.#items);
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
      else await this.#due(item, now);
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
    const ends = input.when.kind === "once" ? undefined : input.ends;
    if (enabled) this.#checkEnds({ ends }, input.when, now, now);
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
      ...given({ seen, studio, ends }),
      ...(input.quiet === true ? { quiet: true } : {}),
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
    const when = patch.when ?? item.when;
    const { ends, ran } = endsAfter(item, patch, when);
    if (patch.enabled ?? item.enabled)
      this.#checkEnds(
        { ends, ran },
        when,
        now,
        patch.when === undefined ? item.createdAt : now,
      );
    // What came while it was off, or before the rule changed, is not news.
    const seen =
      patch.when !== undefined || (patch.enabled === true && !item.enabled)
        ? await this.#baseline(when)
        : item.seen;
    if (seen === undefined) delete item.seen;
    else item.seen = seen;
    if (patch.enabled === true) {
      delete item.failures;
      delete item.ended;
    }
    delete item.ends;
    delete item.ran;
    Object.assign(item, given({ ends, ran }));
    if (patch.title !== undefined) {
      if (patch.title === "") delete item.title;
      else item.title = patch.title;
    }
    if (patch.prompt !== undefined) item.prompt = patch.prompt;
    if (patch.where !== undefined) item.where = patch.where;
    if (patch.missed !== undefined) item.missed = patch.missed;
    if (patch.quiet === true) item.quiet = true;
    else if (patch.quiet === false) delete item.quiet;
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
    await this.removeWhere((item) => item.id === id);
  }

  /** Deletes those that `goes` picks, such as the schedules of a project that is deleted. */
  async removeWhere(goes: (item: Schedule) => boolean): Promise<void> {
    this.#items = this.#items.filter((item) => !goes(item));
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
    const its = endRuns(
      this.#items,
      conversationId,
      this.#now(),
      error,
      (run) => this.#runner.waits?.(conversationId, run) === true,
    );
    for (const item of its) {
      if (error === undefined) delete item.failures;
      else {
        item.lastStatus = "failed";
        item.lastError = error;
        await this.#failed(item, true);
      }
    }
    if (its.length > 0) await this.#save();
  }

  /**
   * An answer ended in a conversation: `text` is what it says, or undefined when it failed or was stopped. Returns
   * whether it is a quiet run's and there is nothing for the owner.
   */
  answered(conversationId: number, text: string | undefined): boolean {
    const its = settle(this.#items, conversationId, text);
    if (its.length === 0) return false;
    const warn = (error: unknown) =>
      this.#log.warn("could not keep what a schedule found", { error });
    for (const { item, nothing } of its)
      if (!nothing && text !== undefined)
        void this.#runner.found(shown(item), conversationId, text).catch(warn);
    void this.#save().catch(warn);
    return its.every(({ nothing }) => nothing);
  }

  /**
   * Counts a failure, and tells the owner once per row of them. A quiet one that did not even start is told of at once:
   * its silence would say that there is nothing.
   */
  async #failed(item: Stored, started = false): Promise<void> {
    item.failures = (item.failures ?? 0) + 1;
    const after = item.quiet === true && !started ? 1 : TELL_AFTER;
    if (item.failures === after) await this.#tell(item);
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
    const { seen } = item;
    const before = JSON.stringify(seen);
    try {
      const news = await this.#news(item, when);
      if (news.length > 0 && seen !== undefined && this.#stillWorks(item)) {
        // What is new stays new, for the run after this one.
        item.seen = seen;
        this.#setNext(item, this.#now());
        if (item.runs?.[0]?.skipped !== undefined) return false;
        addSkip(item, this.#now(), STILL_WORKS);
        return true;
      }
      if (news.length > 0) {
        await this.#fire(item.id, false, news);
        const runs = (item.runs ?? []).filter(
          ({ skipped }) => skipped === undefined,
        );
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

  /** Refuses an end that comes before the first run. */
  #checkEnds(
    item: { ends?: ScheduleEnds | undefined; ran?: number | undefined },
    when: ScheduleWhen,
    now: number,
    anchor: number,
  ): void {
    if (item.ends === undefined) return;
    const next = isEvent(when) ? now : (nextDue(when, now, anchor) ?? now);
    if (overBecause(given(item), next) !== undefined)
      throw new ScheduleError(400, "It would end before it runs.");
  }

  #stillWorks(item: Stored): boolean {
    return stillWorks(
      item,
      (id, run) => this.#runner.works?.(id, run) === true,
    );
  }

  /** Sets `nextAt` from the rule: none when the schedule is off or finished. One whose end has come is switched off. */
  #setNext(item: Stored, from: number): void {
    delete item.nextAt;
    delete item.waitsSince;
    if (!item.enabled || item.done === true) return;
    const next = nextDue(item.when, from, item.createdAt);
    const over = overBecause(item, isEvent(item.when) ? from : (next ?? from));
    if (over === undefined) {
      if (next !== undefined) item.nextAt = next;
      return;
    }
    item.enabled = false;
    item.ended = over;
    void this.#runner
      .over(shown(item))
      .catch((error: unknown) =>
        this.#log.warn("could not tell that a schedule ended", { error }),
      );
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

  /** Runs one that is due, unless it has to wait or is left out. Returns whether there is anything to save. */
  async #due(item: Stored, now: number): Promise<boolean> {
    const event = isEvent(item.when);
    const { kind } = item.when;
    // Core was off when its end came: what is new since then is not its business any more.
    const late = event && overBecause(item, now) !== undefined;
    if (!event && kind !== "once" && this.#stillWorks(item))
      addSkip(item, now, STILL_WORKS);
    else if (!late) {
      const waited = item.waitsSince !== undefined;
      if (this.#waits(item, now)) return !waited;
      if (isEvent(item.when)) return this.#watch(item, item.when);
      await this.#fire(item.id);
      return true;
    }
    this.#setNext(item, now);
    return true;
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
        changed = (await this.#due(item, now)) || changed;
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
    let ranIn: number | undefined;
    try {
      const from = scheduleProvenance(item);
      // By hand, an event rule runs as if the newest thing there had just come.
      const found =
        manual && isEvent(item.when)
          ? (await this.#runner.look(item.when)).slice(0, 1)
          : news;
      const prompt = quietPrompt(
        item,
        promptWith(item.prompt, item.when, found),
      );
      const quiet = item.quiet === true;
      if (item.where.kind === "conversation") {
        const sent = await this.#runner.send(
          item.where.conversationId,
          prompt,
          from,
          quiet,
        );
        item.lastStatus = sent.queued ? "queued" : "started";
        ranIn = item.where.conversationId;
      } else {
        const { conversationId } = await this.#runner.start(
          item.where.sectionId,
          prompt,
          item.title,
          from,
          quiet,
        );
        item.lastStatus = "started";
        ranIn = conversationId;
      }
      delete item.lastError;
    } catch (error) {
      item.lastStatus = "failed";
      item.lastError = error instanceof Error ? error.message : String(error);
      this.#log.warn(`schedule ${item.id} failed`, { error: item.lastError });
      await this.#failed(item);
    }
    item.lastRunAt = now;
    addRun(item, {
      at: now,
      status: item.lastStatus ?? "started",
      ...given({ error: item.lastError, conversationId: ranIn }),
      ...(manual ? { manual: true } : {}),
      ...(item.quiet && ranIn !== undefined ? { open: true } : {}),
    });
    if (manual) return;
    if (item.ends !== undefined) item.ran = (item.ran ?? 0) + 1;
    if (item.when.kind === "once") {
      item.done = true;
      delete item.nextAt;
    } else this.#setNext(item, now);
  }
}

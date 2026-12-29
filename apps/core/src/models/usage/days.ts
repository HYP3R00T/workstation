// Tokens and cost per day. Durable keeps only running totals, so Core looks at the total now and then and books what
// it grew by to the day it grew: days before Core first looked are unknown, not zero. Kept owner-only beside Core's
// other files, at most a year of days.
import type { Usage, UsageDay } from "@workstation/protocol";
import type { Logger } from "../../base/logging/logger.ts";
import { writePrivateFile } from "../../base/storage/home.ts";
import { asObject, readOrSetAside } from "../../base/storage/json-file.ts";
import { addUsage, subtractUsage, ZERO_USAGE } from "../engine/mapping.ts";

type Totals = {
  tokens: number;
  cost: number;
  /** The same per `provider/model`; absent in what an older Core wrote. */
  models?: Record<string, Usage>;
};
type Stored = {
  /** The running total when Core last looked. */
  last?: Totals;
  /** When Core first looked: days before it are unknown. */
  since?: string;
  days: Record<string, Totals>;
};

const KEEP_DAYS = 366;

/** The local date, as YYYY-MM-DD. */
export function dayOf(time: number): string {
  const date = new Date(time);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Books the growth from `last` to `now` to `day`; a total that shrank (a store reset) starts over from it. */
export function book(stored: Stored, now: Totals, day: string): Stored {
  const last = stored.last;
  const since = stored.since ?? day;
  if (last === undefined || now.tokens < last.tokens || now.cost < last.cost)
    return { ...stored, since, last: now };
  const grew = {
    tokens: now.tokens - last.tokens,
    cost: now.cost - last.cost,
  };
  if (grew.tokens === 0 && grew.cost === 0)
    return { ...stored, since, last: now };
  const before = stored.days[day] ?? { tokens: 0, cost: 0 };
  const models = { ...before.models };
  if (last.models !== undefined)
    for (const [model, usage] of Object.entries(now.models ?? {})) {
      const more = subtractUsage(usage, last.models[model] ?? ZERO_USAGE);
      if (more.totalTokens > 0 || more.cost > 0)
        models[model] = addUsage(models[model] ?? ZERO_USAGE, more);
    }
  const days = {
    ...stored.days,
    [day]: {
      tokens: before.tokens + grew.tokens,
      cost: before.cost + grew.cost,
      ...(Object.keys(models).length === 0 ? {} : { models }),
    },
  };
  const kept = Object.keys(days).sort().slice(-KEEP_DAYS);
  return {
    since,
    last: now,
    days: Object.fromEntries(kept.map((key) => [key, days[key] as Totals])),
  };
}

export class UsageDays {
  readonly #file: string;
  readonly #total: () => Promise<Totals>;
  #stored: Stored = { days: {} };
  /** When helpers inside Claude Code began to count; undefined while none did. Core sets it. */
  helpersFrom: () => number | undefined = () => undefined;
  #timer: NodeJS.Timeout | undefined;
  #queue: Promise<void> = Promise.resolve();

  private constructor(file: string, total: () => Promise<Totals>) {
    this.#file = file;
    this.#total = total;
  }

  static async open(
    file: string,
    log: Logger,
    total: () => Promise<Totals>,
    every = 60_000,
  ): Promise<UsageDays> {
    const days = new UsageDays(file, total);
    // Without a file it counts from now on.
    const raw = readOrSetAside(file, asObject<Stored>, log) ?? {};
    days.#stored = {
      days: raw.days ?? {},
      ...(raw.last === undefined ? {} : { last: raw.last }),
      ...(raw.since === undefined ? {} : { since: raw.since }),
    };
    await days.look();
    days.#timer = setInterval(() => void days.look(), every);
    days.#timer.unref();
    return days;
  }

  /** Reads the running total and books its growth to today. */
  look(now = Date.now()): Promise<void> {
    this.#queue = this.#queue.then(async () => {
      const total = await this.#total().catch(() => undefined);
      if (total === undefined) return;
      const next = book(this.#stored, total, dayOf(now));
      if (JSON.stringify(next) === JSON.stringify(this.#stored)) return;
      this.#stored = next;
      await writePrivateFile(this.#file, `${JSON.stringify(next)}\n`).catch(
        () => {},
      );
    });
    return this.#queue;
  }

  /** The last `count` days, oldest first, today last; a day before Core first looked has no numbers. */
  async list(count: number, now = Date.now()): Promise<UsageDay[]> {
    await this.look(now);
    const since = this.#stored.since;
    const helpers = this.helpersFrom();
    const from = helpers === undefined ? undefined : dayOf(helpers);
    const out: UsageDay[] = [];
    for (let back = count - 1; back >= 0; back--) {
      const date = new Date(now);
      date.setDate(date.getDate() - back);
      const day = dayOf(date.getTime());
      const known = since !== undefined && day >= since;
      const spent = this.#stored.days[day];
      out.push({
        date: day,
        ...(known ? { tokens: 0, cost: 0, ...spent } : {}),
        // Days before it were counted without them, so the numbers jump here.
        ...(day === from && since !== undefined && since < day
          ? { helpersFrom: true as const }
          : {}),
      });
    }
    return out;
  }

  close(): void {
    if (this.#timer !== undefined) clearInterval(this.#timer);
  }
}

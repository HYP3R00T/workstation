// What paid keys have cost, and the limits the owner set: dollars per day and per month for paid keys, and the share of
// a subscription that work without the owner may use. The models are wrapped once, so every request through them counts:
// conversations, helpers, summaries, pictures, decisions and what studios ask. A cost is the provider's token count
// times the catalog's price: a model without a price counts as nothing, and a request already on its way may end a
// little over the limit.
// At a limit the owner can say yes to go on: each yes is worth the limit once more, so there is always a next stop.
import type { SpendingState } from "@workstation/protocol";
import type { Logger } from "../../base/logging/logger.ts";
import { writePrivateFile } from "../../base/storage/home.ts";
import { asObject, readOrSetAside } from "../../base/storage/json-file.ts";
import type { MutableModels } from "../engine/ai.ts";
import { dayOf } from "./days.ts";

/** Whose work a request is: an answer to the owner's own message, or anything else. */
export type Who = "owner" | "background";
export type Limits = {
  /** Dollars; 0 is no limit. */
  day: number;
  month: number;
  /** Percent of a subscription's allowance; 100 is no limit. */
  share: number;
};
/** A limit that was reached; `key` names it with its day, month or window, so a yes counts for that one only. */
export type Reached = { key: string; text: string; until?: number };
/** How far a subscription's plan is used, on the one a request would go to now. */
export type PlanUse = {
  provider: string;
  name: string;
  usedPercent: number;
  resetsAt?: number;
};
type Asked = {
  provider: string;
  id: string;
  cost?: { input?: number; output?: number };
  /** The account chosen for the work alone, where the provider has several. */
  account?: string | undefined;
};
type Cost = { cost: { total: number } };
type Stored = {
  /** Dollars by local day. */
  days: Record<string, number>;
  /** What may be spent under a reached limit after a yes, by its key. */
  yes: Record<string, Partial<Record<Who, number>>>;
};

/** Enough for the longest month and the one before it. */
const KEEP_DAYS = 62;
const HOUR = 3_600_000;

type SpendingOptions = {
  path: string;
  models: Pick<
    MutableModels,
    "streamSimple" | "generateImages" | "classify" | "fetchDeferred"
  >;
  limits: () => Limits;
  isSubscription: (provider: string) => Promise<boolean>;
  planOf: (model: Asked) => Promise<PlanUse | undefined>;
  log: Logger;
  now?: () => number;
};

export const money = (dollars: number): string =>
  `$${dollars.toFixed(Number.isInteger(dollars) ? 0 : 2)}`;

export class Spending {
  readonly #options: SpendingOptions;
  readonly #now: () => number;
  #stored: Stored;
  #saving: Promise<void> = Promise.resolve();

  private constructor(options: SpendingOptions, stored: Stored) {
    this.#options = options;
    this.#now = options.now ?? Date.now;
    this.#stored = stored;
    this.#meter(options.models);
  }

  static async open(options: SpendingOptions): Promise<Spending> {
    const stored =
      readOrSetAside(options.path, asObject<Stored>, options.log) ?? {};
    return new Spending(options, {
      days: stored.days ?? {},
      yes: stored.yes ?? {},
    });
  }

  /** What was spent and what may be, for the Activity page. */
  state(): SpendingState {
    const { day, month } = this.#limits();
    return {
      today: this.#spent(this.#day()),
      month: this.#spent(this.#month()),
      ...(day.limit > 0 ? { dayLimit: day.limit } : {}),
      ...(month.limit > 0 ? { monthLimit: month.limit } : {}),
    };
  }

  /** The limit that stands in the way of a request to `model`, or undefined when it may go. */
  async reached(model: Asked, who: Who): Promise<Reached | undefined> {
    if (await this.#options.isSubscription(model.provider))
      return who === "owner" ? undefined : this.#planReached(model);
    // Nothing to count.
    const { input = 0, output = 0 } = model.cost ?? { input: 1 };
    if (input + output === 0) return undefined;
    const { day, month } = this.#limits();
    // The month first: a yes to the day alone would not let the work go on.
    for (const { key, limit, name, until } of [month, day]) {
      if (limit <= 0) continue;
      const spent = this.#spent(key);
      if (spent < Math.max(limit, this.#stored.yes[key]?.[who] ?? 0)) continue;
      return {
        key,
        until,
        text: `${name} limit of ${money(limit)} for paid keys is reached: ${money(spent)} spent.`,
      };
    }
    return undefined;
  }

  /** The owner lets `who` go on past a reached limit, by its worth once more. */
  async yes(key: string, who: Who): Promise<void> {
    const { day, month } = this.#limits();
    const found = [day, month].find((item) => item.key === key);
    // A subscription's share has no sum: a yes lasts until its window starts over.
    const upTo =
      found === undefined
        ? Number.MAX_SAFE_INTEGER
        : this.#spent(key) + found.limit;
    const before = this.#stored.yes[key];
    this.#stored.yes[key] = {
      ...before,
      owner: Math.max(before?.owner ?? 0, upTo),
      ...(who === "owner"
        ? {}
        : { background: Math.max(before?.background ?? 0, upTo) }),
    };
    this.#save();
    await this.#saving;
  }

  /** Waits for the last write; for closing. */
  async close(): Promise<void> {
    await this.#saving;
  }

  async #planReached(model: Asked): Promise<Reached | undefined> {
    const { share } = this.#options.limits();
    if (share >= 100) return undefined;
    const plan = await this.#options.planOf(model);
    if (plan === undefined || plan.usedPercent < share) return undefined;
    const key = `plan:${plan.provider}:${plan.resetsAt ?? this.#day()}`;
    if (this.#stored.yes[key]?.background !== undefined) return undefined;
    return {
      key,
      ...(plan.resetsAt === undefined ? {} : { until: plan.resetsAt }),
      text: `${plan.name} is ${Math.round(plan.usedPercent)}% used, and work without you may use ${share}% of it.`,
    };
  }

  #day = () => `day:${dayOf(this.#now())}`;
  #month = () => `month:${dayOf(this.#now()).slice(0, 7)}`;

  #limits() {
    const { day, month } = this.#options.limits();
    const now = new Date(this.#now());
    const [y, m, d] = [now.getFullYear(), now.getMonth(), now.getDate()];
    return {
      day: {
        key: this.#day(),
        limit: day,
        name: "Today's",
        until: new Date(y, m, d + 1).getTime(),
      },
      month: {
        key: this.#month(),
        limit: month,
        name: "This month's",
        until: new Date(y, m + 1, 1).getTime(),
      },
    };
  }

  /** The dollars spent in a day or month, by its key. */
  #spent(key: string): number {
    const at = key.slice(key.indexOf(":") + 1);
    return Object.entries(this.#stored.days).reduce(
      (sum, [day, cost]) => (day.startsWith(at) ? sum + cost : sum),
      0,
    );
  }

  async #count(provider: string, usage: Cost | undefined): Promise<void> {
    if (await this.#options.isSubscription(provider)) return;
    this.add(usage?.cost.total ?? 0);
  }

  /** Counts what something that is no model cost, such as an hour of sound. */
  add(cost: number): void {
    if (!(cost > 0)) return;
    const { days } = this.#stored;
    const day = dayOf(this.#now());
    days[day] = (days[day] ?? 0) + cost;
    for (const old of Object.keys(days).sort().slice(0, -KEEP_DAYS))
      delete days[old];
    this.#save();
  }

  #save(): void {
    this.#forgetOldYeses();
    const text = `${JSON.stringify(this.#stored)}\n`;
    this.#saving = this.#saving
      .then(() => writePrivateFile(this.#options.path, text))
      .catch((error: unknown) =>
        this.#options.log.warn("could not save what was spent", { error }),
      );
  }

  /** A yes to a day, month or window that is over is worth nothing any more. */
  #forgetOldYeses(): void {
    const now = this.#now();
    for (const key of Object.keys(this.#stored.yes)) {
      const at = key.slice(key.lastIndexOf(":") + 1);
      const over = /^\d+$/.test(at)
        ? Number(at) < now
        : at < dayOf(now - 24 * HOUR).slice(0, at.length);
      if (over) delete this.#stored.yes[key];
    }
  }

  /** Counts what each request through the models cost, however it ended. */
  #meter(models: SpendingOptions["models"]): void {
    const count = (provider: string, usage: Cost | undefined) =>
      this.#count(provider, usage);
    const stream = models.streamSimple.bind(models);
    models.streamSimple = (model, context, options) => {
      const answer = stream(model, context, options);
      // The answer names the provider it came from, which may be another subscription's.
      void answer
        .result()
        .then((message) => count(message.provider, message.usage))
        .catch(() => {});
      return answer;
    };
    const images = models.generateImages.bind(models);
    models.generateImages = async (model, context, options) => {
      const answer = await images(model, context, options);
      await count(model.provider, answer.usage);
      return answer;
    };
    const classify = models.classify.bind(models);
    models.classify = async (model, context, options) => {
      const answer = await classify(model, context, options);
      await count(model.provider, answer.usage);
      return answer;
    };
    const deferred = models.fetchDeferred.bind(models);
    models.fetchDeferred = async (model, handle, options) => {
      const answer = await deferred(model, handle, options);
      if (answer.stopReason !== "deferred")
        await count(model.provider, answer.usage);
      return answer;
    };
  }
}

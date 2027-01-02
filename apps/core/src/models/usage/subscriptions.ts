// How much of each subscription is used, and what happens when one runs out. Every model request goes through
// `streamSimple`, which this wraps once, so conversations, compaction and titles are all covered:
// - It counts the tokens Workstation spent on each subscription, and reads the share of the plan used and its reset
//   time when the provider's own answer carries them. Nothing is polled and no other tool is asked.
// - When a subscription's limit is reached, the same request goes to the closest model by price in the owner's picker
//   on another signed-in subscription, until the limit resets. From `switchAt` percent used, only conversations not
//   already running on it move. The conversation's chosen model is never changed, and a paid API key is never used instead.
import { isDeepStrictEqual } from "node:util";
import {
  baseProvider,
  resetNote,
  type SubscriptionUsage,
} from "@workstation/protocol";
import type { Logger } from "../../base/logging/logger.ts";
import { writePrivateFile } from "../../base/storage/home.ts";
import { asRecord, readOrSetAside } from "../../base/storage/json-file.ts";
import {
  type AssistantMessage,
  clampThinkingLevel,
  createAssistantMessageEventStream,
  type MutableModels,
} from "../engine/ai.ts";
import {
  ACCOUNT_HEADER,
  limitReached,
  type PlanWindow,
  type Response,
  WEEK_HOURS,
  windowsInEvent,
  windowsInHeaders,
} from "./plan-windows.ts";
import type { PlanUse } from "./spending.ts";

type Stream = MutableModels["streamSimple"];
type Model = Parameters<Stream>[0];
type Options = NonNullable<Parameters<Stream>[2]>;
type Record_ = {
  name?: string;
  /** Tokens per ten minutes, by the time the ten minutes began. */
  spent: Record<string, number>;
  windows?: PlanWindow[] | undefined;
  /** When it reported them. */
  checkedAt?: number;
  /** The limit was reached: until when, and whether the provider said so or it is Core's next try. */
  out?: { until: number; known: boolean };
  /** The model its work went to last, as "provider/model". */
  standIn?: string;
};

/** Between a provider and one of its accounts that is not in use. */
const PARKED = "#";
const parked = (provider: string, account: string) =>
  `${provider}${PARKED}${account}`;
/** Where an account's record is, with `used` the one in use. */
const keyOf = (provider: string, account: string, used: string) =>
  account === used ? provider : parked(provider, account);
const HOUR = 60 * 60_000;
const BUCKET = 10 * 60_000;
/** Pages hear of changes this often at most: several conversations can each bring one with every answer. */
const TELL_EVERY = 1000;
export type SubscriptionsOptions = {
  path: string;
  models: Pick<MutableModels, "streamSimple" | "getModel" | "getProvider">;
  /** The owner's model picker, as "provider/model". */
  picker: () => unknown;
  /** Whether what a provider does never goes to another by itself, as with a program of its own. */
  stays?: (provider: string) => boolean;
  /** The share of a plan used, in percent, from which new work goes elsewhere (the owner's setting for that provider). */
  switchAt: (provider: string) => number;
  /** Whether the provider is signed in with a subscription, not an API key. */
  isSubscription: (provider: string) => Promise<boolean>;
  /** Told when work starts going to another subscription's model, both as "provider/model". */
  onSwitch?: (from: string, to: string, why: string) => void;
  /**
   * Told when the account in use of a provider comes to `switchAt`, or to its limit (`out`). `first`: nothing was known
   * of its plan before.
   */
  onHigh?: (provider: string, how: { out: boolean; first: boolean }) => void;
  /** Which account of the provider answers now, where it has several. */
  accountOf?: (provider: string) => string;
  log: Logger;
  now?: () => number;
};

export class Subscriptions {
  readonly #options: SubscriptionsOptions;
  readonly #now: () => number;
  readonly #send: Stream;
  #records: Record<string, Record_>;
  #saving: Promise<void> | undefined;
  /** Whether a write is due that will have what changes now. */
  #due = false;
  readonly #listeners = new Set<() => void>();
  /** Runs for a while after they were told; what changes meanwhile is told at its end. */
  #told: NodeJS.Timeout | undefined;
  #untold = false;

  private constructor(
    options: SubscriptionsOptions,
    records: Record<string, Record_>,
  ) {
    this.#options = options;
    this.#now = options.now ?? Date.now;
    this.#records = records;
    this.#send = options.models.streamSimple.bind(options.models);
    options.models.streamSimple = (model, context, request) =>
      this.#stream(model, context, request);
  }

  static async open(options: SubscriptionsOptions): Promise<Subscriptions> {
    const records =
      readOrSetAside(options.path, asRecord<Record_>, options.log) ?? {};
    return new Subscriptions(options, records);
  }

  /** Tells of every change in how much is used, until the returned function is called. */
  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #tell(): void {
    this.#untold = this.#told !== undefined;
    if (this.#untold) return;
    for (const listener of this.#listeners) listener();
    this.#told = setTimeout(() => {
      this.#told = undefined;
      if (this.#untold) this.#tell();
    }, TELL_EVERY);
    this.#told.unref();
  }

  /** What the Activity page shows for each of these signed-in providers that is a subscription. */
  async list(providers: readonly string[]): Promise<SubscriptionUsage[]> {
    const shown: SubscriptionUsage[] = [];
    for (const provider of providers)
      if (await this.#options.isSubscription(provider))
        shown.push(this.#shown(provider));
    return shown;
  }

  /** How far the plan is used that a request to this model would go to now; undefined when its provider has not said. */
  async planOf(asked: {
    provider: string;
    id: string;
    /** The account chosen for the work alone. */
    account?: string | undefined;
  }): Promise<PlanUse | undefined> {
    const model = this.#options.models.getModel(asked.provider, asked.id);
    const key = this.#keyOf(asked.provider, asked.account);
    const { out } = this.#record(key);
    const other =
      out === undefined || model === undefined
        ? undefined
        : await this.#other(model, new Set(), Number.POSITIVE_INFINITY);
    const { name, windows } = this.#shown(other?.provider ?? key);
    const [most] = windows
      .filter((window) => window.usedPercent !== undefined)
      .sort((a, b) => (b.usedPercent ?? 0) - (a.usedPercent ?? 0));
    const provider = other?.provider ?? key;
    if (out !== undefined && other === undefined)
      return { provider, name, usedPercent: 100, resetsAt: out.until };
    return most === undefined
      ? undefined
      : {
          provider,
          name,
          usedPercent: most.usedPercent ?? 0,
          ...(most.resetsAt === undefined ? {} : { resetsAt: most.resetsAt }),
        };
  }

  /** A line for Athena on the subscriptions that are out or nearly so; undefined when there are none. */
  line(): string | undefined {
    const parts = Object.keys(this.#records).flatMap((provider) => {
      if (provider.includes(PARKED)) return [];
      const { name, windows, out, standIn } = this.#shown(provider);
      const high = windows.find(
        (item) => (item.usedPercent ?? 0) >= this.#options.switchAt(provider),
      );
      if (out === undefined && high === undefined) return [];
      const state =
        out !== undefined
          ? `${name} reached its usage limit${out.known ? ` until ${time(out.until)}` : ""}`
          : `${name} is at ${Math.round(high?.usedPercent ?? 0)}% of its ${high?.hours}-hour allowance${high?.resetsAt === undefined ? "" : `, which resets ${time(high.resetsAt)}`}`;
      return [
        `${state}${standIn === undefined ? "" : `; ${out === undefined ? "new work" : "its work"} goes to ${standIn}`}`,
      ];
    });
    return parts.length === 0
      ? undefined
      : `Subscriptions (Core switches by itself; no action needed): ${parts.join(". ")}.`;
  }

  /** The provider was signed in to again or disconnected: what was known of its limits may be another account's. */
  forget(provider: string): void {
    delete this.#records[provider];
    this.#save();
    this.#tell();
  }

  /** Another account of the provider answers from now on: what is known of each one's limits is kept apart. */
  swap(provider: string, from: string, to: string): void {
    const now = this.#records[provider];
    if (now !== undefined) this.#records[parked(provider, from)] = now;
    this.#records[provider] = this.#records[parked(provider, to)] ?? {
      spent: {},
    };
    delete this.#records[parked(provider, to)];
    this.#save();
    this.#tell();
  }

  /** One account's plan, with `used` the account that answers now. */
  ofAccount(provider: string, account: string, used: string) {
    return this.#shown(keyOf(provider, account, used));
  }

  /** What was asked about an account outside an answer. */
  told(provider: string, account: string, used: string, windows: PlanWindow[]) {
    this.#seen(keyOf(provider, account, used), windows);
  }

  /** Counts what helpers inside a program spent, on the account they ran with. */
  spentBy(provider: string, account: string | undefined, tokens: number): void {
    this.spent(this.#keyOf(provider, account), tokens);
  }

  /** An account was signed out of: another one may come in its place. */
  forgetAccount(provider: string, account: string, used: string): void {
    this.forget(keyOf(provider, account, used));
  }

  /** Waits for the last write; for closing. */
  async close(): Promise<void> {
    await this.#saving;
  }

  #record(provider: string): Record_ {
    this.#records[provider] ??= { spent: {} };
    const record = this.#records[provider];
    const now = this.#now();
    // What has started over is unknown again until the provider's next answer.
    if (record.out !== undefined && record.out.until <= now) delete record.out;
    record.windows = record.windows?.filter(
      (window) => window.resetsAt === undefined || window.resetsAt > now,
    );
    return record;
  }

  #shown(provider: string): SubscriptionUsage {
    const record = this.#record(provider);
    const now = this.#now();
    const reported = record.windows ?? [];
    const lengths = new Set([5, WEEK_HOURS, ...reported.map((w) => w.hours)]);
    const limited =
      record.out !== undefined ||
      this.#used(provider) >= this.#highOf(provider);
    return {
      provider,
      name:
        record.name ??
        this.#options.models.getProvider(provider)?.name ??
        provider,
      windows: [...lengths]
        .sort((a, b) => a - b)
        .map((hours) => ({
          hours,
          ...reported.find((window) => window.hours === hours),
          // Counted for a week back at most, so a longer window has no count.
          ...(hours > WEEK_HOURS
            ? {}
            : {
                tokens: Object.entries(record.spent).reduce(
                  (sum, [at, tokens]) =>
                    Number(at) > now - hours * HOUR ? sum + tokens : sum,
                  0,
                ),
              }),
        })),
      ...(record.checkedAt === undefined
        ? {}
        : { checkedAt: record.checkedAt }),
      ...(record.out === undefined ? {} : { out: record.out }),
      ...(limited && record.standIn !== undefined
        ? { standIn: record.standIn }
        : {}),
    };
  }

  /** The highest share used of any of the plan's windows, 0 when the provider has not said. */
  #used(provider: string): number {
    return Math.max(
      0,
      ...(this.#record(provider).windows ?? []).map((item) => item.usedPercent),
    );
  }

  #highOf(key: string): number {
    return this.#options.switchAt(key.split(PARKED)[0] ?? key);
  }

  /** The record of the account a response came from: another one may have been chosen since its answer began. */
  #keyFrom(provider: string, response: Response | undefined): string {
    return this.#keyOf(provider, response?.headers[ACCOUNT_HEADER]);
  }

  /** The record of one of a provider's accounts; of the one in use where none is named. */
  #keyOf(provider: string, account: string | undefined): string {
    const used = this.#options.accountOf?.(provider);
    return account === undefined || used === undefined
      ? provider
      : keyOf(provider, account, used);
  }

  #save(): void {
    if (this.#due) return;
    this.#due = true;
    const before = this.#saving;
    // A moment later, so the writes of one answer (its headers, then its tokens) become one.
    this.#saving = new Promise<void>((done) => setTimeout(done, 200))
      .then(async () => {
        await before;
        this.#due = false;
        await writePrivateFile(
          this.#options.path,
          `${JSON.stringify(this.#records)}\n`,
        );
      })
      .catch((error: unknown) =>
        this.#options.log.warn("could not save the subscriptions' usage", {
          error,
        }),
      );
  }

  #seen(provider: string, windows: PlanWindow[]): void {
    if (windows.length === 0) return;
    const before = this.#used(provider);
    const record = this.#record(provider);
    const first = (record.windows ?? []).length === 0;
    const same = isDeepStrictEqual(record.windows, windows);
    record.windows = windows;
    record.checkedAt = this.#now();
    const used = this.#used(provider);
    const high = this.#highOf(provider);
    this.#save();
    if (!same) this.#tell();
    if (before >= high || used < high) return;
    this.#options.log.warn(
      `${provider}: ${Math.round(used)}% of the plan used`,
    );
    if (!provider.includes(PARKED))
      this.#options.onHigh?.(provider, { out: false, first });
  }

  #count(key: string, message: AssistantMessage): void {
    this.spent(key, message.usage.totalTokens);
  }

  /** Counts tokens a subscription spent. */
  spent(provider: string, totalTokens: number): void {
    if (totalTokens <= 0) return;
    const now = this.#now();
    const record = this.#record(provider);
    const at = String(Math.floor(now / BUCKET) * BUCKET);
    record.spent[at] = (record.spent[at] ?? 0) + totalTokens;
    for (const key of Object.keys(record.spent))
      if (Number(key) <= now - WEEK_HOURS * HOUR) delete record.spent[key];
    this.#save();
  }

  /** The model closest in price to `model` in the owner's picker, on another subscription with room. */
  async #other(
    model: Model,
    tried: ReadonlySet<string>,
    below: number,
  ): Promise<Model | undefined> {
    const picker = this.#options.stays?.(model.provider)
      ? []
      : this.#options.picker();
    const price = (item: Model) =>
      Math.log(item.cost.input + item.cost.output + 0.01);
    const found: { model: Model; score: number }[] = [];
    for (const ref of Array.isArray(picker) ? picker : []) {
      if (typeof ref !== "string" || !ref.includes("/")) continue;
      const slash = ref.indexOf("/");
      const provider = ref.slice(0, slash);
      const other = this.#options.models.getModel(
        provider,
        ref.slice(slash + 1),
      );
      if (
        other === undefined ||
        // Another account at the same provider is for other work, not for getting round this one's limit.
        baseProvider(provider) === baseProvider(model.provider) ||
        tried.has(provider) ||
        this.#record(provider).out !== undefined ||
        this.#used(provider) >= below ||
        !(await this.#options.isSubscription(provider))
      )
        continue;
      found.push({
        model: other,
        // One that is nearly out itself comes after every one that is not.
        score:
          Math.abs(price(other) - price(model)) +
          (this.#used(provider) >= this.#highOf(provider) ? 100 : 0),
      });
    }
    return found.sort((a, b) => a.score - b.score)[0]?.model;
  }

  #movedTo(from: Model, to: Model, why: string): void {
    const ref = `${to.provider}/${to.id}`;
    const record = this.#record(from.provider);
    if (record.standIn !== ref) {
      this.#options.log.info(
        `${from.provider}/${from.id}: ${why}, so this request goes to ${ref}`,
      );
      this.#options.onSwitch?.(`${from.provider}/${from.id}`, ref, why);
    }
    record.standIn = ref;
    this.#save();
    this.#tell();
  }

  /** The model a request starts on: another subscription's when its own is out, or nearly and it is not on it yet. */
  async #start(model: Model, context: Parameters<Stream>[1]): Promise<Model> {
    const { out } = this.#record(model.provider);
    const last = context.messages.findLast((item) => item.role === "assistant");
    const high =
      this.#used(model.provider) >= this.#highOf(model.provider) &&
      (last === undefined || last.provider !== model.provider);
    if (out === undefined && !high) return model;
    const other = await this.#other(
      model,
      new Set(),
      out === undefined
        ? this.#highOf(model.provider)
        : Number.POSITIVE_INFINITY,
    );
    if (other === undefined) return model;
    this.#movedTo(
      model,
      other,
      out === undefined ? "nearly at its limit" : "at its limit",
    );
    return other;
  }

  #stream(
    model: Model,
    context: Parameters<Stream>[1],
    options: Options | undefined,
  ): ReturnType<Stream> {
    const stream = createAssistantMessageEventStream();
    void this.#run(model, context, options, stream).catch((error: unknown) => {
      stream.push({
        type: "error",
        reason: "error",
        error: failed(model, error, this.#now()),
      });
    });
    return stream;
  }

  async #run(
    asked: Model,
    context: Parameters<Stream>[1],
    options: Options | undefined,
    stream: ReturnType<Stream>,
  ): Promise<void> {
    // An API key, or a model that needs no sign-in: nothing to measure or switch.
    if (!(await this.#options.isSubscription(asked.provider))) {
      for await (const event of this.#send(asked, context, options))
        stream.push(event);
      return;
    }
    const tried = new Set<string>();
    let model = await this.#start(asked, context);
    for (;;) {
      tried.add(model.provider);
      const { provider } = model;
      let response: Response | undefined;
      let answering = false;
      let next: Model | undefined;
      for await (const event of this.#send(model, context, {
        ...(model === asked ? options : withLevelFor(model, options)),
        onResponse: async (found, from) => {
          response = found;
          this.#seen(
            this.#keyFrom(provider, found),
            windowsInHeaders(found.headers),
          );
          await options?.onResponse?.(found, from);
        },
        onProviderStreamEvent: async (event, from) => {
          this.#seen(provider, windowsInEvent(event));
          await options?.onProviderStreamEvent?.(event, from);
        },
      })) {
        const key = this.#keyFrom(provider, response);
        if (event.type === "done") this.#count(key, event.message);
        if (event.type === "error") {
          this.#count(key, event.error);
          const text = event.error.errorMessage ?? "";
          const limit =
            event.reason === "aborted"
              ? undefined
              : limitReached(text, response, this.#now());
          if (limit !== undefined) {
            const record = this.#record(key);
            const news = key === provider && record.out === undefined;
            record.out = limit;
            this.#save();
            this.#tell();
            if (news)
              this.#options.onHigh?.(provider, { out: true, first: false });
            next = await this.#other(asked, tried, Number.POSITIVE_INFINITY);
            if (next !== undefined) {
              this.#movedTo(asked, next, "at its limit");
              if (!answering) break;
              // Part of the answer is out already: the usual retry asks again, and that request starts on the other.
              event.error.errorMessage = `${provider} reached its usage limit part-way; going on with ${next.provider}/${next.id}. Please retry your request.`;
            } else
              event.error.errorMessage = `${text}\nUsage limit reached.${limit.known ? ` ${resetNote(limit.until)}` : ""}`;
          }
        }
        // An opening event without content is left out: the request may still move to another model.
        if ("partial" in event && event.partial.content.length > 0)
          answering = true;
        if (answering || event.type === "done" || event.type === "error")
          stream.push(event);
      }
      if (next === undefined || answering) return;
      model = next;
    }
  }
}

/** The request's options with a thinking level the other model has. */
function withLevelFor(model: Model, options: Options | undefined): Options {
  const { reasoning, ...rest } = options ?? {};
  if (reasoning === undefined) return rest;
  const level = clampThinkingLevel(model, reasoning);
  return level === "off" ? rest : { ...rest, reasoning: level };
}

function time(at: number): string {
  return new Date(at).toLocaleString("en-GB", {
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function failed(model: Model, error: unknown, now: number): AssistantMessage {
  const none = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  return {
    role: "assistant",
    content: [],
    api: model.api,
    provider: model.provider,
    model: model.id,
    usage: { ...none, totalTokens: 0, cost: { ...none, total: 0 } },
    stopReason: "error",
    errorMessage: error instanceof Error ? error.message : String(error),
    timestamp: now,
  };
}

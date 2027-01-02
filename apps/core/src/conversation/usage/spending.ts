// Work at a spending limit (models/usage/spending.ts). Each request of a conversation asks here first: one that is not an
// answer to the owner's own message waits until the limit starts over, is raised, or the owner lets it go on, and the
// Inbox says so. The owner's own message is asked about once, when it is sent, and then goes through.
import type { MessageSource, SpendingWait } from "@workstation/protocol";
import { given } from "../../base/shared/given.ts";
import { WorkspaceError } from "../../base/shared/workspace-error.ts";
import type { Context } from "../../models/engine/chord-context.ts";
import {
  type ConversationId,
  defineExtension,
  type EntryRecord,
  GenerationTask,
  type HookApi,
  hook,
} from "../../models/engine/durable.ts";
import {
  PROJECT_UPDATE_ENTRY,
  USER_ENTRY,
  type UserEntryData,
} from "../../models/engine/mapping.ts";
import type { Reached, Who } from "../../models/usage/spending.ts";
import { context, HostPart } from "../host/part.ts";
import type { HostParts } from "../host/parts.ts";

/** How often a waiting request looks again by itself, for a new day or a window that started over. */
const LOOK_MS = 15_000;
const DAY = 24 * 60 * 60_000;
const PAGE = 200;
const MOST_PAGES = 20;
/** How far up the helpers of helpers it looks for the owner's message. */
const MOST_PARENTS = 5;

type Wait = Reached & {
  who: Who;
  at: number;
  conversations: Set<number>;
  others: Set<string>;
};

export class SpendingLimits extends HostPart {
  readonly #waits = new Map<string, Wait>();
  readonly #wake = new Set<() => void>();
  /** When each conversation that waited went on: its time per task counts from then. */
  readonly wentOn = new Map<number, number>();

  waiting(id: number): boolean {
    return [...this.#waits.values()].some((wait) => wait.conversations.has(id));
  }

  /** The limits changed: whoever waits looks again. */
  look(): void {
    // Those that were turned away ask again themselves.
    for (const [id, wait] of this.#waits)
      if (wait.conversations.size === 0) this.#waits.delete(id);
    for (const wake of this.#wake) wake();
    this.store.publish();
  }

  /** Resolves when the conversation's next request may go. */
  async hold(
    id: number,
    model: { provider: string; modelId: string } | undefined,
    signal: AbortSignal | undefined,
  ): Promise<void> {
    if (model === undefined) return;
    let waited: string | undefined;
    try {
      while (signal?.aborted !== true) {
        const found = await this.#reached(id, model);
        const key =
          found === undefined ? undefined : `${found.who}:${found.key}`;
        if (key !== waited) {
          this.#leave(id, waited);
          if (found !== undefined) {
            this.#waitOn(found).conversations.add(id);
            this.env.log.info(`conversation ${id} waits: ${found.text}`);
          }
          waited = key;
          this.store.publish();
        }
        if (found === undefined) return;
        await this.#sleep(signal);
      }
    } finally {
      if (waited !== undefined) {
        this.#leave(id, waited);
        this.wentOn.set(id, Date.now());
        this.store.publish();
      }
    }
  }

  /** Why a call in a conversation, or one Core or a studio makes, may not use this model now; undefined when it may. */
  async refusal(
    model: { provider: string; id: string },
    by: { conversation: number } | { studio: string } | undefined,
  ): Promise<string | undefined> {
    const ref = { provider: model.provider, modelId: model.id };
    const found =
      by !== undefined && "conversation" in by
        ? await this.#reached(by.conversation, ref, model)
        : await this.#reached(undefined, ref, model);
    if (found === undefined) return undefined;
    if (by !== undefined && "studio" in by) {
      this.#waitOn(found).others.add(by.studio);
      this.store.publish();
    }
    return `${found.text} The person was told, and can let it go on.`;
  }

  /** What the owner is asked before their message goes out, or undefined when nothing stands in its way. */
  async question(id: number): Promise<(Reached & { ask: string }) | undefined> {
    // The model it was just set to, which its engine takes up when the message goes.
    const { state } = this.store;
    const model = this.host.models.modelOf(
      this.host.models.modelFor(state, this.store.find(id) ?? {}),
    );
    const found =
      model === undefined
        ? undefined
        : await this.env.spending?.reached(model, "owner");
    return found === undefined
      ? undefined
      : { ...found, ask: `${found.text} This message costs more.` };
  }

  /** The owner sent their message all the same. */
  async allow(key: string): Promise<void> {
    await this.env.spending?.yes(key, "owner");
    this.look();
  }

  /** The owner lets what waits go on. */
  async goOn(id: string): Promise<void> {
    const wait = this.#waits.get(id);
    if (wait === undefined)
      throw new WorkspaceError(404, "Nothing waits at that limit any more.");
    await this.env.spending?.yes(wait.key, wait.who);
    this.#waits.delete(id);
    this.look();
  }

  shown(): { spending?: SpendingWait[] } {
    const now = Date.now();
    const spending = [...this.#waits]
      .filter(
        ([, wait]) =>
          wait.conversations.size > 0 || (wait.until ?? wait.at + DAY) > now,
      )
      .map(([id, { text, at, until, conversations, others }]) => ({
        id,
        text,
        at,
        ...(until === undefined ? {} : { until }),
        conversations: [...conversations],
        others: [...others],
      }));
    return spending.length === 0 ? {} : { spending };
  }

  async #reached(
    id: number | undefined,
    ref: { provider: string; modelId: string },
    given?: { provider: string; id: string },
  ): Promise<(Reached & { who: Who }) | undefined> {
    const { spending } = this.env;
    const found = given ?? this.env.models.getModel(ref.provider, ref.modelId);
    if (spending === undefined || found === undefined) return undefined;
    const { accounts } = (id && this.store.recordFor(id)) || {};
    const model = { ...found, account: accounts?.[ref.provider] };
    // Reading whose work it is costs more than asking the limit, so that comes second.
    const background = await spending.reached(model, "background");
    if (background === undefined) return undefined;
    if (id === undefined || !(await this.#answersOwner(id)))
      return { ...background, who: "background" };
    const own = await spending.reached(model, "owner");
    return own === undefined ? undefined : { ...own, who: "owner" };
  }

  /** Whether what runs in a conversation answers the owner's own message, or helps one that does while it runs. */
  async #answersOwner(id: number, parents = 0): Promise<boolean> {
    const found = await this.env.harness.commit(async (tx) => {
      const query = {
        conversationId: id as ConversationId,
        order: "descending" as const,
      };
      const entries: EntryRecord[] = [];
      let page = await tx.scanEntries(query, PAGE);
      for (let pages = 1; ; pages++) {
        entries.push(...page.items);
        const said = ownerAsked(entries);
        if (said !== undefined) return { said };
        if (page.next === undefined || pages >= MOST_PAGES) break;
        page = await tx.scanEntries(query, PAGE, page.next);
      }
      return { said: false };
    }, context);
    if (found.said || parents >= MOST_PARENTS) return found.said;
    const record = await this.env.harness.commit(
      (tx) => tx.conversation(id as ConversationId),
      context,
    );
    const parent = record?.owner?.conversationId;
    return parent !== undefined && this.host.runs.unfinished.has(Number(parent))
      ? this.#answersOwner(Number(parent), parents + 1)
      : false;
  }

  #waitOn(found: Reached & { who: Who }): Wait {
    const id = `${found.who}:${found.key}`;
    const wait = this.#waits.get(id) ?? {
      ...found,
      at: Date.now(),
      conversations: new Set<number>(),
      others: new Set<string>(),
    };
    wait.text = found.text;
    this.#waits.set(id, wait);
    return wait;
  }

  #leave(id: number, key: string | undefined): void {
    const wait = key === undefined ? undefined : this.#waits.get(key);
    if (key === undefined || wait === undefined) return;
    wait.conversations.delete(id);
    if (wait.conversations.size + wait.others.size === 0)
      this.#waits.delete(key);
  }

  #sleep(signal: AbortSignal | undefined): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.#wake.delete(done);
        signal?.removeEventListener("abort", done);
        resolve();
      };
      const timer = setTimeout(done, LOOK_MS);
      this.#wake.add(done);
      signal?.addEventListener("abort", done, { once: true });
    });
  }
}

/**
 * Whether the newest run's input holds the owner's own message, reading back from its newest entry; undefined when these
 * entries do not reach the run's start.
 */
export function ownerAsked(
  entries: readonly EntryRecord[],
): boolean | undefined {
  const asked = askedBy(entries);
  return asked.source?.kind === "owner"
    ? true
    : asked.whole
      ? false
      : undefined;
}

/**
 * Who asked for the newest run, reading back from its newest entry: the owner when any of its input is theirs, else who
 * sent the last of it. An answer that ended before an input marks where that run began, and then the source is `whole`.
 */
export function askedBy(entries: readonly EntryRecord[]): {
  source?: MessageSource;
  whole: boolean;
} {
  let input = false;
  let source: MessageSource | undefined;
  for (const entry of entries) {
    if (entry.kind === USER_ENTRY || entry.kind === PROJECT_UPDATE_ENTRY) {
      const from = (entry.data as UserEntryData | undefined)?.from;
      if (entry.kind === USER_ENTRY && from?.trust === "owner")
        return { source: from.source, whole: true };
      source ??= from?.source;
      input = true;
      continue;
    }
    const answer = entry.model?.findLast((item) => item.role === "assistant");
    if (input && answer !== undefined && answer.stopReason !== "toolUse")
      return { ...given({ source }), whole: true };
  }
  return { ...given({ source }), whole: false };
}

export function spendingPoints(host: () => HostParts | undefined) {
  return defineExtension({
    name: "workstation-spending",
    hooks: [
      hook(GenerationTask, {
        beforeRequest: async (_, api: HookApi, chord: Context) => {
          const parts = host();
          if (parts?.env.spending === undefined) return undefined;
          await parts.spending.hold(
            Number(api.conversationId),
            (await api.agent(chord)).model,
            chord.abortSignal,
          );
          return undefined;
        },
      }),
    ],
  });
}

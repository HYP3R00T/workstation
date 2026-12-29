// What each answer came to: written down when it ends, for the Activity page and the usage, with what it spent meanwhile.
import type { ConversationInfo, Usage } from "@workstation/protocol";
import { MESSAGE_TASK } from "../../agent/tools/agent/tasks.ts";
import type { ActivityLog } from "../../base/storage/activity-log.ts";
import { type ConversationId, UsageDoc } from "../../models/engine/durable.ts";
import {
  subtractUsage,
  toUsage,
  ZERO_USAGE,
} from "../../models/engine/mapping.ts";
import { context, HostPart } from "../host/part.ts";
import { inWords, type RunFailure } from "../runs/failures.ts";
import { titleOf } from "../workspace/workspace.ts";
import { isQuiet, requestOf } from "./answer-news.ts";
import { answersIn, oneLine } from "./ended-answers.ts";

type Spent = { total: Usage; models: Record<string, Usage> };
const NOTHING: Spent = { total: ZERO_USAGE, models: {} };

export class AnswerLog extends HostPart {
  /** What happened on this machine, for the Activity page. */
  activity: ActivityLog | undefined;
  /** What each busy conversation had spent when it started, for what the answer cost. */
  readonly #spentAt = new Map<number, Promise<Spent>>();
  /** Each conversation's newest finished answer, for what a notification says of it. */
  readonly #last = new Map<
    number,
    NonNullable<ConversationInfo["lastAnswer"]>
  >();

  /** A conversation started to work. */
  began(id: number): void {
    this.#spentAt.set(id, this.#spent(id));
  }

  last(id: number): ConversationInfo["lastAnswer"] {
    return this.#last.get(id);
  }

  /** What a busy conversation has spent, in tokens, since its work started. */
  async spentNow(id: number): Promise<number> {
    const before = await this.#spentAt.get(id);
    return before === undefined
      ? 0
      : subtractUsage((await this.#spent(id)).total, before.total).totalTokens;
  }

  async #spent(id: number): Promise<Spent> {
    const usage = await this.env.harness
      .snapshot(UsageDoc, id as ConversationId, context)
      .catch(() => undefined);
    return toUsage(usage) ?? NOTHING;
  }

  /** When each piece of work that a conversation handed out and that still runs began. */
  #handedOut(id: number): number[] {
    const { tasks, unfinished } = this.host.runs;
    return [
      ...tasks
        .filter(
          (task) => task.kind === MESSAGE_TASK && task.conversationId === id,
        )
        .map((task) => task.since ?? Date.now()),
      ...this.store.state.conversations
        .filter((item) => item.delegatedBy === id && unfinished.has(item.id))
        .map((item) => item.updatedAt),
      ...(this.env.claude?.code.behind(id) ?? [])
        .filter((helper) => helper.agent)
        .map((helper) => helper.since),
    ];
  }

  /** Writes down the answer that just ended in a conversation. */
  async ended(
    id: number,
    failure: RunFailure | undefined,
    since: number | undefined,
  ): Promise<void> {
    const log = this.activity;
    const stored = this.store.find(id);
    const begun = this.#spentAt.get(id);
    this.#spentAt.delete(id);
    try {
      const helpers = await this.host.answers
        .countHelpers(id)
        .catch((error: unknown) => {
          this.env.log.warn("could not count helpers", { error });
          return {};
        });
      // Without its start what it spent is not known, and counts as nothing.
      const now = await this.#spent(id);
      const before = (await begun) ?? now;
      const spent = subtractUsage(now.total, before.total);
      await this.host.answers
        .ended(id, {
          ...{ since, before, now, helpers },
          failure: failure?.reason,
        })
        .catch((error: unknown) =>
          this.env.log.warn("could not write an answer's row", { error }),
        );
      if (stored === undefined) return;
      const { items } = await this.host.channels.page(id, undefined, 100);
      const last = answersIn(items).at(-1);
      // An older one is still the newest after a run that wrote none, such as a summary of older messages.
      if (
        failure === undefined &&
        last !== undefined &&
        last.at >= (since ?? 0)
      ) {
        this.#last.set(id, {
          at: last.at,
          text: last.text ?? "",
          ...(isQuiet(stored, requestOf(items), this.#handedOut(id))
            ? { quiet: true }
            : {}),
        });
        this.store.publish();
      }
      if (log === undefined) return;
      // Nothing was written, such as a summary of older messages: not an answer.
      if (last === undefined && failure === undefined) return;
      const why = failure === undefined ? undefined : inWords(failure);
      const ref = this.host.models.modelFor(this.store.state, stored);
      log.add({
        at: Date.now(),
        ...last,
        // The run ended without a failure, whatever its last message was.
        ...(failure === undefined ? { outcome: "answered" } : {}),
        ...(since === undefined ? {} : { ms: Date.now() - since }),
        ...(failure === undefined || why === undefined
          ? {}
          : {
              outcome: failure.reason === "aborted" ? "stopped" : "failed",
              ...(failure.reason === "aborted" ? {} : { text: oneLine(why) }),
            }),
        kind: "answer",
        conversationId: id,
        title: titleOf(stored),
        tokens: spent.totalTokens,
        cost: spent.cost,
        ...(ref === undefined
          ? {}
          : { model: `${ref.provider}/${ref.modelId}` }),
      });
    } catch (error) {
      this.env.log.warn("could not write down an answer", { error });
    }
  }

  /** The first time, the log starts with what each conversation's newest messages say. */
  async fill(): Promise<void> {
    const log = this.activity;
    if (log?.fresh !== true) return;
    for (const { id, title } of this.store.state.conversations)
      try {
        const { items } = await this.host.channels.page(id, undefined, 100);
        log.add(
          ...answersIn(items).map((answer) => ({
            ...answer,
            kind: "answer" as const,
            conversationId: id,
            title,
          })),
        );
      } catch (error) {
        this.env.log.warn("could not read what a conversation did", { error });
      }
  }
}

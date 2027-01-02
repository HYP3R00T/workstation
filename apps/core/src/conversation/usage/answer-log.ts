// What each answer came to: written down when it ends, for the Activity page and the usage, with what it spent meanwhile.
import {
  type ConversationInfo,
  onTeam,
  type Usage,
} from "@workstation/protocol";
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
import { reports, requestOf, waits } from "./answer-news.ts";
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

  /** Told what an answer says, or undefined for one that failed; says whether a schedule found nothing with it. */
  onAnswered: (id: number, text: string | undefined) => boolean = () => false;

  /** Work that was under way when Core started: when it began, and what it had spent by then, is not known. */
  readonly #unseen = new Set<number>();

  /** A conversation started to work, or was at work when Core started. */
  began(id: number, seen = true): void {
    if (!seen) this.#unseen.add(id);
    this.#spentAt.set(id, this.#spent(id));
  }

  /** Whether Core saw the work in this conversation begin. */
  saw(id: number): boolean {
    return !this.#unseen.has(id);
  }

  last(id: number): ConversationInfo["lastAnswer"] {
    return this.#last.get(id);
  }

  /** What a busy conversation has spent, in tokens, since its work started. */
  async spentNow(id: number): Promise<number> {
    return (await this.spentBy(id)).tokens;
  }

  /** The same, with the models it was spent on. */
  async spentBy(id: number): Promise<{ tokens: number; models: string[] }> {
    const before = await this.#spentAt.get(id);
    if (before === undefined) return { tokens: 0, models: [] };
    const now = await this.#spent(id);
    return {
      tokens: subtractUsage(now.total, before.total).totalTokens,
      models: Object.entries(now.models)
        .filter(
          ([model, { totalTokens }]) =>
            totalTokens > (before.models[model]?.totalTokens ?? 0),
        )
        .map(([model]) => model),
    };
  }

  async #spent(id: number): Promise<Spent> {
    const usage = await this.env.harness
      .snapshot(UsageDoc, id as ConversationId, context)
      .catch(() => undefined);
    return toUsage(usage) ?? NOTHING;
  }

  /** Whether one conversation has work from another that is not done. */
  #handed(id: number, by: number): boolean {
    return (this.store.state.work ?? []).some(
      (row) =>
        row.conversationId === id &&
        row.requestedBy === by &&
        (row.state === "queued" || row.state === "running"),
    );
  }

  /** When each piece of work that a conversation handed out and that still runs began. */
  handedOut(id: number): number[] {
    const { tasks, unfinished } = this.host.runs;
    return [
      ...tasks
        .filter(
          (task) => task.kind === MESSAGE_TASK && task.conversationId === id,
        )
        .map((task) => task.since ?? Date.now()),
      ...this.store.state.conversations
        .filter(
          (item) =>
            item.delegatedBy === id &&
            unfinished.has(item.id) &&
            // What a schedule of Athena's team started was not handed out.
            (!onTeam(item, id) || this.#handed(item.id, id)),
        )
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
    this.#unseen.delete(id);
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
      // A long piece of work puts many items after what was asked.
      const items = await this.host.channels.back(
        id,
        (found) => requestOf(found) !== undefined,
      );
      const last = answersIn(items).at(-1);
      // An older one is still the newest after a run that wrote none, such as a summary of older messages.
      if (
        failure === undefined &&
        last !== undefined &&
        last.at >= (since ?? 0)
      ) {
        const text = last.text ?? "";
        const request = requestOf(items);
        const athena = this.store.coordinatorId;
        // One that waits for others says what a schedule found only with its last answer.
        const waiting = waits(request, this.handedOut(id));
        const quiet = waiting || reports(stored, request, athena);
        const none = !waiting && this.onAnswered(id, text);
        const nothing =
          // The owner may have asked something there meanwhile, and that is for them.
          request?.by === "schedule" &&
          // What her team found is Athena's to tell.
          (none || (!waiting && onTeam(stored, athena)));
        this.#last.set(id, {
          ...{ at: last.at, text },
          ...(quiet || nothing ? { quiet: true } : {}),
          ...(nothing ? { nothing } : {}),
        });
        this.store.publish();
      }
      if (failure !== undefined) this.onAnswered(id, undefined);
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

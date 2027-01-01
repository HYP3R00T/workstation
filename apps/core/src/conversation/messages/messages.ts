// Sending to a conversation, and the controls on its run: stop, continue, withdraw, summarize and reset.
import {
  type CompactRequest,
  type Provenance,
  questionKey,
  type ResetRequest,
  type SendMessage,
  type SendResult,
} from "@workstation/protocol";
import { askMessage } from "../../agent/agents/be.ts";
import { AskSignal, answerKey } from "../../agent/tools/ask.ts";
import { prompts } from "../../base/prompts/registry.ts";
import { newsNotice, selectionNotice } from "../../base/provenance/envelope.ts";
import { WorkspaceError } from "../../base/shared/workspace-error.ts";
import {
  ConversationBusy,
  type ConversationId,
  type Harness,
} from "../../models/engine/durable.ts";
import { hookNotice } from "../hooks/hook-points.ts";
import { context, HostPart } from "../host/part.ts";
import { fromStudio } from "../workers/studio-work.ts";
import { replaced } from "../workspace/edits.ts";
import { type StoredConversation, titleFrom } from "../workspace/workspace.ts";
import type { Channel } from "./channel.ts";
import { submitMessage } from "./submit.ts";

/** A hook or a spending limit held the message back: 422 with its reason, or 428 when the owner's yes would let it through. */
export class HookRefusal extends WorkspaceError {}

export class Messages extends HostPart {
  /** What an agent is told beside the next message to its conversation: something the owner did that it did not see. */
  readonly news = new Map<number, string>();

  /**
   * Sends a message from `from` (the owner, an agent, a schedule): every caller says who is speaking, and the model
   * gets the text in that envelope. The first message titles a conversation that has no title yet.
   */
  async send(
    id: number,
    written: SendMessage,
    from: Provenance,
  ): Promise<SendResult> {
    if (this.host.runs.draining)
      throw new WorkspaceError(
        503,
        "Workstation is restarting: send this again in a minute.",
      );
    const channel = await this.host.channels.channel(id);
    const { message, notices } = await this.#hooked(channel, written, from);
    // `#name text` becomes that agent (Be) or hands the text to it as a child (Ask); the model never sees the `#name`.
    // An answer on a card is data for the agent, not text that may hold a command.
    const { card } = message;
    const commands = card === undefined;
    const hash = commands
      ? await this.host.activeAgent.hashCommand(id, message)
      : { changed: false, text: message.text, ask: undefined };
    const expanded = commands
      ? await this.host.skills.expandSkill(id, hash.text)
      : undefined;
    const plain =
      card === undefined
        ? (expanded?.text ?? (hash.changed ? hash.text : undefined))
        : `My answer on your card ${JSON.stringify(card.title)}: ${JSON.stringify({ chosen: card.chosen })}`;
    const modelText =
      hash.ask === undefined ? plain : askMessage(hash.ask, plain ?? hash.text);
    await this.host.workerPlaces.ready(id);
    await this.host.config.prepare(channel.conversation);
    const news = this.news.get(id);
    if (news !== undefined) notices.push(newsNotice(news));
    const files = await this.host.folders.keepFiles(id, message.files ?? []);
    const result = await submitMessage(
      channel.conversation,
      message,
      from,
      this.env.images,
      modelText,
      message.selection === undefined
        ? notices
        : [...notices, selectionNotice(message.selection)],
      files,
    );
    this.news.delete(id);
    this.env.tools.waits.messageCame(id);
    // The owner wrote in the chat while a question waited: in a conversation of its own, that is their reply. The
    // question steps aside, the agent's turn ends, and it reads the message next. A coordinated question (a project
    // coordinator's, or one a worker waits on) and a saved one stay waiting: only an answer to them settles them.
    if (from.trust === "owner" && card === undefined) {
      const stored = this.store.find(id);
      const coordinated =
        stored?.coordinatorOf !== undefined || stored?.workerOf !== undefined;
      for (const ask of channel.questions.all()) {
        const key = questionKey({ conversationId: id, callId: ask.callId });
        const record = (this.store.state.questions ?? []).find(
          (item) => item.key === key,
        );
        if (
          coordinated ||
          record?.worker !== undefined ||
          record?.savedAt !== undefined ||
          this.host.questions.answering.has(key)
        )
          continue;
        this.host.questions.questionAnswers.set(key, {
          outcome: "discuss",
          at: Date.now(),
        });
        await this.env.harness.signal(
          ask.taskId,
          AskSignal,
          answerKey(ask.callId),
          { outcome: "discuss" },
          context,
        );
      }
    }
    const named = await this.store.change(async (state) => {
      const stored = this.store.find(id, state);
      if (stored === undefined) return { state, result: undefined };
      // The title is what was asked, not the `#name` that chose who answers.
      const asked = hash.changed ? hash.text : message.text;
      const title = stored.titled
        ? undefined
        : titleFrom(asked || (message.files?.[0]?.name ?? "Image"));
      // Another agent handing it work makes it that agent's worker, shown in its tray.
      const by =
        from.wake === "delegation" && from.source.kind === "agent"
          ? from.source.conversationId
          : undefined;
      // New work brings an archived conversation back, and answers what a worker asked.
      const {
        archived: _archived,
        archivedAt: _archivedAt,
        asking: _asking,
        ...current
      } = stored;
      const next: StoredConversation = {
        ...current,
        updatedAt: Date.now(),
        ...(title === undefined ? {} : { title, titled: true }),
        ...(by === undefined || by === id ? {} : { delegatedBy: by }),
        ...(fromStudio(from) &&
        stored.ofStudio === undefined &&
        stored.coordinatorOf === undefined
          ? { ofStudio: {} }
          : {}),
      };
      return {
        state: {
          ...state,
          conversations: replaced(state.conversations, id, next),
        },
        result: title,
      };
    });
    if (named !== undefined)
      void this.host.background.nameWithModel(
        id,
        hash.changed ? hash.text : message.text,
        named,
      );
    return result;
  }

  /** The message as the owner's hooks leave it, with what they tell the model beside it, or a refusal. */
  async #hooked(
    channel: Channel,
    message: SendMessage,
    from: Provenance,
  ): Promise<{ message: SendMessage; notices: string[] }> {
    const step = { text: message.text, from: from.source.kind };
    const { hooks } = this.host;
    const said = await hooks.run("before-prompt", channel.id, step);
    const owner = from.trust === "owner";
    const limit = owner
      ? await this.host.spending.question(channel.id)
      : undefined;
    if (said?.stop !== undefined) throw new HookRefusal(422, said.stop);
    // Only the owner can say yes, and only to what they sent themself.
    const ask = [limit?.ask, said?.ask].filter((text) => text !== undefined);
    if (ask.length > 0 && !(owner && message.confirmed === true))
      throw new HookRefusal(owner ? 428 : 422, ask.join("\n\n"));
    if (limit !== undefined) await this.host.spending.allow(limit.key);
    const first = (await channel.stored.page(undefined, 1)).items.length === 0;
    const start = first
      ? await hooks.run("conversation-start", channel.id, step)
      : undefined;
    return {
      message:
        typeof said?.change === "string"
          ? { ...message, text: said.change }
          : message,
      notices: [...(start?.add ?? []), ...(said?.add ?? [])].map(hookNotice),
    };
  }

  async stop(id: number): Promise<void> {
    if (await this.host.workerRuns.stopQueued(id)) return;
    await (await this.host.channels.channel(id)).stop();
  }

  /** Takes a queued message back before it is placed. False when it was placed or settled meanwhile. */
  async withdraw(id: number, submissionId: number): Promise<boolean> {
    this.store.stored(this.store.state, id);
    const result = await this.env.harness.abortSubmission(
      submissionId as Parameters<Harness["abortSubmission"]>[0],
      context,
      id as ConversationId,
    );
    if (result === "not_found")
      throw new WorkspaceError(404, "No such queued message.");
    return result === "aborted";
  }

  /** Answers again from the context as it is, after a run that ended without an answer. */
  async continue(id: number): Promise<void> {
    const channel = await this.host.channels.channel(id);
    await this.host.workerPlaces.ready(id);
    await this.host.config.prepare(channel.conversation);
    try {
      await channel.conversation.submit({ type: "continue" }, context);
    } catch (error) {
      if (error instanceof ConversationBusy)
        throw new WorkspaceError(
          409,
          "The agent is still working. Wait for it, or stop it first.",
        );
      throw error;
    }
  }

  /**
   * Summarizes older messages now, and resolves once the summary is written: true if it was, false if there was too
   * little to summarize. The conversation keeps working meanwhile; the summary is placed at its next boundary.
   */
  async compact(id: number, request: CompactRequest): Promise<boolean> {
    const channel = await this.host.channels.channel(id);
    await this.host.config.prepare(channel.conversation);
    // The owner's words, else the machine's summary instructions (Preferences › Advanced › Instructions).
    const instructions =
      request.instructions?.trim() ||
      prompts.text("compaction.instructions").trim();
    const task = await channel.conversation.compact(
      instructions === "" ? undefined : instructions,
      context,
    );
    const { outcome } = (await this.env.harness.waitForTask(task, context))
      .state;
    if (outcome.status === "completed")
      return this.host.program.shorten(
        channel.conversation,
        outcome.result.entryId !== undefined ||
          outcome.result.submissionId !== undefined,
      );
    if (outcome.status === "aborted")
      throw new WorkspaceError(409, "The summary was stopped.");
    throw new WorkspaceError(
      502,
      `The summary failed: ${outcome.status === "orphaned" ? outcome.reason : outcome.error.message}`,
    );
  }

  /** Starts a new context, from nothing or from a handoff note. Older messages stay in the transcript. */
  async reset(id: number, request: ResetRequest): Promise<void> {
    const channel = await this.host.channels.channel(id);
    const handoff =
      request.handoff?.trim() || prompts.text("reset.handoff").trim();
    await channel.conversation.reset(
      handoff === "" ? undefined : handoff,
      context,
    );
  }
}

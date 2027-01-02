// A conversation whose model is changed from one program to the other, Claude Code or pi with a provider. An answer that
// runs ends where it began; what is written meanwhile is for the new one.
import {
  accountOf,
  accountStands,
  startsShorter,
} from "../../models/claude-code/session/account.ts";
import type { AssistantMessage } from "../../models/engine/ai.ts";
import {
  type AgentChange,
  type Conversation,
  type ConversationId,
  configure,
  defineExtension,
  GenerationTask,
  hook,
  InboxDoc,
  LiveDoc,
} from "../../models/engine/durable.ts";
import { ACCOUNT_ENTRY, SHORTER_ENTRY } from "../../models/engine/mapping.ts";
import { programOf } from "../../models/programs/programs.ts";
import { context, HostPart } from "../host/part.ts";
import type { HostParts } from "../host/parts.ts";

type Runs = { provider: string } | undefined;

/** Whether two models are run by different programs. */
export const otherProgram = (one: Runs, other: Runs): boolean =>
  programOf(one) !== programOf(other);

export class ProgramChange extends HostPart {
  /** Whether an answer runs, and whether messages wait behind it. */
  async now(id: ConversationId): Promise<{ runs: boolean; queued: boolean }> {
    return this.env.harness.commit(
      async (tx) => ({
        runs: (await tx.doc(LiveDoc, id)).run !== undefined,
        queued: (await tx.doc(InboxDoc, id)).items.length > 0,
      }),
      context,
    );
  }

  /**
   * Takes the other program for a conversation. A long talk Claude Code had goes on from a short account of it; the other
   * way round Claude Code is told of what it missed as it is asked (models/claude-code/session/request.ts). `answer` is
   * one that ends just now and is not in the conversation yet.
   */
  async take(
    conversation: Conversation,
    want: AgentChange & { model: { provider: string; modelId: string } },
    answer?: AssistantMessage,
  ): Promise<void> {
    const sessions = this.env.claude?.code.saved;
    const id = Number(conversation.id);
    const account =
      sessions === undefined || programOf(want.model).sumsUp
        ? undefined
        : accountOf(
            sessions,
            id,
            [
              ...(await conversation.context(context)).messages,
              ...(answer === undefined ? [] : [answer]),
            ],
            this.host.models.modelOf(want.model)?.contextWindow,
          );
    // Together, so that nobody ever answers from the whole of a talk that is too long for them.
    await conversation.commit(async (tx) => {
      await configure(tx, conversation.id, want);
      if (account !== undefined)
        await conversation.admit(tx, {
          type: "write",
          entry: { kind: ACCOUNT_ENTRY, model: account, head: "self" },
        });
    }, context);
    if (account !== undefined && sessions !== undefined)
      accountStands(sessions, id, account[0]);
  }

  /**
   * After a summary that was asked for; `summarized` is whether the record got one. A program that keeps its own session
   * goes on from it, and from an account where the record had too little beside it: a line in the chat
   * says so, which no model is sent. False where nothing got shorter.
   */
  async shorten(
    conversation: Conversation,
    summarized: boolean,
  ): Promise<boolean> {
    const id = Number(conversation.id);
    const sessions = this.env.claude?.code.saved;
    const { state } = this.host.store;
    const stored = state.conversations.find((item) => item.id === id);
    if (
      sessions === undefined ||
      !this.host.models.program(state, stored).sumsUp
    )
      return summarized;
    const shorter = startsShorter(sessions, id, summarized);
    if (shorter && !summarized)
      await conversation.commit(
        (tx) =>
          conversation.admit(tx, {
            type: "write",
            entry: { kind: SHORTER_ENTRY },
          }),
        context,
      );
    return shorter;
  }
}

/** As an answer ends: what is queued behind it is answered by the program chosen meanwhile. */
export const programPoints = (host: () => HostParts | undefined) =>
  defineExtension({
    name: "workstation-program",
    hooks: [
      hook(GenerationTask, {
        onYield: async (answer, { conversationId }) => {
          await host()?.config.afterAnswer(
            conversationId as ConversationId,
            answer,
          );
          return undefined;
        },
      }),
    ],
  });

// A conversation whose model is changed from one program to the other, Claude Code or pi with a provider. An answer that
// runs ends where it began; what is written meanwhile is for the new one.
import { CLAUDE_CODE } from "../../models/claude-code/models.ts";
import {
  accountOf,
  accountStands,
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
import { ACCOUNT_ENTRY } from "../../models/engine/mapping.ts";
import { context, HostPart } from "../host/part.ts";
import type { HostParts } from "../host/parts.ts";

type Runs = { provider: string } | undefined;

/** Whether two models are run by different programs. */
export const otherProgram = (one: Runs, other: Runs): boolean =>
  (one?.provider === CLAUDE_CODE) !== (other?.provider === CLAUDE_CODE);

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
      sessions === undefined || want.model.provider === CLAUDE_CODE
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

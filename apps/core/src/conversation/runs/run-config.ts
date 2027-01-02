// What a conversation runs with (model, folder, instructions, tools, limits), brought up to date before each answer.
import { hasSearch } from "../../agent/tools/catalog.ts";
import { given } from "../../base/shared/given.ts";
import type { AssistantMessage } from "../../models/engine/ai.ts";
import type {
  CompactionSettings,
  Conversation,
  ConversationId,
} from "../../models/engine/durable.ts";
import { context, HostPart } from "../host/part.ts";
import {
  compactionFor,
  projectOf,
  type StoredConversation,
  type WorkspaceState,
} from "../workspace/workspace.ts";
import { otherProgram } from "./change-program.ts";

/**
 * The room kept for the answer that makes a conversation summarize at `summarizeAt` percent of its limit: the window
 * less that point. Undefined when the model's window is unknown.
 */
export function reserveFor(
  window: number | undefined,
  context: { limit: number; summarizeAt: number },
): number | undefined {
  if (window === undefined || window <= 0) return undefined;
  const limit = context.limit > 0 ? Math.min(context.limit, window) : window;
  const at = Math.floor((limit * context.summarizeAt) / 100);
  return Math.max(1024, window - at);
}

/** Whether two tool lists hold the same tools in the same order. */
function sameNames(
  have: readonly { name: string }[],
  want: readonly { name: string }[],
): boolean {
  return (
    have.length === want.length &&
    have.every((tool, index) => tool.name === want[index]?.name)
  );
}

export class RunConfig extends HostPart {
  /** What a conversation runs with: its own model, and its project's folder and instructions. */
  agentFor(state: WorkspaceState, conversation: StoredConversation) {
    const defaults = this.host.models.defaults(state);
    const model = this.host.models.modelFor(state, conversation);
    return {
      model,
      thinkingLevel: this.host.models.thinking(
        model,
        conversation.thinkingLevel ?? defaults.thinkingLevel,
      ).level,
      cwd: this.host.folders.folderOf(state, conversation) ?? null,
      instructions: this.host.instructions.fixedOf(state, conversation),
      tools: this.host.tools.toolsFor(state, conversation),
      extensions: this.env.tools.extensionsFor({
        projectId: projectOf(state, conversation).project?.id,
        agent: conversation.agent,
        leads:
          conversation.id === this.store.coordinatorId ||
          conversation.coordinatorOf !== undefined,
      }),
      ...this.#runFor(state, conversation),
    };
  }

  /**
   * Its turn limit and compaction choice: its own, else its project's, else the defaults (compaction then follows the
   * harness's).
   */
  #runFor(
    state: WorkspaceState,
    conversation: StoredConversation,
  ): {
    maxTurns: number | null;
    compaction: CompactionSettings | null;
  } {
    const defaults = this.env.runDefaults();
    const turns = conversation.maxTurns ?? defaults.maxTurns;
    return {
      maxTurns: turns > 0 ? turns : null,
      compaction: this.compactionOf(state, conversation),
    };
  }

  /** When its older messages become a summary, as the program and the model that answer in it need it. */
  compactionOf(
    state: WorkspaceState,
    conversation: StoredConversation,
  ): CompactionSettings | null {
    const defaults = this.env.runDefaults();
    const compaction = compactionFor(
      projectOf(state, conversation).project,
      conversation,
    );
    // The context limit becomes the room kept for the answer, unless the project or the conversation set that room.
    if (
      compaction.reserveTokens === undefined &&
      defaults.context !== undefined
    ) {
      const model = this.host.models.answering(state, conversation);
      const window = this.host.models.modelOf(model)?.contextWindow;
      const reserve = reserveFor(window, defaults.context);
      if (reserve !== undefined) compaction.reserveTokens = reserve;
    }
    // It keeps its own session short, and Durable's record of the whole conversation stays.
    if (this.host.models.program(state, conversation).sumsUp)
      compaction.enabled = false;
    return Object.keys(compaction).length === 0 ? null : compaction;
  }

  /** Brings a conversation's stored agent in line with the workspace before it answers. */
  async prepare(conversation: Conversation): Promise<void> {
    // The notes are a file the owner may have edited since the last answer: the project's, or Athena's own. So are
    // her role and operating files, and a Lead's lead.md.
    if (conversation.id === this.store.coordinatorId)
      await this.host.coordinatorFiles.syncCoordinator();
    const leadOf = this.store.stored(
      this.store.state,
      conversation.id,
    )?.coordinatorOf;
    if (leadOf !== undefined) await this.host.coordinatorFiles.readLead(leadOf);
    await this.host.notes.readNotes(
      conversation.id === this.store.coordinatorId
        ? "global"
        : projectOf(
            this.store.state,
            this.store.stored(this.store.state, conversation.id),
          ).project?.id,
    );
    const stored = this.store.stored(this.store.state, conversation.id);
    this.host.answers.begins(stored);
    await this.host.making.readTools(conversation.id);
    this.host.instructions.readState(this.store.state, stored);
    const { same, want, other } = await this.#change(conversation, stored);
    if (same) return;
    if (!other) await conversation.configure(want, context);
    // An answer that runs ends where it began, with what it began with (`afterAnswer` takes it from there).
    else if (!(await this.host.program.now(conversation.id)).runs)
      await this.host.program.take(conversation, want);
  }

  /** The other program was chosen while this answer ran: it takes what is queued behind it. */
  async afterAnswer(
    id: ConversationId,
    answer: AssistantMessage,
  ): Promise<void> {
    const stored = this.store.find(id);
    if (stored === undefined || !(await this.host.program.now(id)).queued)
      return;
    const { conversation } = await this.host.channels.channel(id);
    const { want, other } = await this.#change(conversation, stored);
    if (other) await this.host.program.take(conversation, want, answer);
  }

  /** What a conversation is to run with, whether it does already, and whether another program runs it then. */
  async #change(conversation: Conversation, stored: StoredConversation) {
    await this.host.activeAgent.readModel(stored);
    const want = await this.host.activeAgent.withActiveAgent(
      stored,
      this.agentFor(this.store.state, stored),
    );
    const have = await conversation.agent(context);
    // With `abilities` already on, the tools the agent has loaded stay as they are.
    const modelTools =
      hasSearch(have.tools) && hasSearch(want.tools)
        ? undefined
        : this.env.tools.declared(want.tools);
    const same =
      have.model?.provider === want.model.provider &&
      have.model?.modelId === want.model.modelId &&
      have.thinkingLevel === want.thinkingLevel &&
      (have.cwd ?? null) === want.cwd &&
      (have.instructions ?? null) === want.instructions &&
      (have.maxTurns ?? null) === want.maxTurns &&
      JSON.stringify(have.compaction ?? null) ===
        JSON.stringify(want.compaction ?? null) &&
      sameNames(have.tools, want.tools) &&
      this.env.tools.leavesOut(have.extensions, want.extensions);
    return {
      same,
      want: { ...want, ...given({ modelTools }) },
      other: have.model !== undefined && otherProgram(have.model, want.model),
    };
  }
}

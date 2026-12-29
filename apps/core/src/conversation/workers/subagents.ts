// Child conversations a tool call owns: read-only, and never in the conversation list.
import type { Page, SubagentInfo, SubagentList } from "@workstation/protocol";
import { ANCHOR_TASK, MESSAGE_TASK } from "../../agent/tools/agent/tasks.ts";
import { WorkspaceError } from "../../base/shared/workspace-error.ts";
import type { ConversationId } from "../../models/engine/durable.ts";
import { context, HostPart } from "../host/part.ts";
import type { Channel } from "../messages/channel.ts";

export class Subagents extends HostPart {
  /** The child conversations `id`'s tool calls own, newest first. */
  async agents(id: number): Promise<SubagentList> {
    this.store.stored(this.store.state, id);
    const records = await this.env.harness.commit(
      async (tx) =>
        (
          await tx.scanConversations(
            { ownerConversationId: id as ConversationId, order: "descending" },
            100,
          )
        ).items,
      context,
    );
    const live = new Map(this.host.runs.tasks.map((task) => [task.id, task]));
    const agents: SubagentInfo[] = [];
    for (const record of records) {
      if (record.owner === undefined) continue;
      const handle = await this.env.harness.conversation(record.id, context);
      const first = (
        await handle?.entries({ order: "ascending" }, 1, undefined, context)
      )?.items[0];
      const content = first?.model?.[0]?.content;
      const text = Array.isArray(content)
        ? content
            .map((block) => (block.type === "text" ? block.text : ""))
            .join("")
        : typeof content === "string"
          ? content
          : "";
      const task = live.get(record.owner.taskId);
      // A background agent's anchor lives until it is stopped, so the agent can be messaged again: it runs only while
      // one of its messages waits for an answer, and dates from the oldest of those.
      const messages =
        task?.kind === ANCHOR_TASK
          ? this.host.runs.tasks.filter(
              (item) => item.owner === task.id && item.kind === MESSAGE_TASK,
            )
          : [];
      const running =
        task !== undefined &&
        (task.kind !== ANCHOR_TASK || messages.length > 0);
      const busySince =
        messages.length === 0
          ? undefined
          : Math.min(...messages.map((item) => item.since ?? Date.now()));
      // A worker is filed in the workspace with its start; any other child is dated only while it runs.
      const started =
        busySince ?? this.store.find(record.id)?.createdAt ?? task?.since;
      agents.push({
        id: record.id,
        taskId: record.owner.taskId,
        task: text.slice(0, 300),
        running,
        ...(this.host.workerRuns.queued(record.id) ? { queued: true } : {}),
        ...(this.host.workerRuns.waitsForMemory(record.id)
          ? { waitsForMemory: true }
          : {}),
        background: task?.background ?? false,
        ...(started === undefined ? {} : { startedAt: started }),
      });
    }
    return { agents };
  }

  /** The children running beside a child, started by the same conversation, by the first words of their tasks. */
  async beside(id: number): Promise<{ id: number; title: string }[]> {
    const own = await this.env.harness.commit(
      (tx) => tx.conversation(id as ConversationId),
      context,
    );
    if (own?.owner === undefined) return [];
    const { agents } = await this.agents(Number(own.owner.conversationId));
    return agents
      .filter((agent) => agent.id !== id && this.host.runs.busy.has(agent.id))
      .map((agent) => ({
        id: agent.id,
        title:
          this.store.find(agent.id)?.title ??
          agent.task
            .replace(/<\/?message\b[^>]*>/g, "")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 80),
      }));
  }

  /** A page of a child conversation's transcript. Only conversations a task owns are served here. */
  async agentPage(
    id: number,
    before: number | undefined,
    limit: number,
  ): Promise<Page> {
    return (await this.#childChannel(id)).stored.page(before, limit);
  }

  async #childChannel(id: number): Promise<Channel> {
    const record = await this.env.harness.commit(
      (tx) => tx.conversation(id as ConversationId),
      context,
    );
    if (record?.owner === undefined)
      throw new WorkspaceError(404, "No such subagent.");
    return this.host.channels.openChannel(id);
  }
}

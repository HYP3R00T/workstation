// Tending agents that work in the background: one more message, waiting for the answers it owes, stopping it, and the list.

import { given } from "../../../base/shared/given.ts";
import type { Context } from "../../../models/engine/chord-context.ts";
import type {
  ConversationId,
  TaskId,
  ToolExecutionApi,
  ToolExecutionResult,
  Tx,
} from "../../../models/engine/durable.ts";
import { workers } from "../../agents/use.ts";
import type { AgentArgs } from "./args.ts";
import { hasOpenQuestions } from "./child.ts";
import { NO_OWNER_REQUEST, requestFor } from "./owner-request.ts";
import { type AgentResult, reply } from "./reply.ts";
import {
  AgentJoin,
  AgentMessage,
  AgentStop,
  AgentWaited,
  ANCHOR_TASK,
  childOf,
  live,
  MESSAGE_TASK,
  type MessageInput,
} from "./tasks.ts";

/** The running background agent of this conversation with that ID. */
async function anchorOf(
  id: number | undefined,
  api: ToolExecutionApi,
  context: Context,
) {
  if (id === undefined) return undefined;
  const found = await api.getTask(id as TaskId, context);
  return found?.kind === ANCHOR_TASK &&
    found.conversationId === api.conversationId &&
    live(found)
    ? found
    : undefined;
}

export async function messageAgent(
  args: AgentArgs,
  api: ToolExecutionApi,
  context: Context,
): Promise<ToolExecutionResult> {
  const anchor = await anchorOf(args.id, api, context);
  const child = anchor === undefined ? undefined : childOf(anchor);
  if (anchor === undefined || child === undefined)
    return reply(`No running background agent ${args.id}.`, true);
  if (args.text === undefined || args.text.trim() === "")
    return reply("Give the text.", true);
  const ownerRequest = await requestFor(args, api, context);
  if (ownerRequest === "missing") return reply(NO_OWNER_REQUEST, true);
  await api.createTask(
    AgentMessage,
    {
      anchor: Number(anchor.id),
      child,
      text: args.text,
      mode: (args.steer === true
        ? "steer"
        : "followUp") as MessageInput["mode"],
      ...given({ ownerRequest }),
    },
    { ownership: { kind: "task", taskId: anchor.id }, key: "message" },
    context,
  );
  return reply(
    `Queued a message for background agent ${anchor.id}. Delivery and execution are separate; its answer comes back to you as a message.`,
  );
}

/** Waits for the answers an agent owes and gives them here, instead of each coming as a message. */
export async function waitForAgent(
  args: AgentArgs,
  api: ToolExecutionApi,
  context: Context,
): Promise<AgentResult> {
  const checkpoint = api.checkpoint as { waiting: number[] } | undefined;
  const join = async (waiting: number[]): Promise<AgentResult> => {
    const joinTask = await api.createTask(
      AgentJoin,
      { reporters: waiting },
      { ownership: { kind: "task", taskId: api.taskId }, key: "join" },
      context,
    );
    return {
      kind: "wait",
      on: [joinTask],
      policy: "allSettled",
      checkpoint: { waiting },
    };
  };
  if (checkpoint !== undefined) {
    const answers: string[] = [];
    for (const id of checkpoint.waiting) {
      const done = await api.getTask(id as TaskId, context);
      const outcome = (
        done?.state as { outcome?: { status: string; result?: unknown } }
      )?.outcome;
      answers.push(
        outcome?.status === "completed"
          ? String(outcome.result)
          : `(${outcome?.status ?? "gone"})`,
      );
    }
    return reply(answers.join("\n\n---\n\n"));
  }
  if (workers.behind(api.conversationId))
    return reply(
      "You do not wait here: its report wakes you. End your turn, so that the person can reach you.",
      true,
    );
  const anchor = await anchorOf(args.id, api, context);
  if (anchor === undefined)
    return reply(`No running background agent ${args.id}.`, true);
  const pending = await api.commit(async (tx) => {
    const messages = (
      await tx.scanTasks(
        { conversationId: api.conversationId, kind: MESSAGE_TASK },
        200,
      )
    ).items.filter(
      (task) =>
        live(task) && (task.input as MessageInput).anchor === Number(anchor.id),
    );
    for (const message of messages)
      await tx.signal(message.id, AgentWaited, "waited", {
        taskId: Number(api.taskId),
      });
    return messages.map((message) => Number(message.id));
  }, context);
  if (pending.length === 0)
    return reply(`Background agent ${anchor.id} has nothing pending.`);
  return join(pending);
}

export async function stopAgent(
  args: AgentArgs,
  api: ToolExecutionApi,
  context: Context,
): Promise<ToolExecutionResult> {
  const anchor = await anchorOf(args.id, api, context);
  if (anchor === undefined)
    return reply(`No running background agent ${args.id}.`, true);
  await api.commit(
    (tx) => tx.signal(anchor.id, AgentStop, "stop", {}),
    context,
  );
  return reply(`Background agent ${anchor.id} is stopping.`);
}

/** The background agents a conversation started, newest first, and how each stands. */
export async function agentsOf(
  tx: Tx,
  conversationId: ConversationId,
): Promise<{ live: boolean; line: string }[]> {
  const anchors = await tx.scanTasks(
    {
      conversationId,
      kind: ANCHOR_TASK,
      order: "descending",
    },
    50,
  );
  const reporters = await tx.scanTasks(
    {
      conversationId,
      kind: MESSAGE_TASK,
      order: "descending",
    },
    200,
  );
  const active = new Map<number, { queued: number; running: number }>();
  const blocked = new Map<number, boolean>();
  for (const reporter of reporters.items) {
    const { anchor, child } = reporter.input as MessageInput;
    if (reporter.state.status === "terminal") {
      if (!blocked.has(anchor)) {
        const result = reporter.state.outcome;
        blocked.set(
          anchor,
          result.status === "completed" &&
            typeof result.result === "string" &&
            hasOpenQuestions(result.result),
        );
      }
      continue;
    }
    if (!live(reporter)) continue;
    const counts = active.get(anchor) ?? { queued: 0, running: 0 };
    const submission = await tx.submissionByRequest(
      child as ConversationId,
      `agent-message:${reporter.id}`,
    );
    if (submission?.status === "placed") counts.running++;
    else if (submission === undefined || submission.status === "queued")
      counts.queued++;
    active.set(anchor, counts);
  }
  return anchors.items.map((anchor) => {
    const { queued, running } = active.get(Number(anchor.id)) ?? {
      queued: 0,
      running: 0,
    };
    let status = "idle";
    if (!live(anchor)) status = "ended";
    else if (running > 0)
      status = queued > 0 ? `running (${queued} queued)` : "running";
    else if (queued > 0 || childOf(anchor) === undefined) status = "queued";
    else if (blocked.get(Number(anchor.id))) status = "blocked";
    return {
      live: live(anchor),
      line: `${anchor.id}: ${status} · ${(anchor.input as { task: string }).task.slice(0, 120)}`,
    };
  });
}

export async function listAgents(
  api: ToolExecutionApi,
  context: Context,
): Promise<ToolExecutionResult> {
  const list = await api.commit(
    (tx) => agentsOf(tx, api.conversationId),
    context,
  );
  return reply(
    list.map(({ line }) => line).join("\n") || "No background agents.",
  );
}

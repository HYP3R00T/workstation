// Starting an agent on a task, in one of two ways. In the foreground the call owns the child conversation, so Stop on the
// parent stops it too, and the call parks on Durable's `SubmissionSettled` signal while the child works: it holds no
// process and survives a restart. In the background an anchor task owns the child (tasks.ts), and this call ends at once.
// Durable's README, "Abort and Subagents".
import { given } from "../../../base/shared/given.ts";
import { endTurn } from "../../../computer/worktrees/folder-lock.ts";
import type { Context } from "../../../models/engine/chord-context.ts";
import {
  SubmissionSettled,
  type ToolExecutionApi,
  type ToolExecutionResult,
} from "../../../models/engine/durable.ts";
import {
  agentDefs,
  branchLine,
  type Cast,
  castAgent,
  workers,
} from "../../agents/use.ts";
import type { AgentArgs } from "./args.ts";
import {
  type AnswerMessage,
  agentInput,
  childLacks,
  createChild,
  fromParent,
  inItsPlace,
  reportOf,
  withPreface,
} from "./child.ts";
import {
  NO_OWNER_REQUEST,
  type OwnerRequest,
  requestFor,
} from "./owner-request.ts";
import { type AgentResult, reply } from "./reply.ts";
import { Anchor } from "./tasks.ts";

export async function startAgent(
  args: AgentArgs,
  api: ToolExecutionApi,
  context: Context,
): Promise<AgentResult> {
  const { task } = args;
  const background =
    args.background === true || workers.behind(api.conversationId);
  if (task === undefined || task.trim() === "")
    return reply("Give the task.", true);
  const answered = background ? undefined : await collectAnswer(api, context);
  if (answered !== undefined) return answered;
  const cast = await castAgent(api.conversationId, args, api.models);
  if ("error" in cast) return reply(cast.error, true);
  const ownerRequest = await requestFor(args, api, context);
  if (ownerRequest === "missing") return reply(NO_OWNER_REQUEST, true);
  const start = background ? startBackground : startWaiting;
  return start(task, cast, ownerRequest, api, context);
}

async function startBackground(
  task: string,
  cast: Cast,
  ownerRequest: OwnerRequest | undefined,
  api: ToolExecutionApi,
  context: Context,
): Promise<ToolExecutionResult> {
  const id = await api.createTask(
    Anchor,
    {
      task,
      ...cast,
      ...given({ ownerRequest }),
    },
    {
      ownership: { kind: "conversation" },
      background: true,
      key: "anchor",
    },
    context,
  );
  return reply(
    workers.behind(api.conversationId)
      ? `Background agent ${id} queued. It works in a thread of its own, and its report wakes you. Go on, or end your turn: there is nothing to wait for or to check.`
      : `Background agent ${id} queued. Its answer comes back to you as a message; wait gets it here instead.`,
  );
}

/** Starts the child this call owns and parks until it answers; the rerun that follows collects the answer. */
async function startWaiting(
  task: string,
  cast: Cast,
  ownerRequest: OwnerRequest | undefined,
  api: ToolExecutionApi,
  context: Context,
): Promise<AgentResult> {
  const checkout = await agentDefs.checkout(
    api.conversationId,
    String(api.taskId),
  );
  const child = await api.commit(async (tx) => {
    // The ownership index remembers the child, so a rerun reuses it.
    const existing = (
      await tx.scanConversations({ ownerTaskId: api.taskId }, 1)
    ).items[0];
    if (existing !== undefined) return existing.id;
    return createChild(
      tx,
      api.conversationId,
      api.taskId,
      childLacks.tools,
      cast,
      checkout,
    );
  }, context);
  await workers.register(api.conversationId, child, task, checkout, cast);
  await api.details({ conversationId: child }, context);
  const handle = await api.conversation(child, context);
  if (handle === undefined) {
    await workers.reported({
      key: `subagent:${api.taskId}`,
      parentId: api.conversationId,
      childId: child,
      text: "The subagent could not start.",
      outcome: "stopped",
      deliveredToWaiter: true,
    });
    return reply("The subagent could not start.", true);
  }
  await workers.turn(child, context.abortSignal);
  await handle.submit(
    {
      type: "input",
      ...agentInput(
        inItsPlace(withPreface(task), child),
        fromParent(api.conversationId),
        ownerRequest,
      ),
      requestId: `subagent:${api.taskId}`,
      notify: { taskId: api.taskId, key: "answered" },
    },
    context,
  );
  return {
    kind: "sleep",
    signals: [SubmissionSettled.key("answered")],
  };
}

/** What the child of a parked call answered, or undefined while it has not started. */
async function collectAnswer(
  api: ToolExecutionApi,
  context: Context,
): Promise<ToolExecutionResult | undefined> {
  const settled = await api.readSignal(SubmissionSettled, "answered", context);
  if (settled?.kind === "value") {
    endTurn(String(api.taskId));
    const record = settled.value;
    const entry =
      record.status === "done" && record.type === "input"
        ? await api.commit((tx) => tx.entry(record.answer), context)
        : undefined;
    const report = reportOf(
      record,
      entry?.model?.[0] as AnswerMessage | undefined,
      false,
      workers.limitOf(record.conversationId),
    );
    await workers.asking(record.conversationId, report.asks);
    await workers.reported({
      key: `subagent:${api.taskId}`,
      parentId: api.conversationId,
      childId: record.conversationId,
      text: report.text,
      outcome: report.failed
        ? "stopped"
        : report.asks
          ? "questions"
          : "answered",
      deliveredToWaiter: true,
    });
    const branch = `${await branchLine(record.conversationId, !report.failed && !report.asks)}${await workers.finished(Number(api.conversationId), report.text, report.failed)}`;
    if (report.failed)
      return reply(
        `The subagent did not finish. ${report.text}${branch}`,
        true,
      );
    return reply(
      report.asks
        ? `${report.text}${branch}\n\nThe subagent has ended with open questions: settle them (ask the owner with ask_human when the decision is theirs), then start a new one with the answers.`
        : `${report.text}${branch}`,
    );
  }
  return settled === undefined
    ? undefined
    : reply("The subagent never answered.", true);
}

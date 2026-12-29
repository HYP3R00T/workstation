// The owner's decisions for agents that wait on one: a coordinator's `ask_human` with `agent` links its question to that
// agent's wait (ask.ts), and the answer goes to the agent as a message.
import type { Context } from "../../../models/engine/chord-context.ts";
import type {
  TaskId,
  ToolExecutionApi,
} from "../../../models/engine/durable.ts";
import type { workerDecisions } from "../ask.ts";
import { hasOpenQuestions } from "./child.ts";
import {
  AgentMessage,
  ANCHOR_TASK,
  childOf,
  live,
  MESSAGE_TASK,
  type MessageInput,
} from "./tasks.ts";

/** The most recent finished report of a background agent, or undefined while none finished. */
async function lastReport(
  api: ToolExecutionApi,
  anchor: number,
  context: Context,
): Promise<{ text: string; live: boolean } | undefined> {
  return api.commit(async (tx) => {
    const reporters = await tx.scanTasks(
      {
        conversationId: api.conversationId,
        kind: MESSAGE_TASK,
        order: "descending",
      },
      200,
    );
    let pending = false;
    for (const reporter of reporters.items) {
      if ((reporter.input as MessageInput).anchor !== anchor) continue;
      if (live(reporter)) {
        pending = true;
        continue;
      }
      const outcome =
        reporter.state.status === "terminal"
          ? reporter.state.outcome
          : undefined;
      return outcome?.status === "completed" &&
        typeof outcome.result === "string"
        ? { text: outcome.result, live: pending }
        : { text: "", live: pending };
    }
    return undefined;
  }, context);
}

export const linkDecision: typeof workerDecisions.link = async (
  api,
  anchorId,
  context,
) => {
  const anchor = await api.getTask(anchorId as TaskId, context);
  const child =
    anchor?.kind === ANCHOR_TASK &&
    anchor.conversationId === api.conversationId &&
    live(anchor)
      ? childOf(anchor)
      : undefined;
  if (anchor === undefined || child === undefined)
    return `No running background agent ${anchorId} of yours to link this question to.`;
  const report = await lastReport(api, anchorId, context);
  if (report === undefined || report.live || !hasOpenQuestions(report.text))
    return `Background agent ${anchorId} is not waiting on a question: link a question only to an agent whose last report asks one.`;
  return { anchor: anchorId, child };
};

/**
 * The message that hands a worker the owner's decision on the question it reported, from the coordinator that asked
 * it. `key` names the question, so Core can tell whether the decision was already sent.
 */
export function decisionMessage(
  link: { anchor: number; child: number },
  decision: { conversationId: number; text: string },
  key?: string,
): MessageInput {
  return {
    anchor: link.anchor,
    child: link.child,
    text: `The owner answered the question you reported. ${decision.text}\nContinue from here within that decision.`,
    mode: "followUp",
    // Core's own record of the owner's answer, which only the owner can give: the worker may rely on it.
    ownerRequest: {
      conversationId: decision.conversationId,
      text: `The owner's answer on Workstation's question card. ${decision.text}`,
    },
    ...(key === undefined ? {} : { decision: key }),
  };
}

export const forwardDecision: typeof workerDecisions.forward = async (
  api,
  link,
  decision,
  context,
) => {
  await api.createTask(
    AgentMessage,
    decisionMessage(link, decision),
    {
      ownership: { kind: "task", taskId: link.anchor as TaskId },
      key: "decision",
    },
    context,
  );
};

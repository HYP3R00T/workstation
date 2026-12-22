// A worker in the foreground, one of the three ways the `agent` tool (agent.ts) runs a task: the agent hands a
// self-contained task to a child conversation and gets its answer back. The child is owned by the call, so Stop on the
// parent stops it too, and the call parks on Durable's `SubmissionSettled` signal while the child works, so it holds
// no process and survives a restart. Durable's README, "Abort and Subagents".

import {
  agentDefs,
  agentRole,
  branchLine,
  findAgent,
  workers,
} from "../agents/use.ts";
import { adminTools } from "../builtins/kernel.ts";
import { endTurn } from "../conversation/folder-lock.ts";
import {
  defineTool,
  SubmissionSettled,
  type ToolRegistration,
} from "../engine/durable.ts";
import { bool, obj, opt, str } from "../engine/schema.ts";
import { agentTool } from "./agent.ts";
import { askTool } from "./ask.ts";
import {
  type AnswerMessage,
  agentInput,
  createChild,
  fromParent,
  NO_OWNER_REQUEST,
  readOwnerRequest,
  reportOf,
  withPreface,
} from "./child-agent.ts";

export const SUBAGENT_TOOL = "subagent";

/** What the call shows while it runs, so a client can open the child. */
export type SubagentDetails = { conversationId: number };

/** The tools a child is left without: those that start more agents or ask the owner. */
export const withoutStarters = (): readonly ToolRegistration[] => [
  agentTool,
  askTool,
  ...adminTools,
];

/** Not offered to the model by this name: `agent` calls its `execute` with its own call. */
export const subagentTool = defineTool({
  name: SUBAGENT_TOOL,
  description:
    "Hand a self-contained task to a subagent, a fresh agent with your tools and none of this conversation, and get its final answer back. Describe the task completely: the subagent sees only what you write.",
  parameters: obj({
    task: str({ description: "The whole task, with everything needed." }),
    forwardOwnerRequest: opt(bool()),
    agent: opt(
      str({
        description:
          "The name of an agent from the agents list, to play its role on this task.",
      }),
    ),
  }),
  // A rerun after a crash finds the same child and the same submission.
  replay: "safe",
  async execute(args, api, context) {
    const task = args.task;
    let role: string | undefined;
    if (args.agent !== undefined) {
      const found = findAgent(
        await agentDefs.lookup(api.conversationId),
        args.agent,
      );
      if ("error" in found)
        return {
          output: [{ type: "text", text: found.error }],
          isError: true,
        };
      role = agentRole(found.agent);
    }
    const settled = await api.readSignal(
      SubmissionSettled,
      "answered",
      context,
    );
    if (settled?.kind === "value") {
      endTurn(String(api.taskId));
      const record = settled.value;
      const entry =
        record.status === "done" && record.type === "input"
          ? await api.commit((tx) => tx.entry(record.answer), context)
          : undefined;
      let report = reportOf(
        record,
        entry?.model?.[0] as AnswerMessage | undefined,
        false,
      );
      if (!report.failed && !report.asks) {
        const grade = await workers.grade(
          record.conversationId,
          report.text,
          true,
          {
            ...(record.type === "input" && record.status === "done"
              ? { range: { start: record.entry, end: record.answer } }
              : {}),
            settlementKey: `subagent:${api.taskId}`,
          },
        );
        if (grade?.note !== undefined)
          report = { ...report, text: `${report.text}\n\n${grade.note}` };
      }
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
      const branch = branchLine(record.conversationId);
      return {
        output: [
          {
            type: "text",
            text: report.failed
              ? `The subagent did not finish. ${report.text}${branch}`
              : report.asks
                ? `${report.text}${branch}\n\nThe subagent has ended with open questions: settle them (ask the owner with ask_human when the decision is theirs), then start a new one with the answers.`
                : `${report.text}${branch}`,
          },
        ],
        ...(report.failed ? { isError: true as const } : {}),
      };
    }
    if (settled !== undefined)
      return {
        output: [{ type: "text", text: "The subagent never answered." }],
        isError: true,
      };
    const ownerRequest = args.forwardOwnerRequest
      ? await readOwnerRequest(api, context)
      : undefined;
    if (args.forwardOwnerRequest && ownerRequest === undefined)
      return {
        output: [{ type: "text", text: NO_OWNER_REQUEST }],
        isError: true,
      };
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
        withoutStarters(),
        role,
        checkout,
      );
    }, context);
    await workers.register(api.conversationId, child, task, checkout);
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
      return {
        output: [{ type: "text", text: "The subagent could not start." }],
        isError: true,
      };
    }
    await handle.submit(
      {
        type: "input",
        ...agentInput(
          withPreface(task),
          fromParent(api.conversationId),
          ownerRequest,
        ),
        requestId: `subagent:${api.taskId}`,
        notify: { taskId: api.taskId, key: "answered" },
      },
      context,
    );
    return { kind: "sleep", signals: [SubmissionSettled.key("answered")] };
  },
});

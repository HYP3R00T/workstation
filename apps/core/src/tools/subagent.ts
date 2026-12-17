// `subagent`: the agent hands a self-contained task to a child conversation and gets its answer back. The child is
// owned by the call, so Stop on the parent stops it too, and the call parks on Durable's `SubmissionSettled` signal
// while the child works, so it holds no process and survives a restart. Durable's README, "Abort and Subagents".

import {
  agentDefs,
  agentRole,
  agentsList,
  branchLine,
  findAgent,
  workers,
} from "../agents/use.ts";
import { adminTools } from "../builtins/kernel.ts";
import { endTurn } from "../conversation/folder-lock.ts";
import {
  defineExtension,
  defineTool,
  SubmissionSettled,
  section,
  type ToolRegistration,
} from "../engine/durable.ts";
import { obj, opt, str } from "../engine/schema.ts";
import { askTool } from "./ask.ts";
import {
  AgentMessage,
  Anchor,
  BACKGROUND_TOOL,
  backgroundAgentTool,
} from "./background-agents.ts";
import type { ToolGroupEntry } from "./catalog.ts";
import {
  type AnswerMessage,
  agentInput,
  createChild,
  fromParent,
  reportOf,
  withPreface,
} from "./child-agent.ts";

export const SUBAGENT_TOOL = "subagent";

/** What the call shows while it runs, so a client can open the child. */
export type SubagentDetails = { conversationId: number };

/** The tools a child is left without: those that start more agents or ask the owner. */
export const withoutStarters = (): readonly ToolRegistration[] => [
  subagentTool,
  askTool,
  backgroundAgentTool,
  ...adminTools,
];

export const subagentTool = defineTool({
  name: SUBAGENT_TOOL,
  description:
    "Hand a self-contained task to a subagent, a fresh agent with your tools and none of this conversation, and get its final answer back. Describe the task completely: the subagent sees only what you write.",
  parameters: obj({
    task: str({ description: "The whole task, with everything needed." }),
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
      const report = reportOf(
        record,
        entry?.model?.[0] as AnswerMessage | undefined,
        false,
      );
      await workers.asking(record.conversationId, report.asks);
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
    if (handle === undefined)
      return {
        output: [{ type: "text", text: "The subagent could not start." }],
        isError: true,
      };
    await handle.submit(
      {
        type: "input",
        ...agentInput(withPreface(task), fromParent(api.conversationId)),
        requestId: `subagent:${api.taskId}`,
        notify: { taskId: api.taskId, key: "answered" },
      },
      context,
    );
    return { kind: "sleep", signals: [SubmissionSettled.key("answered")] };
  },
});

/** Subagents as a group. Off by default: each one is a whole answer from the model, paid for. */
export function subagentGroup(): ToolGroupEntry {
  return {
    id: "agents",
    name: "Subagents",
    description: "Hand a task to a fresh agent and use its answer.",
    kind: "builtin",
    needsFolder: false,
    tools: [
      {
        name: SUBAGENT_TOOL,
        label: "Subagent",
        description:
          "Run a task in a child conversation and return its answer.",
        enabledByDefault: false,
      },
      {
        name: BACKGROUND_TOOL,
        label: "Background agents",
        description:
          "Start agents that work while the conversation goes on; message, wait for or stop them.",
        enabledByDefault: false,
      },
    ],
    extension: defineExtension({
      name: "workstation-subagents",
      tools: [subagentTool, backgroundAgentTool],
      tasks: [Anchor, AgentMessage],
      sections: [
        section("agents", async (input) => {
          const canStart = input.agent.tools.some(
            (tool) =>
              tool.name === SUBAGENT_TOOL || tool.name === BACKGROUND_TOOL,
          );
          if (!canStart) return undefined;
          return agentsList(await agentDefs.lookup(input.conversationId));
        }),
      ],
    }),
    registrations: [subagentTool, backgroundAgentTool],
  };
}

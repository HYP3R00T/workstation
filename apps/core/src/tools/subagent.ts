// `subagent`: the agent hands a self-contained task to a child conversation and gets its answer back. The child is
// owned by the call, so Stop on the parent stops it too, and the call parks on Durable's `SubmissionSettled` signal
// while the child works, so it holds no process and survives a restart. Durable's README, "Abort and Subagents".

import {
  configure,
  defineExtension,
  defineTool,
  SubmissionSettled,
  section,
} from "@earendil-works/pi-durable";
import { obj, opt, str } from "@earendil-works/pi-schema";
import {
  agentDefs,
  agentsList,
  agentTask,
  childChange,
  findAgent,
  personaOf,
  workers,
} from "../agents/use.ts";
import { prompts } from "../prompts/registry.ts";
import { adminTools } from "./admin.ts";
import { askTool } from "./ask.ts";
import {
  AgentMessage,
  Anchor,
  BACKGROUND_TOOL,
  backgroundAgentTool,
} from "./background-agents.ts";
import type { ToolGroupEntry } from "./catalog.ts";

/** The task as the subagent gets it: after the owner's preface when they set one, or in its `{task}`. */
export function withPreface(task: string): string {
  const preface = prompts.text("subagent.preface", { task }).trim();
  if (preface === "") return task;
  return prompts.text("subagent.preface").includes("{task}")
    ? preface
    : `${preface}\n\n${task}`;
}

export const SUBAGENT_TOOL = "subagent";

/** What the call shows while it runs, so a client can open the child. */
export type SubagentDetails = { conversationId: number };

export const textOf = (content: unknown): string =>
  Array.isArray(content)
    ? content
        .map((block: { type?: string; text?: string }) =>
          block.type === "text" ? (block.text ?? "") : "",
        )
        .join("")
    : typeof content === "string"
      ? content
      : "";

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
    let task = args.task;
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
      task = agentTask(
        found.agent,
        args.task,
        personaOf(found.agent, await agentDefs.personas(api.conversationId)),
      );
    }
    const settled = await api.readSignal(
      SubmissionSettled,
      "answered",
      context,
    );
    if (settled?.kind === "value") {
      const record = settled.value;
      if (record.status !== "done" || record.type !== "input")
        return {
          output: [
            {
              type: "text",
              text: `The subagent ended without an answer (${record.reason ?? record.status}).`,
            },
          ],
          isError: true,
        };
      const entry = await api.commit((tx) => tx.entry(record.answer), context);
      const text = textOf(entry?.model?.[0]?.content).trim();
      return {
        output: [
          {
            type: "text",
            text: text === "" ? "(no text in its answer)" : text,
          },
        ],
      };
    }
    if (settled !== undefined)
      return {
        output: [{ type: "text", text: "The subagent never answered." }],
        isError: true,
      };
    const child = await api.commit(async (tx) => {
      // The ownership index remembers the child, so a rerun reuses it.
      const existing = (
        await tx.scanConversations({ ownerTaskId: api.taskId }, 1)
      ).items[0];
      if (existing !== undefined) return existing.id;
      // A copy of this conversation's agent, without subagents of its own or questions for the owner, which nobody
      // would see in the child.
      const created = await tx.createConversation({
        ownership: { kind: "task", taskId: api.taskId },
      });
      await configure(
        tx,
        created.id,
        childChange(api.conversationId, [
          subagentTool,
          askTool,
          backgroundAgentTool,
          ...adminTools,
        ]),
      );
      return created.id;
    }, context);
    await workers.register(api.conversationId, child, task);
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
        content: withPreface(task),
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

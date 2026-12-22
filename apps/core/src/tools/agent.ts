// `agent`: the one tool an agent hands work over with. It starts another agent on a self-contained task and gets its
// answer back, and tends the ones it left running. Who does the work is the `agent` argument: nobody named is a fresh
// copy of this agent (a worker), and a name from the agents folders plays that role.
//
// The two ways of running a child are still two modules, because they differ in who owns the child and how long the
// call waits, not in what the model asks for: subagent.ts (the call owns the child and parks until it answers) and
// background-agents.ts (an anchor task owns it, so the conversation goes on). This file only chooses between them. The
// design note is docs/discovery/primitives.md.

import { agentDefs, agentsList } from "../agents/use.ts";
import {
  defineExtension,
  defineTool,
  section,
  type ToolExecutionResult,
} from "../engine/durable.ts";
import { bool, num, obj, oneOf, opt, str } from "../engine/schema.ts";
import {
  AgentJoin,
  AgentMessage,
  Anchor,
  backgroundAgentTool,
} from "./background-agents.ts";
import type { ToolGroupEntry } from "./catalog.ts";
import { subagentTool } from "./subagent.ts";

export const AGENT_TOOL = "agent";

const refuse = (text: string): ToolExecutionResult => ({
  output: [{ type: "text", text }],
  isError: true,
});

const DESCRIPTION = [
  "Hand a self-contained task to another agent and get its final answer back. It sees none of this conversation: describe the task completely.",
  "action start (the default): with no `agent`, a fresh agent with your tools does the task. Give `agent` a name from the agents folders (the agents list, or a name a skill gives) to have it play that role. Set `background` to go on while it works: its answer then comes back to you as a message.",
  "action message: queue a background agent's next message (`steer` changes what it is doing now). A successful start or send acknowledges a request, not its execution. Prefer the worker report for the next dependent step. wait: wait for pending answers and get them here. stop: end one. list: this conversation's background agents.",
  "Set forwardOwnerRequest if the owner's request explicitly authorizes the delegated action: their current message, or Athena's handoff that carries Core's quote of it. Core attaches a reference to the exact earlier owner input as a system notice. The delegated message comes from you.",
].join("\n");

export const agentTool = defineTool({
  name: AGENT_TOOL,
  description: DESCRIPTION,
  parameters: obj({
    action: opt(oneOf(["start", "message", "wait", "stop", "list"])),
    task: opt(
      str({ description: "start: the whole task, with everything needed." }),
    ),
    agent: opt(
      str({
        description:
          "start: who does it, by an agent's name to play its role. Leave out for a fresh worker.",
      }),
    ),
    model: opt(
      str({
        description:
          "start: the model it runs on, by a name list_models (chat) gives, such as a cheaper one for routine work. Leave out for its role's own, else yours.",
      }),
    ),
    background: opt(
      bool({
        description:
          "start: go on while it works; its answer comes back as a message.",
      }),
    ),
    id: opt(
      num({ description: "message, wait, stop: the background agent's ID." }),
    ),
    text: opt(str({ description: "message: what to send." })),
    steer: opt(bool({ description: "message: change what it is doing now." })),
    forwardOwnerRequest: opt(
      bool({
        description:
          "start or message: include the current direct owner request when it authorizes this agent's task.",
      }),
    ),
  }),
  // A rerun after a crash finds the same child and the same submission.
  replay: "safe",
  outputLimits: { retain: "tail" },
  async execute(args, api, context) {
    const action = args.action ?? "start";
    if (action !== "start")
      return backgroundAgentTool.execute(
        {
          action,
          ...(args.id === undefined ? {} : { id: args.id }),
          ...(args.text === undefined ? {} : { text: args.text }),
          ...(args.steer === undefined ? {} : { steer: args.steer }),
          ...(args.forwardOwnerRequest !== true
            ? {}
            : { forwardOwnerRequest: true }),
        },
        api as never,
        context,
      );
    const task = args.task;
    if (task === undefined || task.trim() === "")
      return refuse("Give the task.");
    if (args.background === true)
      return backgroundAgentTool.execute(
        {
          action: "spawn",
          task,
          ...(args.agent === undefined ? {} : { agent: args.agent }),
          ...(args.model === undefined ? {} : { model: args.model }),
          ...(args.forwardOwnerRequest !== true
            ? {}
            : { forwardOwnerRequest: true }),
        },
        api as never,
        context,
      );
    return subagentTool.execute(
      {
        task,
        ...(args.agent === undefined ? {} : { agent: args.agent }),
        ...(args.model === undefined ? {} : { model: args.model }),
        ...(args.forwardOwnerRequest !== true
          ? {}
          : { forwardOwnerRequest: true }),
      },
      api as never,
      context,
    );
  },
});

/** Handing work over, as a group. Off by default: each agent started is a whole answer from a model, paid for. */
export function agentsGroup(): ToolGroupEntry {
  return {
    id: "agents",
    name: "Agents",
    description:
      "Hand a task to another agent and use its answer: a fresh worker or a named agent. The agents are in Preferences, Agents.",
    kind: "builtin",
    needsFolder: false,
    tools: [
      {
        name: AGENT_TOOL,
        label: "Agent",
        description:
          "Start an agent on a task, in the foreground or the background; message, wait for or stop the ones running.",
        enabledByDefault: false,
      },
    ],
    extension: defineExtension({
      name: "workstation-subagents",
      tools: [agentTool],
      tasks: [Anchor, AgentMessage, AgentJoin],
      sections: [
        // Only a profile that asks for it gets the list (a coordinator, whose whole job is choosing who does the
        // work). Anyone else starts an agent by a name the owner or a skill gave, which Core resolves.
        section("agents", async (input) => {
          const canStart = input.agent.tools.some(
            (tool) => tool.name === AGENT_TOOL,
          );
          if (!canStart) return undefined;
          const listed = agentDefs.listed(Number(input.conversationId));
          if (listed === "none") return undefined;
          const defs = await agentDefs.lookup(Number(input.conversationId));
          return agentsList(
            listed === "all"
              ? defs
              : defs.filter((def) => listed.includes(def.name)),
          );
        }),
      ],
    }),
    registrations: [agentTool],
  };
}

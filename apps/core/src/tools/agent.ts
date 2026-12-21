// `agent`: the one tool an agent hands work over with. It starts another agent on a self-contained task and gets its
// answer back, and tends the ones it left running. Who does the work is the `agent` argument: nobody named is a fresh
// copy of this agent (a worker), a name from the agents folders plays that role, and a coding agent installed on the
// machine (Claude Code, Codex, Antigravity, or "auto" for the owner's order) runs the task with its own tools.
//
// The three ways of running a child are still three modules, because they differ in who owns the child and how long
// the call waits, not in what the model asks for: subagent.ts (the call owns the child and parks until it answers),
// background-agents.ts (an anchor task owns it, so the conversation goes on) and builtins/delegate (an outside
// program's process). This file only chooses between them. The design note is docs/discovery/primitives.md.

import type { AgentDef, DelegateAgentId } from "@workstation/protocol";
import { agentDefs, agentRole, agentsList, findAgent } from "../agents/use.ts";
import {
  ADAPTER_IDS,
  AUTO,
  delegateTool,
  installedAgents,
  vendorOrder,
} from "../builtins/kernel.ts";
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

/** The names the three earlier tools had, for switches and transcripts stored before they became one. */
export const EARLIER_AGENT_TOOLS = [
  "subagent",
  "background_agent",
  "delegate",
] as const;

/** Whether `name` is a coding agent installed as a program, or "auto" for the owner's order of them. */
export const isOutside = (name: string | undefined): boolean =>
  name !== undefined && (name === AUTO || ADAPTER_IDS.includes(name));

const refuse = (text: string): ToolExecutionResult => ({
  output: [{ type: "text", text }],
  isError: true,
});

function describe(): string {
  const on = new Set(vendorOrder());
  const programs = installedAgents()
    .filter((item) => on.has(item.id as DelegateAgentId))
    .map(
      (item) =>
        `${item.id} (${item.label}${item.installed ? "" : ", not installed here"})`,
    );
  return [
    "Hand a self-contained task to another agent and get its final answer back. It sees none of this conversation: describe the task completely.",
    "action start (the default): with no `agent`, a fresh agent with your tools does the task. Give `agent` a name from the agents folders (the agents list, or a name a skill gives) to have it play that role. Set `background` to go on while it works: its answer then comes back to you as a message.",
    // Coding agents the owner switched off in the delegation order are not offered at all.
    ...(programs.length === 0
      ? []
      : [
          `A coding agent installed on this machine takes the task when \`agent\` is one of: ${programs.join(", ")}, or "auto" for the owner's order of them. It runs in this conversation's folder with its own tools and permissions and cannot ask questions; its own permission checks can refuse commands, so an answer that says commands were refused, or no answer, means the task is not done. Use one only when the person asks for it, a skill is written for it, or the task is big enough (a multi-file change, a long investigation) to repay its start-up; say which in \`why\`. \`mode\` "read-only" (default) lets it read and answer, "edit" lets it change files. Its result ends with a shell command that opens its session in a terminal, and \`session\` continues an earlier one.`,
        ]),
    "action message: queue a background agent's next message (`steer` changes what it is doing now). A successful start or send acknowledges a request, not its execution. Prefer the worker report for the next dependent step. wait: wait for pending answers and get them here. stop: end one. list: this conversation's background agents.",
    "Set forwardOwnerRequest for a built-in worker if the owner's request explicitly authorizes the delegated action: their current message, or Athena's handoff that carries Core's quote of it. Core attaches a reference to the exact earlier owner input as a system notice. The delegated message comes from you.",
  ].join("\n");
}

export const agentTool = defineTool({
  name: AGENT_TOOL,
  get description() {
    return describe();
  },
  parameters: obj({
    action: opt(oneOf(["start", "message", "wait", "stop", "list"])),
    task: opt(
      str({ description: "start: the whole task, with everything needed." }),
    ),
    agent: opt(
      str({
        description:
          "start: who does it. An agent's name to play its role, or a coding agent installed here.",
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
          "start or message: include the current direct owner request when it authorizes this built-in worker's task.",
      }),
    ),
    mode: opt(oneOf(["read-only", "edit"])),
    session: opt(
      str({
        description: "A coding agent's earlier session ID, to continue it.",
      }),
    ),
    why: opt(
      oneOf(["named-by-owner", "large-task"], {
        description:
          "Why a coding agent and not the built-in worker: the owner named it, or the task is large. Required for a short task.",
      }),
    ),
  }),
  // A rerun after a crash finds the same child and the same submission; a coding agent is never started twice (below).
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
    // A persona whose file says `runs_on` hands its task to that program, with its instructions before the task.
    let outside = isOutside(args.agent) ? args.agent : undefined;
    let role: string | undefined;
    if (outside === undefined && args.agent !== undefined) {
      const found = findAgent(
        await agentDefs.lookup(api.conversationId),
        args.agent,
      );
      if ("error" in found) return refuse(found.error);
      const runsOn = (found.agent as AgentDef).runsOn;
      if (runsOn !== undefined) {
        if (!isOutside(runsOn))
          return refuse(
            `The agent "${args.agent}" runs on "${runsOn}", which is not a coding agent Workstation knows.`,
          );
        outside = runsOn;
        role = agentRole(found.agent);
      }
    }
    if (outside !== undefined) {
      if (args.forwardOwnerRequest === true)
        return refuse(
          "Use a built-in worker to forward authenticated owner text.",
        );
      // A coding agent may already have changed files: after a crash it is not started again.
      if ((await api.memo<boolean>("outside-started", context)) === true)
        return refuse(
          "Workstation restarted while the coding agent was running, so its run was cut off. Check what it changed before you start it again.",
        );
      await api.memo("outside-started", true, context);
      return delegateTool.execute(
        {
          agent: outside as never,
          task: role === undefined ? task : `${role}\n\n${task}`,
          ...(args.mode === undefined ? {} : { mode: args.mode }),
          ...(args.session === undefined ? {} : { session: args.session }),
          ...(args.why === undefined ? {} : { why: args.why }),
        },
        api as never,
        context,
      );
    }
    if (args.background === true)
      return backgroundAgentTool.execute(
        {
          action: "spawn",
          task,
          ...(args.agent === undefined ? {} : { agent: args.agent }),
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
      "Hand a task to another agent and use its answer: a fresh worker, a named agent, or a coding agent installed on this machine. The agents, and the order the coding agents are tried in, are in Preferences, Agents.",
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

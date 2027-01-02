// `agent`: the one tool an agent hands work over with. It starts another agent on a self-contained task and gets its
// answer back (start.ts), and tends the ones it left running (tend.ts). Who does the work is the `agent` argument: nobody
// named is a fresh copy of this agent (a worker), and a name from the agents folders plays that role. The design note is
// docs/develop/agents.md.
import type { AbilityCard } from "@workstation/protocol";
import {
  defineExtension,
  defineTool,
  section,
} from "../../../models/engine/durable.ts";
import type { ToolGroupEntry } from "../../../models/engine/tool-group.ts";
import { agentDefs, agentsList } from "../../agents/use.ts";
import { adminTools } from "../../builtins/kernel.ts";
import { askTool, workerDecisions } from "../ask.ts";
import { withCard } from "../card.ts";
import { AGENT_PARAMETERS } from "./args.ts";
import { childLacks } from "./child.ts";
import { forwardDecision, linkDecision } from "./decisions.ts";
import { messageWorkerTool } from "./peers.ts";
import { startAgent } from "./start.ts";
import { AgentJoin, AgentMessage, Anchor } from "./tasks.ts";
import { listAgents, messageAgent, stopAgent, waitForAgent } from "./tend.ts";

export const AGENT_TOOL = "agent";

const CARD: AbilityCard = {
  use: "Work that stands on its own and would fill this conversation with what you do not need later: research, a search through many files, a review with fresh eyes, or parts that can be done at the same time.",
  avoid:
    "A few quick steps, or work that needs all that was said here: do them yourself, unless your instructions have you hand work on.",
  with: ["list_models", "trace"],
};

const DESCRIPTION = [
  "Hand a self-contained task to another agent and get its final answer back. It sees none of this conversation: describe the task completely.",
  'Say what you want to know or have, where to look, what to leave alone and what to report, such as: "Find every place under src/orders that rounds a price. Change nothing. Report each with its file, its line and how it rounds." It cannot ask the person. Its answer is a report: check what you rely on. Start several that do not need each other in one step: they work at the same time.',
  "action start (the default): with no `agent`, a fresh agent with your tools does the task. Give `agent` a name from the agents folders (the agents list, or a name a skill gives) to have it play that role. Set `background` to go on while it works: its answer then comes back to you as a message.",
  "action message: queue a background agent's next message (`steer` changes what it is doing now). A successful start or send acknowledges a request, not its execution. Prefer the worker report for the next dependent step. wait: wait for pending answers and get them here. stop: end one. list: this conversation's background agents.",
  "Set forwardOwnerRequest if the owner's request explicitly authorizes the delegated action: their current message, or Athena's handoff that carries Core's quote of it. Core attaches a reference to the exact earlier owner input as a system notice. The delegated message comes from you.",
].join("\n");

const agentTool = defineTool({
  name: AGENT_TOOL,
  description: withCard(DESCRIPTION, CARD),
  parameters: AGENT_PARAMETERS,
  // A rerun after a crash finds the same child and the same submission.
  replay: "safe",
  outputLimits: { retain: "tail" },
  async execute(args, api, context) {
    switch (args.action ?? "start") {
      case "start":
        return startAgent(args, api, context);
      case "message":
        return messageAgent(args, api, context);
      case "wait":
        return waitForAgent(args, api, context);
      case "stop":
        return stopAgent(args, api, context);
      case "list":
        return listAgents(api, context);
    }
  },
});

// A child starts no agents, asks the owner nothing and changes nothing in Workstation: nobody would see it do so.
childLacks.tools = [agentTool, askTool, ...adminTools];
workerDecisions.link = linkDecision;
workerDecisions.forward = forwardDecision;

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
        enabledByDefault: true,
        card: CARD,
      },
      {
        name: messageWorkerTool.name,
        label: "Message workers",
        description:
          "Workers of one agent tell each other what they need to know. Only workers have it.",
        enabledByDefault: true,
        workersOnly: true,
        card: {
          use: "Work that touches another worker's: a shared file, a decision both need.",
          avoid: "Reporting: your final answer does that.",
        },
      },
    ],
    extension: defineExtension({
      name: "workstation-subagents",
      tools: [agentTool, messageWorkerTool],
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
    registrations: [agentTool, messageWorkerTool],
  };
}

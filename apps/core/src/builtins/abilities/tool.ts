// The `abilities` tool: an agent looks up which tool, skill or studio fits a job, by what their cards say. The prompt
// holds one line about each at most; when to use one, when not to and what it goes well with is read here.
import type { AbilityCard } from "@workstation/protocol";
import { searchCatalog } from "../../engine/codemode-discovery.ts";
import {
  defineExtension,
  defineTool,
  type ToolExecutionResult,
} from "../../engine/durable.ts";
import { obj, str } from "../../engine/schema.ts";
import type { ToolGroupEntry } from "../../tools/catalog.ts";
import { type AdminOps, admin } from "../admin/ops.ts";
import { studioTools } from "../studios/tool.ts";
import { SECRET_TOOL, secretTool } from "./secret.ts";
import { SWITCH_TOOL, switchTool } from "./switch.ts";

type Ability = {
  kind: "tool" | "skill" | "agent profile" | "studio";
  name: string;
  /** "on", "off", or why it cannot be used here. */
  state: string;
  description: string;
  card?: AbilityCard | undefined;
};

/** What there is for a conversation, on or off. */
async function abilities(ops: AdminOps, id: number): Promise<Ability[]> {
  const { host } = ops;
  const stored = host.store.find(id);
  if (stored === undefined) return [];
  const tools = host.tools
    .toolGroups(host.store.state, stored)
    // A coordinator's tools are nothing to anyone else.
    .filter(
      (group) =>
        group.scope === undefined || group.tools.some((tool) => tool.enabled),
    )
    .flatMap((group) => group.tools)
    .map((tool) => ({
      kind: "tool" as const,
      name: tool.name,
      state: tool.unavailable ?? (tool.enabled ? "on" : "off"),
      description: tool.description,
      card: tool.card,
    }));
  const skills = ((await host.skills.conversationSkills(id))?.skills ?? [])
    .filter((skill) => skill.status === "ok")
    .map((skill) => ({
      kind: "skill" as const,
      name: skill.name,
      state: skill.enabled ? `on, read ${skill.path}` : "off",
      description: skill.description,
      card: skill.card,
    }));
  const studios = (studioTools.host?.list().studios ?? []).map((studio) => ({
    kind: "studio" as const,
    name: studio.id,
    state: studio.enabled ? "on" : "off",
    description: `${studio.name}: ${studio.description}`,
    card: studio.card,
  }));
  const agents = (await host.agents.agentCatalog(undefined, id)).agents.map(
    (agent) => ({
      kind: "agent profile" as const,
      name: agent.name,
      state: agent.enabled ? "on" : "off",
      description: agent.description,
    }),
  );
  return [...tools, ...skills, ...agents, ...studios];
}

const show = ({ kind, name, state, description, card }: Ability): string =>
  [
    `${kind} ${name} (${state}): ${description}`,
    ...(card?.use === undefined ? [] : [`  Use it for: ${card.use}`]),
    ...(card?.avoid === undefined ? [] : [`  Not for: ${card.avoid}`]),
    ...(card?.with === undefined
      ? []
      : [`  Goes well with: ${card.with.join(", ")}`]),
  ].join("\n");

const text = (value: string): ToolExecutionResult<never> => ({
  output: [{ type: "text" as const, text: value }],
});

const abilitiesTool = defineTool({
  name: "abilities",
  description:
    "Find which tool, skill, agent profile or studio fits a job, on or off: when to use each, when not to, and what it goes well with. switch_ability asks the person to switch one on.",
  parameters: obj({
    query: str({ description: "The job, in a few words.", maxLength: 300 }),
  }),
  outputLimits: { retain: "head" },
  replay: "safe",
  execute: async ({ query }, api) => {
    const { ops } = admin;
    if (ops === undefined)
      return { ...text("Workstation is not ready."), isError: true as const };
    const all = await abilities(ops, Number(api.conversationId));
    const found = searchCatalog(
      {
        namespaces: [],
        tools: all.map((item, index) => ({
          name: `${index}_${item.name}`,
          description: `${item.description} ${item.card?.use ?? ""}`,
          inputSchema: {},
        })),
      },
      query,
      6,
    ).flatMap((match) => all[Number.parseInt(match.name, 10)] ?? []);
    return text(
      found.map(show).join("\n") ||
        `Nothing here is made for that. There are: ${all.map((item) => item.name).join(", ")}.`,
    );
  },
});

export function abilitiesGroup(): ToolGroupEntry {
  const registrations = [abilitiesTool, switchTool, secretTool];
  return {
    id: "abilities",
    name: "Abilities",
    description: "Find which tool, skill or studio fits a job.",
    kind: "builtin",
    needsFolder: false,
    tools: [
      {
        name: abilitiesTool.name,
        label: "Find an ability",
        description:
          "Look up when to use a tool, skill or studio, and when not to.",
        enabledByDefault: true,
        card: {
          use: "Not knowing which of several tools, skills or studios fits.",
          avoid: "A job one of your tools plainly does.",
          with: ["tool_search", SWITCH_TOOL],
        },
      },
      {
        name: SWITCH_TOOL,
        label: "Switch an ability",
        description: "Switch something on or off, after asking you.",
        enabledByDefault: true,
        card: {
          use: "The job needs a tool, skill, agent profile, hook or studio that is off.",
          avoid: "Something that is on, or that another tool does as well.",
          with: [abilitiesTool.name],
        },
      },
      {
        name: SECRET_TOOL,
        label: "Ask for a secret",
        description: "Ask you for a password or key without seeing it.",
        enabledByDefault: true,
        card: {
          use: "A service needs a key or password that is not saved yet.",
          avoid: "Any other question.",
        },
      },
    ],
    extension: defineExtension({
      name: "workstation-abilities",
      tools: registrations,
    }),
    registrations,
  };
}

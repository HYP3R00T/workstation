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

type Ability = {
  kind: "tool" | "skill" | "studio";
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
  return [...tools, ...skills, ...studios];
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
    "Find which tool, skill or studio fits a job, on or off: when to use each, when not to, and what it goes well with.",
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
          with: ["tool_search"],
        },
      },
    ],
    extension: defineExtension({
      name: "workstation-abilities",
      tools: [abilitiesTool],
    }),
    registrations: [abilitiesTool],
  };
}

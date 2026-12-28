// The `abilities` tool: the one search over everything there is, by what it is for and what its card says. The prompt
// holds only short lists, however much there is; a tool that is only named there is loaded when it is found here.
import {
  ABILITIES_TOOL,
  type AbilityCard,
  SWITCH_TOOL,
} from "@workstation/protocol";
import { fewNames } from "../../../base/shared/short-list.ts";
import { searchCatalog } from "../../../models/engine/codemode-discovery.ts";
import {
  defineExtension,
  defineTool,
  type ToolExecutionResult,
  type ToolRegistration,
} from "../../../models/engine/durable.ts";
import { obj, str } from "../../../models/engine/schema.ts";
import type { ToolGroupEntry } from "../../tools/catalog.ts";
import { type AdminOps, admin } from "../admin/ops.ts";
import { studioTools } from "../studios/tool.ts";
import { widgetTools } from "../widgets/tool.ts";
import { SECRET_TOOL, secretTool } from "./secret.ts";
import { switchTool } from "./switch.ts";

type Ability = {
  kind: "tool" | "skill" | "agent profile" | "widget" | "studio";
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
  const widgets = (widgetTools.host?.all() ?? []).map((widget) => ({
    kind: "widget" as const,
    name: widget.id,
    state: "for Home and a project's page",
    description: `${widget.title}${widget.studio === undefined ? "" : `, of the studio ${widget.studio}`}`,
  }));
  return [...tools, ...skills, ...agents, ...widgets, ...studios];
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

const MOST = 8;

type Kept = ReadonlyMap<
  string,
  Pick<ToolRegistration, "description" | "parameters">
>;

/** What fits the words best; `kept` has the tools the model was not sent, whose own words say more. */
function search(all: readonly Ability[], kept: Kept, query: string): Ability[] {
  // An exact name is no question.
  const named = all.filter(({ name }) => name === query.trim());
  if (named.length > 0) return named;
  return searchCatalog(
    {
      namespaces: [],
      tools: all.map((item, index) => {
        const tool = item.kind === "tool" ? kept.get(item.name) : undefined;
        return {
          name: `${index}_${item.name}`,
          description: `${tool?.description ?? item.description} ${item.card?.use ?? ""}`,
          inputSchema: (tool?.parameters ?? {}) as never,
        };
      }),
    },
    query,
    MOST,
  ).flatMap((match) => all[Number.parseInt(match.name, 10)] ?? []);
}

/** The same search, for the test that every tool can be found. */
export const findAbilities = async (
  ops: AdminOps,
  id: number,
  kept: Kept,
  queries: readonly string[],
) => {
  const all = await abilities(ops, id);
  return queries.map((query) =>
    search(all, kept, query).map(({ name }) => name),
  );
};

const abilitiesTool = defineTool({
  name: ABILITIES_TOOL,
  description:
    "Find what there is for a job, on or off: tools, MCP servers' tools, skills, agent profiles, widgets and studios, with when to use each and when not. A tool you have but were not sent, which the instructions only name, is loaded with it and is yours from your next step. switch_ability asks the person to switch on what is off.",
  parameters: obj({
    query: str({
      description: "The job in a few words, or a name.",
      maxLength: 300,
    }),
  }),
  // It changes what the model is offered; scripts have a search of their own.
  callers: ["model"],
  outputLimits: { retain: "head" },
  replay: "safe",
  execute: async ({ query }, api, context) => {
    const { ops } = admin;
    if (ops === undefined)
      return { ...text("Workstation is not ready."), isError: true as const };
    const kept = new Map(
      (await api.agent(context)).deferred.map((tool) => [tool.name, tool]),
    );
    const all = await abilities(ops, Number(api.conversationId));
    const matches = search(all, kept, query);
    const loaded = matches.flatMap((item) =>
      item.kind === "tool" && item.state === "on" && kept.has(item.name)
        ? [item.name]
        : [],
    );
    return {
      ...text(
        matches
          .map((item) =>
            show(
              loaded.includes(item.name) && item.kind === "tool"
                ? { ...item, state: "loaded, use it from your next step" }
                : item,
            ),
          )
          .join("\n") ||
          `Nothing here is made for that. There are: ${fewNames(all.map((item) => item.name)).named}.`,
      ),
      ...(loaded.length === 0 ? {} : { control: { addTools: loaded } }),
    };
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
          "Search tools, skills, agents, widgets and studios. Off, every tool is sent in full.",
        enabledByDefault: true,
        card: {
          use: "Not knowing which of several tools, skills or studios fits.",
          avoid: "A job one of your tools plainly does.",
          with: [SWITCH_TOOL],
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

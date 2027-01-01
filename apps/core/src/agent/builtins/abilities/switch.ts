// The `switch_ability` tool: an agent asks the person to switch a tool, skill, agent profile, hook or studio on or off,
// for this conversation, its project, or everywhere. The switches are the ones in Preferences and the conversation's
// menu; the card names the one thing and where it applies.

import { SWITCH_TOOL } from "@workstation/protocol";
import type { Context } from "../../../models/engine/chord-context.ts";
import {
  defineTool,
  type ToolExecutionApi,
  type ToolExecutionResult,
} from "../../../models/engine/durable.ts";
import { bool, obj, oneOf, opt, str } from "../../../models/engine/schema.ts";
import type { AdminOps } from "../admin/ops.ts";
import { askPerson, programHere, projectHere, WAITING } from "../agree.ts";
import { switchHook } from "../hooks/hooks.ts";
import { admin } from "../lent.ts";
import { switchStudio } from "../studios/asking.ts";

const text = (value: string): ToolExecutionResult<never> => ({
  output: [{ type: "text" as const, text: value }],
});
const refusal = (value: string): ToolExecutionResult<never> => ({
  ...text(value),
  isError: true as const,
});

type Kind = "tool" | "skill" | "agent";
type Where = "conversation" | "project" | "everywhere";

/** The thing as this conversation has it now. */
type Found = {
  enabled: boolean;
  about: string;
  path?: string | undefined;
  /** Why no switch makes it work here. */
  unavailable?: string | undefined;
};

const KINDS = { tool: "tool", skill: "skill", agent: "agent profile" };

async function find(
  { host }: AdminOps,
  id: number,
  kind: Kind,
  name: string,
): Promise<Found | undefined> {
  const { state } = host.store;
  const stored = host.store.stored(state, id);
  if (kind === "tool") {
    const tool = host.tools
      .toolGroups(state, stored)
      .flatMap((group) => group.tools)
      .find((item) => item.name === name);
    return tool && { ...tool, about: tool.description };
  }
  if (kind === "skill") {
    const skill = (await host.skills.conversationSkills(id))?.skills.find(
      (item) => item.name === name,
    );
    return skill && { ...skill, about: skill.description };
  }
  const { agents } = await host.agents.agentCatalog(undefined, id);
  const agent = agents.find((item) => item.name === name);
  return agent && { ...agent, about: agent.description };
}

/** Where a switch is kept, by the word the agent uses for it. */
const LEVELS = { tool: "tools", skill: "skills", agent: "agents" } as const;

async function flip(
  { host }: AdminOps,
  id: number,
  projectId: string | undefined,
  kind: Kind,
  where: Where,
  change: Record<string, boolean>,
): Promise<void> {
  const level = LEVELS[kind];
  if (where === "conversation")
    await host.switches.setConversationSwitches(id, level, change);
  else if (where === "project" && projectId !== undefined)
    await host.switches.setProjectSwitches(projectId, level, change);
  // A studio's tool switched off everywhere stays on in its own project.
  else if (kind === "tool") await host.tools.setDefaultTools({ tools: change });
  else await host.switches.setDefaultSwitches(level, change);
}

/** What the agent can do with it now, once it is on. */
const next = (
  { host }: AdminOps,
  id: number,
  kind: Kind,
  path: string | undefined,
): string =>
  kind === "skill"
    ? `Read ${path} and follow it.`
    : kind === "tool"
      ? `Load it with ${programHere(host, id).finder}, by its name, unless you see it already.`
      : "Name it when you start a helper.";

export const switchTool = defineTool({
  name: SWITCH_TOOL,
  deferred: true,
  description:
    "Switch a tool, skill, agent profile, hook or studio on or off, for this conversation, its project or everywhere. The person is asked first, on a card that names it. Use it when `abilities` shows that what the job needs is off. Choose the narrowest place that does.",
  parameters: obj({
    kind: oneOf(["tool", "skill", "agent", "hook", "studio"]),
    name: str({
      description: "Its name; a hook's key or a studio's id.",
      maxLength: 200,
    }),
    on: bool(),
    where: opt(
      oneOf(["conversation", "project", "everywhere"], {
        description:
          "Where it applies; this conversation without it. A studio is on or off as a whole.",
      }),
    ),
    why: opt(
      str({ description: "Why, for the card, in a sentence.", maxLength: 300 }),
    ),
  }),
  replay: "unsafe",
  execute: async (
    { kind, name, on, where = "conversation", why },
    api: ToolExecutionApi,
    context: Context,
  ) => {
    const { ops } = admin;
    if (ops === undefined) return refusal("Workstation is not ready.");
    const id = Number(api.conversationId);
    try {
      if (kind === "hook")
        return await switchHook(name, on, where, api, context);
      if (kind === "studio") return await switchStudio(name, on, api, context);
      const { host } = ops;
      const found = await find(ops, id, kind, name);
      const what = `${KINDS[kind]} ${name}`;
      if (found === undefined)
        return refusal(
          `There is no ${what} here.${programHere(host, id).finds ? "" : " abilities finds what there is."}`,
        );
      if (found.unavailable !== undefined)
        return refusal(
          `The ${what} cannot be used here: ${found.unavailable}.`,
        );
      const project = projectHere(id);
      if (where === "project" && project === undefined)
        return refusal("This conversation is in no project.");
      if (where === "conversation" && found.enabled === on)
        return text(
          `The ${what} is ${on ? "on" : "off"} already. ${on ? next(ops, id, kind, found.path) : ""}`.trim(),
        );
      const place = {
        conversation: "in this conversation",
        project: `in the project ${project?.name}`,
        everywhere: "everywhere",
      }[where];
      const said = await askPerson(
        {
          title: `Switch ${on ? "on" : "off"} the ${what} ${place}?`,
          message: [why, `What it does: ${found.about}`]
            .filter((line) => line !== undefined && line !== "")
            .join("\n\n"),
          kind: "confirm",
          ...(found.path === undefined ? {} : { link: { path: found.path } }),
        },
        "Preferences",
        api,
        context,
      );
      if (said.kind === "wait") return WAITING;
      if (said.kind === "no") return refusal(said.why);
      await flip(ops, id, project?.id, kind, where, { [name]: on });
      const now = await find(ops, id, kind, name);
      if (now?.enabled !== on)
        return text(
          `Switched ${on ? "on" : "off"} ${place}, but a nearer switch keeps it ${on ? "off" : "on"} in this conversation.`,
        );
      // From the next step on, not only from the person's next message.
      if (kind === "tool") {
        const channel = await host.channels.channel(id);
        await host.config.prepare(channel.conversation);
      }
      return text(
        `The ${what} is ${on ? "on" : "off"} ${place}. ${on ? next(ops, id, kind, found.path) : ""}`.trim(),
      );
    } catch (error) {
      return refusal(error instanceof Error ? error.message : String(error));
    }
  },
});

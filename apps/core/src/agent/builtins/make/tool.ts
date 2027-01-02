// The `make` tool: an agent writes, changes, tries, moves and deletes the skills, agents, tools and hooks that are files. A
// skill or agent is words, so it counts at once. A tool runs a script or a workflow and a server is a program or an address of others,
// so they wait for the person's yes to the file.
import type { Context } from "../../../models/engine/chord-context.ts";
import {
  defineExtension,
  defineTool,
  type ToolExecutionApi,
  type ToolExecutionResult,
} from "../../../models/engine/durable.ts";
import { obj, oneOf, opt, str } from "../../../models/engine/schema.ts";
import type { ToolGroupEntry } from "../../../models/engine/tool-group.ts";
import type { AdminOps } from "../admin/ops.ts";
import { askPerson, programHere, projectHere, WAITING } from "../agree.ts";
import { makeHook } from "../hooks/hooks.ts";
import { admin } from "../lent.ts";
import { findServers } from "./find-servers.ts";

const NAME = "make";

type Host = AdminOps["host"];
type Made = Awaited<ReturnType<Host["making"]["find"]>>;

const text = (value: string): ToolExecutionResult<never> => ({
  output: [{ type: "text" as const, text: value }],
});
const refusal = (value: string): ToolExecutionResult<never> => ({
  ...text(value),
  isError: true as const,
});

const ALLOWED = {
  on: "allowed",
  off: "waits for the person's yes",
  changed: "changed since the person's yes",
};

const show = (made: Made): string =>
  [
    [
      `${made.kind} ${made.name}`,
      made.level,
      ...(made.tool === undefined ? [] : [ALLOWED[made.tool.state]]),
      ...(made.replaced === true ? ["a nearer one is used here"] : []),
      made.path,
    ].join("  "),
    ...(made.problem === undefined ? [] : [`  Problem: ${made.problem}`]),
  ].join("\n");

const ABOUT = {
  maker: "Made by",
  cost: "Cost",
  reach: "Reaches",
  upkeep: "Upkeep",
} as const;

type About = Record<keyof typeof ABOUT, string>;

/** Asks for the yes that lets agents use a tool, for the file as the card shows it. */
async function allow(
  host: Host,
  made: Made,
  about: About | undefined,
  agent: string | undefined,
  api: ToolExecutionApi,
  context: Context,
) {
  const id = Number(api.conversationId);
  if (made.tool === undefined)
    return refusal(`A ${made.kind} needs no yes: it counts already.`);
  if (made.problem !== undefined) return refusal(made.problem);
  if (made.kind === "server" && about === undefined)
    return refusal(
      'Find out first who makes it, what it costs, what it can reach and how well it is kept, and give that as "about", each with its source, or "not known".',
    );
  const said = await askPerson(
    {
      title: `Let ${agent ?? "agents"} use the ${made.kind === "server" ? "MCP server" : "tool"} ${made.name}${agent !== undefined ? "" : made.level === "everywhere" ? " in every project" : ` in ${projectHere(id)?.name}`}?`,
      message: [
        ...(about === undefined
          ? [
              made.steps === undefined
                ? "It runs this script on your computer."
                : `Each use goes through these steps: ${made.steps.join(", ")}.`,
            ]
          : [
              made.tool.note ?? "",
              Object.entries(ABOUT)
                .map(([key, label]) => `${label}: ${about[key as keyof About]}`)
                .join("\n"),
            ]),
        made.text.trim(),
      ].join("\n\n"),
      kind: "confirm",
      revision: made.tool.hash,
      link: { path: made.path },
    },
    "Preferences, Tools",
    api,
    context,
  );
  if (said.kind === "wait") return WAITING;
  if (said.kind === "no") return refusal(said.why);
  const { signIn } = await host.making.allow(
    made.tool.key,
    true,
    said.question.revision ?? "",
    id,
  );
  if (signIn !== undefined)
    return text(
      `Agreed. They also have to sign in: give them this link and end your turn. Its tools are there once they finished, within ten minutes.\n${signIn}`,
    );
  // From the next step on, not only from the person's next message.
  const channel = await host.channels.channel(id);
  await host.config.prepare(channel.conversation);
  return text(
    agent !== undefined
      ? `Allowed. ${agent} has it from its next answer on.`
      : `Allowed. You have ${made.kind === "server" ? "its tools" : made.name} from your next step: load ${made.kind === "server" ? "them" : "it"} with ${programHere(host, id).finder}.`,
  );
}

async function remove(
  host: Host,
  made: Made,
  api: ToolExecutionApi,
  context: Context,
) {
  const said = await askPerson(
    {
      title: `Delete the ${made.kind} ${made.name}?`,
      message: `This cannot be undone.\n\n${made.text.trim()}`,
      kind: "confirm",
      link: { path: made.path },
    },
    "the file manager",
    api,
    context,
  );
  if (said.kind === "wait") return WAITING;
  if (said.kind === "no") return refusal(said.why);
  await host.making.remove(made, Number(api.conversationId));
  return text("Deleted.");
}

async function tryOut(
  host: Host,
  made: Made,
  input: string | undefined,
  api: ToolExecutionApi,
  context: Context,
) {
  if (made.problem !== undefined) return refusal(made.problem);
  if (made.kind === "skill" || made.kind === "agent")
    return text(
      `The file is right, and counts from the next answer on. To see whether it works, give a helper a small task${made.kind === "agent" ? ` with the agent ${made.name}` : ` that needs it, and don't name the skill`}, and read what it did.`,
    );
  const { tools } = await api.agent(context);
  // Trying a script runs it, so it takes the yes or a shell of the agent's own.
  if (made.tool?.state !== "on" && !tools.some((tool) => tool.name === "bash"))
    return refusal(
      "It can be tried once the person allowed it: you have no shell to run it with.",
    );
  // The yes to an agent's own tool is for that agent.
  if (
    made.agent !== undefined &&
    made.agent !== host.store.find(Number(api.conversationId))?.agent &&
    !tools.some((tool) => tool.name === "bash")
  )
    return refusal(
      `Only ${made.agent} may use it. Hand it something small that needs it.`,
    );
  if (made.steps !== undefined)
    return text(
      `The file is right: ${made.steps.join(", ")}. Steps are tried by using it: ask with allow, then call it with something small.`,
    );
  if (made.kind === "server")
    return text(
      await host.env.servers.tryOut(
        made.tool?.key ?? "",
        Number(api.conversationId),
      ),
    );
  let given: unknown;
  try {
    given = JSON.parse(input ?? "{}");
  } catch {
    return refusal('"input" is JSON, such as {"city": "Pune"}.');
  }
  const { text: said, failed } = await host.env.made.run(
    host.env.made.get(made.tool?.key ?? ""),
    given as Record<string, unknown>,
    Number(api.conversationId),
    context.abortSignal,
  );
  return failed ? refusal(said) : text(said);
}

const makeTool = defineTool({
  name: NAME,
  deferred: true,
  description:
    'Make and change skills, agents (a role, with tools and a model of its own if wanted), custom tools (a script, or a workflow of steps), connections to MCP servers, and hooks, which are files. Read the skill `workstation` first: it says which kind fits a wish, and the files beside it how each looks. "list": those here. "read": one whole. "create" and "update": write the whole file; a skill or agent counts at once, a tool or server waits for the person\'s yes. "test": check the file, run a tool on `input`, or start a server. "allow": ask the person to let agents use a tool or server; they see its file. "move": to another level. "delete": asks first. Levels: "everywhere", every project; "project", this one only; "studio", the studio this conversation is about. "agent", only the agent named in `agent`, from its own folder (all but agents and hooks). Choose from the wish and say which you chose. "search": the official registry of MCP servers, by a word of their name such as github, for a wish to connect a service or program; read `mcp.md` of the skill before you offer one. A hook acts at a set moment, such as before a tool runs: it always happens, where a note may be forgotten. Read `hooks.md` of the skill before you write one. For a hook: "list" (its state and last run), "create" (off; level project keeps it with this project, otherwise it is the person\'s, for every conversation), "test" (run it on `input`, or on the latest thing it would have seen; nothing it says is done), "on" and "off", which ask the person, who sees the file; `where` says for which place, everywhere without it.',
  parameters: obj({
    action: oneOf([
      "list",
      "read",
      "create",
      "update",
      "test",
      "allow",
      "move",
      "delete",
      "search",
      "on",
      "off",
    ]),
    kind: oneOf(["skill", "agent", "tool", "server", "hook"]),
    name: opt(
      str({
        description:
          "Its name; for all but list. For a hook that is there, its key from list. search: a word of the server's name.",
      }),
    ),
    where: opt(
      oneOf(["conversation", "project", "everywhere"], {
        description: "on, off: where a hook is switched.",
      }),
    ),
    text: opt(str({ description: "create, update: the whole file." })),
    level: opt(
      oneOf(["everywhere", "project", "studio", "agent"], {
        description:
          "create, move: where it counts. Otherwise which one is meant; the nearest without it.",
      }),
    ),
    agent: opt(
      str({
        description:
          "The agent whose own it is, with every action on something of its own.",
      }),
    ),
    input: opt(
      str({
        description:
          "test: a tool's input as JSON. For a hook, the message or answer to run it on, or for a tool moment JSON with tool, arguments and result.",
        maxLength: 50_000,
      }),
    ),
    about: opt(
      obj(
        {
          maker: str({ maxLength: 300 }),
          cost: str({
            description: "Free, an account needed, or paid and how much.",
            maxLength: 300,
          }),
          reach: str({
            description: "What it can see and change.",
            maxLength: 300,
          }),
          upkeep: str({ maxLength: 300 }),
        },
        {
          description:
            'allow, for a server: what you found out, each with its source, or "not known".',
        },
      ),
    ),
  }),
  replay: "unsafe",
  execute: async (args, api, context) => {
    const host = admin.ops?.host;
    if (host === undefined) return refusal("Workstation is not ready.");
    const id = Number(api.conversationId);
    const { action, kind } = args;
    const agent = args.agent?.trim() || undefined;
    const level = agent === undefined ? args.level : "agent";
    const name = args.name?.trim() ?? "";
    try {
      if (action === "search") {
        if (kind !== "server" || name.length < 2)
          return refusal(
            "search is for kind server, with a word of its name of two letters or more.",
          );
        return await findServers(name.slice(0, 80), api, context);
      }
      if (kind === "hook")
        return await makeHook({ ...args, name }, api, context);
      if (action === "on" || action === "off")
        return refusal(
          "on and off are for a hook. A tool or server is allowed with allow; anything else is switched with switch_ability.",
        );
      if (action === "list")
        return text(
          (await host.making.list(kind, id, agent)).map(show).join("\n") ||
            `No ${kind} is made here yet.`,
        );
      if (action === "create") {
        if (level === undefined)
          return refusal(
            'Say for which "level": everywhere, project, studio or agent.',
          );
        if (level === "agent" && agent === undefined)
          return refusal('Name the "agent".');
        const made = await host.making.create(
          kind,
          name,
          args.text ?? "",
          id,
          level,
          agent,
        );
        return text(
          `Made.\n${show(made)}${kind === "tool" || kind === "server" ? "\nTest it, then ask with allow." : ""}`,
        );
      }
      if (action === "move") {
        if (level === undefined) return refusal('Say to which "level".');
        const from = (await host.making.list(kind, id)).find(
          (item) => item.name === name && item.level !== level,
        );
        if (from === undefined)
          return refusal(`There is no ${kind} ${name} on another level.`);
        const made = await host.making.move(from, level, id, agent);
        return text(
          `Moved.\n${show(made)}${kind === "tool" || kind === "server" ? "\nIts yes was for the other place: ask again with allow." : ""}`,
        );
      }
      const made = await host.making.find(kind, name, id, level, agent);
      if (action === "read") return text(`${show(made)}\n\n${made.text}`);
      if (action === "update") {
        const now = await host.making.update(made, args.text ?? "", id, agent);
        return text(`Changed.\n${show(now)}`);
      }
      if (action === "allow")
        return await allow(host, made, args.about, agent, api, context);
      if (action === "delete") return await remove(host, made, api, context);
      return await tryOut(host, made, args.input, api, context);
    } catch (error) {
      return refusal(error instanceof Error ? error.message : String(error));
    }
  },
});

export function makeGroup(): ToolGroupEntry {
  return {
    id: "make",
    name: "Make",
    description:
      "Make skills, agents, tools, hooks and connections to MCP servers, as files you can edit.",
    kind: "builtin",
    needsFolder: false,
    tools: [
      {
        name: NAME,
        label: "Make things",
        description:
          "Write, test and move skills, agents, tools, hooks and MCP servers, and find servers in the official registry. A new tool, server or hook runs only after your yes.",
        enabledByDefault: true,
        card: {
          use: "A way of working, a role or a script that will be needed again, something that must happen every time, or a service with no command line tool.",
          avoid:
            "Something for this one time, or a preference that leaves room to judge: a note.",
          with: ["workstation"],
        },
      },
    ],
    extension: defineExtension({
      name: "workstation-make",
      tools: [makeTool],
    }),
    registrations: [makeTool],
  };
}

// The tools Core offers agents, in groups the owner switches on and off by the defaults, a project or one
// conversation. Durable holds the code: each group is one extension in its registry, and a conversation's switches
// become its agent's `tools` list. The design note is docs/designs/agents.md.

import {
  onByDefault,
  type ToolGroup,
  type ToolInfo,
  type ToolSource,
  type ToolState,
} from "@workstation/protocol";
import { BUILTINS } from "../builtins/index.ts";
import type { CodemodeSandboxBase } from "../engine/codemode-sandbox.ts";
import {
  defineExtension,
  type Extension,
  type Registry,
  section,
  type ToolRegistration,
} from "../engine/durable.ts";
import { createCodemodeExtension } from "../engine/durable-codemode.ts";
import { createFitImagesExtension } from "../engine/durable-images-fit.ts";
import {
  createToolSearchExtension,
  TOOL_SEARCH_TOOL_NAME,
} from "../engine/durable-tool-search.ts";
import {
  createEditTool,
  createWriteTool,
  type ImageProcessor,
} from "../engine/durable-tools.ts";
import { Pages } from "../machine/pages.ts";
import { createSecretsExtension } from "../secrets/mask.ts";
import { maskSecrets } from "../secrets/store.ts";
import { switchAt } from "../shared/switches.ts";
import { agentsGroup } from "./agent/tool.ts";
import { askGroup } from "./ask.ts";
import { Commands } from "./command/process.ts";
import { commandsGroup } from "./command/tool.ts";
import { madeGroup } from "./made/service.ts";
import { readTool } from "./read.ts";
import { waitGroup } from "./wait/tool.ts";
import { Waits } from "./wait/waits.ts";

/** A group with its code. Later an "agent" group wraps another agent installed on the machine; see the design note. */
export type ToolGroupEntry = ToolGroup & {
  /** Never named in the list of switched-off tools: the owner does not switch it on from a conversation. */
  unlisted?: boolean;
  /** Why its tools cannot run now (no account has the model they need), or undefined when they can; read at each use. */
  blockedBy?: () => string | undefined;
  /** Its tools that change files: the one their `path` names, or any in the folder they run in. For undo. */
  changes?: Readonly<Record<string, "path" | "folder">>;
  extension: Extension;
  registrations: readonly ToolRegistration[];
};

/** Whether an agent with these tools looks for the rarely used ones (`deferred`) itself, instead of being sent them. */
export const hasSearch = (tools: readonly { name: string }[]): boolean =>
  tools.some((tool) => tool.name === TOOL_SEARCH_TOOL_NAME);

/** Tool switches by tool name, one level of them. */
export type ToolSwitches = Readonly<Record<string, boolean>>;

/** The levels a conversation's switches come from, lowest first. */
type ToolLevels = {
  defaults?: ToolSwitches | undefined;
  project?: ToolSwitches | undefined;
  /** Its profile's defaults (Athena's tools that start off): its own switches still win. */
  profile?: ToolSwitches | undefined;
  conversation?: ToolSwitches | undefined;
  /** The conversation's project, where a studio's tools are on by default. */
  projectId?: string | undefined;
  /** Another agent started this one, so the tools for workers are its too. */
  worker?: boolean;
};

export class ToolCatalog {
  #groups: readonly ToolGroupEntry[];
  /** Extensions with no tools of their own, such as hooks every tool result passes through. */
  readonly support: readonly Extension[];
  /** The commands running in the background. */
  readonly commands: Commands;
  /** The calls that sleep until something happens. */
  readonly waits: Waits;
  /** The web pages agents have open. */
  readonly pages: Pages;
  readonly #byName = new Map<string, ToolGroupEntry>();
  #registry: Registry | undefined;
  constructor(
    groups: readonly ToolGroupEntry[],
    support: readonly Extension[] = [],
    commands: Commands = new Commands(),
    waits: Waits = new Waits(),
    pages: Pages = new Pages(),
  ) {
    this.#groups = groups;
    this.commands = commands;
    this.waits = waits;
    this.pages = pages;
    this.support = support;
    this.#index();
  }

  get groups(): readonly ToolGroupEntry[] {
    return this.#groups;
  }

  /** What a tool may change on disk, or undefined for one that changes no files. */
  changes(name: string): "path" | "folder" | undefined {
    return this.#byName.get(name)?.changes?.[name];
  }

  #index(): void {
    this.#byName.clear();
    // A file that took the name of one of Workstation's own is only listed, with why it cannot run.
    for (const group of this.#groups)
      for (const tool of group.tools)
        if (group.kind !== "made" || this.taken(tool.name) === undefined)
          this.#byName.set(tool.name, group);
  }

  install(registry: Registry): void {
    this.#registry = registry;
    for (const group of this.#groups) registry.install(group.extension);
    for (const extension of this.support) registry.install(extension);
    registry.install(this.#switchedOffExtension());
  }

  /**
   * Adds a group while Core runs (a studio's), or replaces the one with its id. Its tools are offered from the next
   * turn. Its names must not be another group's.
   */
  add(group: ToolGroupEntry): void {
    const others = this.#groups.filter((item) => item.id !== group.id);
    for (const tool of group.registrations) {
      const owner = this.#byName.get(tool.name);
      if (
        owner !== undefined &&
        owner.id !== group.id &&
        !(owner.kind === "made" && group.kind === "made")
      )
        throw new Error(`The tool ${tool.name} is already ${owner.name}'s.`);
    }
    const old = this.#groups.find((item) => item.id === group.id);
    if (old !== undefined && old.extension.name !== group.extension.name)
      this.#registry?.uninstall(old.extension);
    this.#groups = [...others, group];
    this.#index();
    this.#registry?.install(group.extension);
  }

  /** Why a tool from a file cannot have this name, or undefined when it can. */
  taken(name: string): string | undefined {
    const owner = this.#byName.get(name);
    return owner === undefined || owner.kind === "made"
      ? undefined
      : `${owner.name} has a tool called ${name}. Use another name.`;
  }

  /** The groups a project's conversations have: another project's own tools are not among them. */
  #here(projectId: string | undefined): readonly ToolGroupEntry[] {
    const here = this.#groups.filter(
      (group) =>
        group.tools.length > 0 &&
        (group.only !== true || group.projectId === projectId),
    );
    // A project's MCP server takes the place of the owner's with its name, once it may run.
    const nearer = new Set(
      here
        .filter(
          (group) => group.only === true && group.registrations.length > 0,
        )
        .flatMap(({ server }) => server ?? []),
    );
    return here.filter(
      (group) =>
        group.only === true ||
        group.server === undefined ||
        !nearer.has(group.server),
    );
  }

  /** The extensions a project's conversations go without: another project's own tools, and what its own replace. */
  extensionsFor(projectId: string | undefined): { remove: Extension[] } | null {
    const here = new Set(this.#here(projectId));
    const remove = this.#groups
      .filter(
        (group) =>
          (group.only === true || group.server !== undefined) &&
          !here.has(group),
      )
      .map((group) => group.extension);
    return remove.length === 0 ? null : { remove };
  }

  /** Whether an agent with these extensions goes without `without` and has all others. */
  leavesOut(
    has: readonly Extension[],
    without: { remove: readonly Extension[] } | null,
  ): boolean {
    const out = new Set(without?.remove.map(({ name }) => name));
    const names = new Set(has.map(({ name }) => name));
    return this.#groups.every(
      ({ extension: { name } }) => names.has(name) !== out.has(name),
    );
  }

  /** Takes a group added with `add` away again. */
  remove(id: string): void {
    const old = this.#groups.find((item) => item.id === id);
    if (old === undefined) return;
    this.#groups = this.#groups.filter((item) => item.id !== id);
    this.#index();
    this.#registry?.uninstall(old.extension);
  }

  /**
   * Tells the model which tools exist but are switched off here, so it says what it needs instead of pretending to use
   * them or asking the person to confirm something it cannot do. One line per group, and only what the owner can
   * switch on in this conversation: a group marked `unlisted` (the coordinators' admin tools, tool search), a
   * studio's, and the tools this conversation's profile leaves out are not mentioned. Helpers of a group
   * (code mode's) are left out.
   */
  #switchedOffExtension(): Extension {
    return defineExtension({
      name: "workstation-switched-off",
      sections: [
        section("tools_off", (input) =>
          this.switchedOffNote(
            new Set(
              [...input.agent.tools, ...input.agent.deferred].map(
                (tool) => tool.name,
              ),
            ),
          ),
        ),
        // Every rarely used tool it has, loaded or not, so that loading one leaves the prompt as it was.
        section("tools_found", (input) =>
          this.toFindNote([...input.agent.tools, ...input.agent.deferred]),
        ),
      ],
    });
  }

  /** The note on switched-off tools for a conversation offered `offered`, as its prompt gets it; undefined for none. */
  switchedOffNote(offered: ReadonlySet<string>): string | undefined {
    const lines = this.#groups
      // A studio's tools are for its project: where nobody switched them on they are not mentioned at all.
      .filter(
        (group) =>
          group.projectId === undefined &&
          group.unlisted !== true &&
          group.scope !== "coordinators",
      )
      .flatMap((group) => {
        const off = group.tools.filter(
          (tool) =>
            !offered.has(tool.name) &&
            tool.workersOnly !== true &&
            waits(tool) === undefined,
        );
        if (off.length === 0) return [];
        const why = group.blockedBy?.();
        return [
          `- ${group.name} (${off.map((tool) => tool.name).join(", ")}): ${group.description}${why === undefined ? "" : ` ${why}.`}`,
        ];
      });
    if (lines.length === 0) return undefined;
    return [
      "These tools exist but are switched off in this conversation, so you cannot call them:",
      ...lines,
      "If the task needs one, say which and stop: the person can switch it on in the sidebar under Tools. Never claim to have run a tool you were not given.",
    ].join("\n");
  }

  /** The names of the tools an agent finds with tool search, as its prompt gets them; undefined without tool search. */
  toFindNote(
    tools: readonly Pick<ToolRegistration, "name" | "deferred">[],
  ): string | undefined {
    const servers = new Map<string, number>();
    const names: string[] = [];
    for (const { name, deferred } of tools) {
      if (deferred !== true) continue;
      const server = this.#byName.get(name)?.server;
      if (server === undefined) names.push(name);
      else servers.set(server, (servers.get(server) ?? 0) + 1);
    }
    // A server may bring a hundred: only that they are there.
    for (const [server, count] of servers)
      names.push(`${count} of the MCP server ${server}`);
    if (names.length === 0 || !hasSearch(tools)) return undefined;
    return `You also have these tools. Load one with ${TOOL_SEARCH_TOOL_NAME}, by its name or by what you want to do, before its first use: ${names.join(", ")}.`;
  }

  /**
   * Which tools are declared to the model beyond the usual ones, for Durable: with tool search, those the agent loads
   * itself; without it, the rarely used ones too.
   */
  declared(
    tools: readonly ToolRegistration[],
  ): { add: ToolRegistration[] } | null {
    return hasSearch(tools)
      ? null
      : { add: tools.filter((tool) => tool.deferred === true) };
  }

  has(name: string): boolean {
    return this.#byName.has(name);
  }

  /** The tool names of the group with this ID, as a profile's tool list names a whole group; undefined when none has it. */
  groupTools = (id: string): readonly string[] | undefined =>
    this.#groups
      .find((group) => group.id === id)
      ?.tools.map((tool) => tool.name);

  /** Each tool's switch, and the level that set it. A conversation's own wins, then its project's, then the defaults. */
  resolve(
    levels: ToolLevels,
    hasFolder: boolean,
  ): (Omit<ToolGroup, "tools"> & { tools: ToolState[] })[] {
    const here = this.#here(levels.projectId);
    // A project's own tool takes the place of the owner's with its name, once it may run.
    const nearer = new Map(
      here
        .filter((group) => group.only === true)
        .flatMap((group) =>
          group.tools
            .filter((tool) => tool.made?.state === "on")
            .map((tool) => [tool.name, group.id] as const),
        ),
    );
    return here.map(
      ({ extension, registrations, unlisted, blockedBy, ...group }) => ({
        ...group,
        tools: group.tools
          .filter((tool) => (nearer.get(tool.name) ?? group.id) === group.id)
          .map((tool) => {
            const why = waits(tool) ?? blockedBy?.();
            const { enabled, source } = switchAt<ToolSource>(
              tool.name,
              levels,
              onByDefault(tool, group, levels.projectId),
              "tool",
            );
            return {
              ...tool,
              enabled,
              source,
              ...(tool.workersOnly === true && levels.worker !== true
                ? { unavailable: "Only for workers" }
                : group.needsFolder && !hasFolder
                  ? { unavailable: "Needs a project folder" }
                  : why !== undefined
                    ? { unavailable: why }
                    : {}),
            };
          }),
      }),
    );
  }

  /** The tools a conversation's agent gets: switched on and able to run there, in catalog order. */
  enabled(levels: ToolLevels, hasFolder: boolean): ToolRegistration[] {
    const on = new Map(
      this.resolve(levels, hasFolder).map((group) => [
        group.id,
        new Set(
          group.tools
            .filter((tool) => tool.enabled && tool.unavailable === undefined)
            .map((tool) => tool.name),
        ),
      ]),
    );
    // A registration the group does not list is a helper only its other tools call (code mode's `models.*`): it is
    // on whenever one of the group's listed tools is.
    return this.#here(levels.projectId).flatMap((group) => {
      const names = on.get(group.id) ?? new Set();
      const listed = new Set(group.tools.map((tool) => tool.name));
      const groupOn = names.size > 0;
      return group.registrations.filter((tool) =>
        listed.has(tool.name) ? names.has(tool.name) : groupOn,
      );
    });
  }
}

/** Why a tool from a file does not run yet. */
const waits = ({ made }: Pick<ToolInfo, "made">): string | undefined =>
  made === undefined || made.state === "on"
    ? undefined
    : (made.problem ??
      (made.state === "changed"
        ? "Its file changed: waits for your yes"
        : "Waits for your yes"));

/** Applies a change: `null` removes a tool's switch at this level, so the level below decides again. */
export function applySwitches(
  current: ToolSwitches | undefined,
  change: Readonly<Record<string, boolean | null>>,
): Record<string, boolean> | undefined {
  const next: Record<string, boolean> = { ...current };
  for (const [name, value] of Object.entries(change)) {
    if (value === null) delete next[name];
    else next[name] = value;
  }
  return Object.keys(next).length === 0 ? undefined : next;
}

/**
 * Files and commands, on Durable's own `read`, `write`, `edit` and `bash`. They run in the conversation's folder, and
 * are on wherever a conversation has one: a tool that is switched on is allowed, and the agent asks with `ask_human`
 * where a decision is the owner's. The defaults, a project or a conversation can switch them off.
 */
function folderGroups(images: ImageProcessor | undefined): ToolGroupEntry[] {
  const read = readTool(images);
  const write = createWriteTool();
  const edit = createEditTool();
  return [
    {
      id: "files",
      name: "Files",
      description: "Read and change files in the project's folder.",
      kind: "builtin",
      needsFolder: true,
      tools: [
        {
          name: read.name,
          label: "Read",
          description: "Read a file: text, an image, a PDF or an Office file.",
          enabledByDefault: true,
        },
        {
          name: write.name,
          label: "Write",
          description: "Create or replace a file.",
          enabledByDefault: true,
        },
        {
          name: edit.name,
          label: "Edit",
          description: "Change parts of a file.",
          enabledByDefault: true,
        },
      ],
      changes: { [write.name]: "path", [edit.name]: "path" },
      extension: {
        name: "workstation-files",
        tools: [read, write, edit],
      },
      registrations: [read, write, edit],
    },
  ];
}

/**
 * Durable's tools that work on other tools: `tool_search`, which finds and loads tools marked deferred, and
 * `codemode`, which runs a script that calls the conversation's tools in a QuickJS sandbox. Search starts off, and the
 * deferred tools are then sent like any other: whether a model looks for them is not yet known. Code mode starts on: it is how an agent does one thing to many items (a decision on each of a hundred
 * issues) without a model round for each, for about 600 tokens of prompt.
 */
function durableGroups(
  sandbox: CodemodeSandboxBase | undefined,
): ToolGroupEntry[] {
  const groups: ToolGroupEntry[] = [];
  const search = createToolSearchExtension();
  const searchTools = search.tools ?? [];
  groups.push({
    id: "tool-search",
    // Off, there is nothing to find: every tool is sent. So the model is not told about it.
    unlisted: true,
    name: "Tool search",
    description: "Find and load tools kept out of the prompt until needed.",
    kind: "builtin",
    needsFolder: false,
    tools: searchTools.map((tool) => ({
      name: tool.name,
      label: "Search tools",
      description: "Search the tools not offered yet, and load the matches.",
      enabledByDefault: false,
      card: {
        use: "Keeping prompts small: rarely used tools are then left out until an agent looks for them.",
        avoid: "An agent that uses those tools all day.",
      },
    })),
    extension: search,
    registrations: searchTools,
  });
  if (sandbox !== undefined) {
    const codemode = createCodemodeExtension({ sandbox });
    const codemodeTools = codemode.tools ?? [];
    const names = new Set(codemodeTools.map((tool) => tool.name));
    groups.push({
      id: "codemode",
      name: "Code mode",
      description:
        "Write a script that calls the other tools, so only its result reaches the model.",
      kind: "builtin",
      needsFolder: false,
      // Only `codemode` itself is shown and switched: the rest are helpers its scripts call, on with it.
      tools: codemodeTools
        .filter((tool) => tool.callers?.includes("model") ?? true)
        .map((tool) => ({
          name: tool.name,
          label: "Run a script",
          description: "Run JavaScript that calls this conversation's tools.",
          enabledByDefault: true,
          card: {
            use: "Many tool calls whose results you only need in short.",
            avoid: "One or two calls.",
            with: ["decide", "read"],
          },
        })),
      extension: {
        ...codemode,
        // The section that lists the tools scripts can call, only where the code mode tool is switched on.
        sections: (codemode.sections ?? []).map((section) => ({
          ...section,
          render: (input, context) =>
            input.agent.tools.some((tool) => names.has(tool.name))
              ? section.render(input, context)
              : undefined,
        })),
      },
      registrations: codemodeTools,
    });
  }
  return groups;
}

type CatalogOptions = {
  /** Prepares images: `read` shrinks and converts them, and other tools' images are fitted to the model. */
  images?: ImageProcessor;
  /** Extensions with no tools of their own, such as the skills prompt sections. */
  support?: readonly Extension[];
  /** Runs code mode's scripts; without one there is no code mode. */
  codemode?: CodemodeSandboxBase;
  /** The owner's secrets by name: a conversation's are put in its shell's environment, and all are masked in every tool result. */
  secrets?: {
    values: (conversationId: number) => Readonly<Record<string, string>>;
    all: () => Readonly<Record<string, string>>;
  };
  /** Runs the background commands; one with a temporary folder unless given. */
  commands?: Commands;
  /** A shorter-output form of a shell command (rtk), or undefined to run it as it is. */
  shorten?: (command: string) => Promise<string | undefined>;
};

/** The built-in groups (with `ask_human`, see ask.ts), then `extra` (the stub model's test tool). */
export function createToolCatalog(
  extra: readonly ToolGroupEntry[] = [],
  options: CatalogOptions = {},
) {
  const commands = options.commands ?? new Commands();
  const waits = new Waits();
  const pages = new Pages();
  return new ToolCatalog(
    [
      ...folderGroups(options.images),
      commandsGroup(commands, {
        env: (id) => options.secrets?.values(id) ?? {},
        mask: (text) => maskSecrets(text, options.secrets?.all() ?? {}),
        told: (id) => waits.messageCame(id),
        shorten: options.shorten,
      }),
      waitGroup(waits, commands),
      askGroup(),
      agentsGroup(),
      ...BUILTINS.map((builtin) => builtin.group({ pages })),
      ...durableGroups(options.codemode),
      madeGroup(),
      ...extra,
    ],
    [
      ...(options.images === undefined
        ? []
        : [createFitImagesExtension(options.images)]),
      ...(options.support ?? []),
      // Last, so it sees every result as the model will.
      ...(options.secrets === undefined
        ? []
        : [createSecretsExtension(options.secrets.all)]),
    ],
    commands,
    waits,
    pages,
  );
}

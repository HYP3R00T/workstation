// The tools Core offers agents, in groups the owner switches on and off by the defaults, a project or one
// conversation. Durable holds the code: each group is one extension in its registry, and a conversation's switches
// become its agent's `tools` list. The design note is docs/develop/agents.md.

import {
  ABILITIES_TOOL,
  onByDefault,
  SWITCH_TOOL,
  type ToolGroup,
  type ToolSource,
  type ToolState,
} from "@workstation/protocol";
import { fewNames, shortList } from "../../base/shared/short-list.ts";
import { switchAt } from "../../base/shared/switches.ts";
import { Pages } from "../../computer/machine/pages.ts";
import {
  defineExtension,
  type Extension,
  type Registry,
  section,
  type ToolRegistration,
} from "../../models/engine/durable.ts";
import type { ToolGroupEntry } from "../../models/engine/tool-group.ts";
import type { Program } from "../../models/programs/program.ts";
import { lacks, programOf } from "../../models/programs/programs.ts";
import { Commands } from "./command/process.ts";
import { type ShownGroup, usable, waits } from "./usable.ts";
import { Waits } from "./wait/waits.ts";

/** Whether an agent with these tools looks for the rarely used ones (`deferred`) itself, instead of being sent them. */
export const hasSearch = (tools: readonly { name: string }[]): boolean =>
  tools.some((tool) => tool.name === ABILITIES_TOOL);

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
  /** The agent it has become, whose own tools it has. */
  agent?: string | undefined;
  /** Another agent started this one, so the tools for workers are its too. */
  worker?: boolean;
  /** It is Athena, so the tools that act on all of Workstation are its too. */
  athena?: boolean;
  /** What answers in it, which may do the work of some tools itself; unset where no program is meant. */
  program?: Program | undefined;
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

  /** Whether a tool takes its turn among the steps of an answer (conversation/runs/in-order.ts). */
  takesTurn(name: string): boolean {
    return this.#byName.get(name)?.inOrder?.includes(name) === true;
  }

  /** What the owner's yes that lets a tool run is to (base/storage/yeses.ts); undefined for Workstation's own tools. */
  agreedAs(name: string): string | undefined {
    const group = this.#byName.get(name);
    if (group === undefined || group.kind === "builtin") return undefined;
    return (
      group.tools.find((tool) => tool.name === name)?.made?.key ?? group.id
    );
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
    for (const group of this.#groups) {
      registry.install(group.extension);
      if (group.plain !== undefined) registry.install(group.plain);
    }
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

  /** The groups a conversation has: the own tools of another project or agent are not among them. */
  #here({
    projectId,
    agent,
  }: Pick<ToolLevels, "projectId" | "agent">): readonly ToolGroupEntry[] {
    const here = this.#groups.filter(
      (group) =>
        group.tools.length > 0 &&
        (group.only !== true ||
          (group.agent === undefined
            ? group.projectId === projectId
            : group.agent === agent)),
    );
    // A project's or an agent's MCP server takes the place of the owner's with its name, once it may run.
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

  /**
   * The extensions a conversation goes without: the own tools of others, what its own replace, and for one that leads
   * others what makes tools simpler.
   */
  extensionsFor(
    place: Pick<ToolLevels, "projectId" | "agent"> & { leads: boolean },
  ): { remove: Extension[] } | null {
    const here = new Set(this.#here(place));
    const remove = this.#groups
      .filter(
        (group) =>
          (group.only === true || group.server !== undefined) &&
          !here.has(group),
      )
      .map((group) => group.extension);
    if (place.leads)
      remove.push(...this.#groups.flatMap(({ plain }) => plain ?? []));
    return remove.length === 0 ? null : { remove };
  }

  /** Whether an agent with these extensions goes without `without` and has all others. */
  leavesOut(
    has: readonly Extension[],
    without: { remove: readonly Extension[] } | null,
  ): boolean {
    const out = new Set(without?.remove.map(({ name }) => name));
    const names = new Set(has.map(({ name }) => name));
    return this.#groups
      .flatMap(({ extension, plain }) => [extension, ...(plain ? [plain] : [])])
      .every(({ name }) => names.has(name) !== out.has(name));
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
   * switch on in this conversation: not one marked `unlisted`, a studio's, what its profile leaves out, or code mode's helpers.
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
            programOf(input.agent.model),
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
  switchedOffNote(
    offered: ReadonlySet<string>,
    program: Program,
  ): string | undefined {
    const groups = this.#groups
      // A studio's tools are for its project: where nobody switched them on they are not mentioned at all.
      .filter(
        (group) =>
          group.projectId === undefined &&
          group.agent === undefined &&
          group.unlisted !== true &&
          group.scope !== "coordinators",
      )
      .flatMap((group) => {
        const off = group.tools.filter(
          (tool) =>
            !lacks(tool.name, group, program) &&
            !offered.has(tool.name) &&
            tool.workersOnly !== true &&
            waits(tool) === undefined,
        );
        if (off.length === 0) return [];
        const why = group.blockedBy?.();
        const names = off.map((tool) => tool.name);
        return [
          {
            name: group.name,
            line: `- ${group.name} (${fewNames(names, 200).named}): ${group.description}${why === undefined ? "" : ` ${why}.`}`,
          },
        ];
      });
    if (groups.length === 0) return undefined;
    const { lines, rest } = shortList(groups, ({ line }) => line, "groups");
    return [
      "These tools exist but are switched off in this conversation, so you cannot call them:",
      ...lines.map(({ line }) => line),
      ...(rest === undefined ? [] : [rest]),
      `If the task needs one, ${offered.has(SWITCH_TOOL) ? `ask for it with ${SWITCH_TOOL}` : "say which and stop: the person can switch it on in the sidebar under Tools"}. Never claim to have run a tool you were not given.`,
    ].join("\n");
  }

  /** The names of the tools an agent looks for itself, as its prompt gets them; undefined where it cannot. */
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
    return `You also have these tools. Load one with \`${ABILITIES_TOOL}\`, by its name or by what you want to do, before its first use: ${fewNames(names).named}.`;
  }

  /**
   * Which tools are declared to the model beyond the usual ones, for Durable: with `abilities`, those the agent loads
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

  /** The groups as the owner sees them for one conversation, without the tools no switch makes work there. */
  usable = <T extends ShownGroup>(groups: readonly T[]): T[] =>
    usable(groups, this.#groups);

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
    const here = this.#here(levels);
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
      ({ extension, plain, registrations, unlisted, blockedBy, ...group }) => ({
        ...group,
        tools: group.tools
          .filter(
            (tool) =>
              (nearer.get(tool.name) ?? group.id) === group.id &&
              !lacks(tool.name, group, levels.program),
          )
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
                : tool.athenaOnly === true && levels.athena !== true
                  ? { unavailable: "Only for Athena" }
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
    return this.#here(levels).flatMap((group) => {
      const names = on.get(group.id) ?? new Set();
      const listed = new Set(group.tools.map((tool) => tool.name));
      const groupOn = names.size > 0;
      return group.registrations.filter((tool) =>
        listed.has(tool.name) ? names.has(tool.name) : groupOn,
      );
    });
  }
}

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

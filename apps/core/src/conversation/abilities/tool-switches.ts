import type {
  AllowedTool,
  AllowTool,
  Project,
  SetTools,
  ToolCatalog as ToolCatalogInfo,
  ToolSourceFile,
} from "@workstation/protocol";
import { leftBy } from "../../agent/agents/tools.ts";
import { ADMIN_TOOLS, isAdminTool } from "../../agent/builtins/kernel.ts";
import type { Profile } from "../../agent/profiles/profiles.ts";
import { readOrigin, toolOrigin } from "../../agent/tools/origins.ts";
import { given } from "../../base/shared/given.ts";
import { pluginSwitch } from "../../base/shared/plugins.ts";
import { currentSwitches, nowNamed } from "../../base/shared/renamed-tools.ts";
import { WorkspaceError } from "../../base/shared/workspace-error.ts";
import type { ToolGroupEntry } from "../../models/engine/tool-group.ts";
import { onlyOn } from "../../models/programs/programs.ts";
import { HostPart } from "../host/part.ts";
import {
  profileOf,
  projectOf,
  type StoredConversation,
  type WorkspaceState,
} from "../workspace/workspace.ts";

/** The tools a side chat goes without: those that write files. */
export const SIDE_LACKS: readonly string[] = [
  "write",
  "edit",
  "generate_image",
];

type Switched = Readonly<Record<string, boolean>> | undefined;

export class ToolSwitches extends HostPart {
  /**
   * Which admin tools are on for a conversation. A profile that switches them on has them by default (Athena, and a
   * project's coordinator, where the project's own setting and then the conversation's can switch them off); a
   * profile that leaves them out never has them (a worker); any other conversation in a project has them only when
   * switched on for that conversation alone; none else is offered them. The machine's and the project's tool switches
   * never turn them on for an ordinary conversation.
   */
  #adminSwitches(
    state: WorkspaceState,
    conversation: StoredConversation,
    levels: { project?: Switched; conversation?: Switched },
  ): Record<string, boolean> {
    const own = Object.fromEntries(
      Object.entries(levels.conversation ?? {}).filter(([name]) =>
        isAdminTool(name),
      ),
    );
    const all = (on: boolean) =>
      Object.fromEntries(ADMIN_TOOLS.map((name) => [name, on]));
    const profile = profileOf(state, conversation);
    const project = projectOf(state, conversation).project;
    const off = Object.fromEntries(
      [...this.#profileOff(profile)]
        .filter((name) => isAdminTool(name))
        .map((name) => [name, false]),
    );
    if (this.#profileOn(profile).has(ADMIN_TOOLS[0] as string)) {
      const projects = Object.fromEntries(
        Object.entries(levels.project ?? {}).filter(([name]) =>
          isAdminTool(name),
        ),
      );
      return { ...all(true), ...off, ...projects, ...own };
    }
    if (project === undefined) return all(false);
    return { ...all(false), ...own };
  }

  /** The tools a profile switches on for itself, by name. */
  #profileOn(profile: Profile | undefined): Set<string> {
    return new Set(
      (profile?.on ?? []).flatMap(
        (name) => this.env.tools.groupTools(name) ?? [name],
      ),
    );
  }

  /** A profile's defaults as switches: what it switches on, then what it switches off. */
  #profileDefaults(profile: Profile | undefined): Record<string, boolean> {
    return {
      ...Object.fromEntries(
        [...this.#profileOn(profile)].map((name) => [name, true]),
      ),
      ...Object.fromEntries(
        [...this.#profileOff(profile)].map((name) => [name, false]),
      ),
    };
  }

  /** The tools a profile switches off for itself by default, by name. */
  #profileOff(profile: Profile | undefined): Set<string> {
    return new Set(
      (profile?.off ?? []).flatMap(
        (name) => this.env.tools.groupTools(name) ?? [nowNamed(name)],
      ),
    );
  }

  /** The tools of plugins that are off: a plugin is on or off as a whole. */
  #pluginsOff(levels: Parameters<typeof pluginSwitch>[1]) {
    return Object.fromEntries(
      this.env.tools.groups.flatMap(({ plugin, tools }) =>
        plugin === undefined || pluginSwitch(plugin, levels, "tool").enabled
          ? []
          : tools.map(({ name }) => [name, false]),
      ),
    );
  }

  /** The switch levels with the admin tools taken out of every level and put back as `#adminSwitches` says. */
  #levelsFor(state: WorkspaceState, conversation: StoredConversation) {
    const strip = (switches: Record<string, boolean> | undefined) =>
      switches === undefined
        ? undefined
        : Object.fromEntries(
            Object.entries(switches).filter(([name]) => !isAdminTool(name)),
          );
    const levels = this.host.switches.levels("tools", state, conversation);
    const profile = profileOf(state, conversation);
    return {
      projectId: projectOf(state, conversation).project?.id,
      agent: conversation.agent,
      worker: conversation.workerOf !== undefined,
      athena: conversation.id === this.store.coordinatorId,
      program: this.host.models.program(state, conversation),
      defaults: strip(levels.defaults),
      project: strip(levels.project),
      // What the owner switched off for the project is off for its Lead too.
      profile: strip(
        Object.fromEntries(
          Object.entries(this.#profileDefaults(profile)).filter(
            ([name, on]) => !(on && levels.project?.[name] === false),
          ),
        ),
      ),
      conversation: {
        ...strip(levels.conversation),
        ...this.#adminSwitches(state, conversation, levels),
        ...this.#pluginsOff(levels),
      },
    };
  }

  /**
   * The tools a conversation's agent gets: what is switched on for it. A profile only sets defaults (a coordinator's
   * delegation tools on, Athena's file tools off), and the conversation's own switches win. A worker starts from the
   * switches of the conversation that started it.
   */
  toolsFor(state: WorkspaceState, conversation: StoredConversation) {
    const levels = this.#levelsFor(state, conversation);
    const hasFolder =
      this.host.folders.folderOf(state, conversation) !== undefined;
    const profile = profileOf(state, conversation);
    const parent = this.store.find(conversation.workerOf, state);
    const defaults = this.#profileDefaults(profile);
    // A worker starts with a copy of its parent's switches, except where its profile sets a default.
    const inherited = Object.fromEntries(
      Object.entries(currentSwitches(parent?.tools ?? {})).filter(
        ([name]) => !(name in defaults),
      ),
    );
    const own = { ...inherited, ...levels.conversation };
    return (
      leftBy(
        conversation.file ?? {},
        this.env.tools.enabled({ ...levels, conversation: own }, hasFolder),
        this.env.tools.groupTools,
      )
        // A side chat changes nothing, so the tools that write files are off.
        .filter(
          (tool) =>
            conversation.sideOf === undefined ||
            !SIDE_LACKS.includes(tool.name),
        )
    );
  }

  #checkTools(change: SetTools): void {
    for (const name of Object.keys(change.tools))
      if (!this.env.tools.has(name))
        throw new WorkspaceError(404, `No tool is called ${name}.`);
  }

  /** Every tool group, with the switches for conversations outside projects. */
  toolCatalog(): ToolCatalogInfo {
    return {
      groups: this.env.tools.groups
        .filter((group) => group.tools.length > 0)
        .map(
          ({
            extension: _extension,
            plain: _plain,
            registrations,
            blockedBy: _,
            ...group
          }) => ({
            ...group,
            tools: group.tools.map((tool) => {
              const registration = registrations.find(
                (item) => item.name === tool.name,
              );
              return {
                ...tool,
                ...given({
                  parameters: registration?.parameters,
                  runsOn: onlyOn(tool.name, group),
                  origin:
                    tool.made === undefined
                      ? toolOrigin(group.id, tool.name)
                      : undefined,
                }),
              };
            }),
          }),
        ),
      defaults: currentSwitches(this.store.state.tools ?? {}),
    };
  }

  /** The owner's yes to a tool's file or a server, or the yes taken back. */
  async allowTool({ key, on, hash }: AllowTool): Promise<AllowedTool> {
    const said = await this.host.making.allow(key, on, hash);
    return { ...this.toolCatalog(), ...said };
  }

  /** The file a tool's code is in, read-only, for Preferences. */
  async toolSource(name: string): Promise<ToolSourceFile> {
    const group = this.env.tools.groups.find((item) =>
      item.tools.some((tool) => tool.name === name),
    );
    if (group === undefined)
      throw new WorkspaceError(404, `No tool is called ${name}.`);
    const file = await readOrigin(toolOrigin(group.id, name));
    if (file === undefined)
      throw new WorkspaceError(404, `Core cannot show ${name}'s code.`);
    return file;
  }

  setDefaultTools(change: SetTools): Promise<ToolCatalogInfo> {
    this.#checkTools(change);
    // A studio's tool switched off for the machine is one no longer offered elsewhere: its own project keeps it.
    const studios = new Set(
      this.env.tools.groups.flatMap((group) =>
        group.projectId === undefined
          ? []
          : group.tools.map((tool) => tool.name),
      ),
    );
    const tools = Object.fromEntries(
      Object.entries(change.tools).map(([name, on]) => [
        name,
        on === false && studios.has(name) ? null : on,
      ]),
    );
    return this.host.switches
      .setDefaultSwitches("tools", tools)
      .then(() => this.toolCatalog());
  }

  setProjectTools(id: string, change: SetTools): Promise<Project> {
    this.#checkTools(change);
    return this.host.switches.setProjectSwitches(id, "tools", change.tools);
  }

  setConversationTools(id: number, change: SetTools): Promise<void> {
    this.#checkTools(change);
    return this.host.switches.setConversationSwitches(
      id,
      "tools",
      change.tools,
    );
  }

  /** Each tool's switch for a conversation, and the level that set it, in the Tools page's groups. */
  toolGroups(state: WorkspaceState, stored: StoredConversation) {
    const folder = this.host.folders.folderOf(state, stored);
    return (
      this.env.tools
        .resolve(this.#levelsFor(state, stored), folder !== undefined)
        .filter((group) => group.tools.length > 0)
        // The admin tools: switches like any, except that outside a project and for workers they cannot be used.
        .map((group) => {
          if (group.scope === undefined) return group;
          const why =
            stored.workerOf !== undefined
              ? "Not for workers"
              : stored.id !== this.store.coordinatorId &&
                  projectOf(state, stored).project === undefined
                ? "Needs a project"
                : undefined;
          if (why === undefined) return group;
          return {
            ...group,
            tools: group.tools.map((tool) => ({
              ...tool,
              enabled: false,
              unavailable: why,
            })),
          };
        })
    );
  }

  /** Offers a studio's tools from the next turn, or replaces them. */
  addToolGroup(group: ToolGroupEntry): void {
    this.env.tools.add(group);
  }

  removeToolGroup(id: string): void {
    this.env.tools.remove(id);
  }
}

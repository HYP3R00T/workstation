// What a conversation is sent, taken apart for the owner: its setup and context, the prompt as last sent, and a preview
// of a coordinator's prompt with unsaved edits.
import {
  type ConversationSetup,
  type FinalPrompt,
  OWNER_MESSAGE,
  type PromptPreview,
  type PromptPreviewRequest,
} from "@workstation/protocol";
import { resolveAgents, switchedOn } from "../../agent/agents/switches.ts";
import { agentsList } from "../../agent/agents/use.ts";
import { PROFILES, withOperating } from "../../agent/profiles/profiles.ts";
import { folderFilesSection } from "../../agent/skills/folder-files.ts";
import { READ_TOOL, skillsList } from "../../agent/skills/skills.ts";
import { AGENT_TOOL } from "../../agent/tools/agent/tool.ts";
import { hasSearch } from "../../agent/tools/catalog.ts";
import { envelope } from "../../base/provenance/envelope.ts";
import { given } from "../../base/shared/given.ts";
import { currentSwitches } from "../../base/shared/renamed-tools.ts";
import { HostPart } from "../host/part.ts";
import {
  profileOf,
  projectOf,
  type StoredConversation,
  type WorkspaceState,
} from "../workspace/workspace.ts";
import { layerSource, segment, tokens } from "./prompt-preview.ts";

export class Prompt extends HostPart {
  /** The system prompt a conversation was last sent, section by section, and its tools then. */
  async finalPrompt(id: number): Promise<FinalPrompt> {
    const scan = await (
      await this.host.channels.channel(id)
    ).stored.contextScan();
    return {
      sections: scan.sections.map(([key, text]) => ({ key, text })),
      tools: scan.tools,
    };
  }

  /**
   * What the coordinator or a project's Lead would be sent now, with `draft`'s unsaved changes applied: every part of
   * the system prompt in order, with where it comes from, and every tool with the switch that decided it. It runs the
   * same functions a real turn does (instructionLayers, the tool switches, the skills, agents and switched-off
   * sections), so what it shows is what the model gets.
   */
  async promptPreview(request: PromptPreviewRequest): Promise<PromptPreview> {
    const draft = request.draft ?? {};
    let state: WorkspaceState = this.store.state;
    let stored: StoredConversation;
    if (request.target === "coordinator") {
      stored = this.store.stored(state, this.store.coordinatorId);
    } else {
      const project = this.store.project(state, request.target.lead);
      const existing = this.store.find(project.coordinator, state);
      const section = state.sections.find(
        (item) => item.projectId === project.id,
      );
      stored = existing ?? {
        id: 0,
        ...(section === undefined ? {} : { sectionId: section.id }),
        coordinatorOf: project.id,
        title: "Coordinator",
        titled: true,
        createdAt: 0,
        updatedAt: 0,
      };
    }
    // The draft, on a copy of the workspace.
    if (draft.instructions !== undefined || draft.sections !== undefined) {
      const profile = { ...state.profile };
      if (draft.instructions !== undefined)
        profile.instructions = draft.instructions;
      if (draft.sections !== undefined) profile.sections = draft.sections;
      state = { ...state, profile };
    }
    const projectId =
      stored.coordinatorOf ?? projectOf(state, stored).project?.id;
    if (
      projectId !== undefined &&
      (draft.projectInstructions !== undefined || draft.lead !== undefined)
    )
      state = {
        ...state,
        projects: state.projects.map((item) => {
          if (item.id !== projectId) return item;
          const next = { ...item };
          if (draft.projectInstructions !== undefined)
            next.instructions = draft.projectInstructions;
          if (draft.lead !== undefined) {
            if (draft.lead.trim() === "") delete next.lead;
            else next.lead = draft.lead.trim();
          }
          return next;
        }),
      };
    if (draft.tools !== undefined)
      stored = {
        ...stored,
        tools: { ...currentSwitches(stored.tools ?? {}), ...draft.tools },
      };
    // operating.md stands in for her profile while the parts are worked out; nothing awaits in between.
    const worked = withOperating(
      request.target === "coordinator" ? draft.operating : undefined,
      () => ({
        layers: this.host.instructions.layersOf(state, stored),
        groups: this.env.tools.usable(
          this.host.tools.toolGroups(state, stored),
        ),
        profile: profileOf(state, stored),
      }),
    );
    const offered = new Set(
      worked.groups.flatMap((group) =>
        group.tools
          .filter((tool) => tool.enabled && tool.unavailable === undefined)
          .map((tool) => tool.name),
      ),
    );
    const folder = this.host.folders.folderOf(state, stored);
    const agent = this.host.config.agentFor(state, stored);
    const window = this.host.models.modelOf(agent.model)?.contextWindow;
    const found =
      stored.id === 0
        ? undefined
        : await this.host.skills.conversationSkills(stored.id);
    // The sections Durable sends before the instructions, in the order the extensions add them.
    const listed = worked.profile?.agents ?? "none";
    const agents =
      offered.has(AGENT_TOOL) &&
      listed !== "none" &&
      this.env.claude?.mode.claude !== true
        ? agentsList(
            switchedOn(
              resolveAgents(
                (await this.env.agents.scan(folder)).agents,
                this.host.switches.levels("agents", state, stored),
                this.host.switches.levels("tools", state, stored),
              ),
            ).filter((def) => listed === "all" || listed.includes(def.name)),
          )
        : undefined;
    const sections = [
      ...segment(
        "folder_files",
        folderFilesSection(found?.folderFiles ?? []),
        "The folder's AGENTS.md and CLAUDE.md",
      ),
      ...segment(
        "skills",
        offered.has(READ_TOOL) && found !== undefined
          ? skillsList(
              found.skills.filter(({ name }) => !found.itself.has(name)),
              window,
            ).text
          : undefined,
        "The skills folders",
      ),
      ...segment("agents", agents, "The agents folders"),
      ...segment(
        "tools_off",
        this.env.tools.switchedOffNote(offered),
        "The tool switches",
      ),
      ...segment(
        "tools_found",
        this.env.tools.toFindNote(agent.tools),
        "Rarely used tools",
      ),
    ];
    const root =
      this.env.workstationFolder === undefined ? undefined : this.store.root();
    const project = state.projects.find((item) => item.id === projectId);
    const layers = worked.layers.flatMap((layer) => {
      const { source, ...where } = layerSource(layer, {
        root,
        project: project?.name,
        ownOperating:
          worked.profile === PROFILES.athena &&
          this.store.state.profile.operating !== undefined,
      });
      return segment(layer.level, layer.text, source, where);
    });
    const secrets = segment(
      "secrets",
      this.host.instructions.secretsNote(projectId),
      "Preferences, Secrets",
    );
    const shorter = segment(
      "secrets",
      this.env.shortenNote(),
      "Preferences, Tools",
    );
    const segments = [...sections, ...layers, ...shorter, ...secrets];
    return {
      segments,
      tools: worked.groups.flatMap((group) =>
        group.tools.map((tool) => ({
          name: tool.name,
          label: tool.label,
          group: group.name,
          enabled: tool.enabled && tool.unavailable === undefined,
          source: tool.source,
          ...given({ unavailable: tool.unavailable }),
        })),
      ),
      message: envelope(OWNER_MESSAGE, "Where are we on the release?"),
      tokens: segments.reduce((sum, item) => sum + item.tokens, 0),
    };
  }

  /** What a conversation runs with: its tools, its folder, how full its context is, and its instructions. */
  async setup(id: number): Promise<ConversationSetup> {
    const state = this.store.state;
    const stored = this.store.stored(state, id);
    const folder = this.host.folders.folderOf(state, stored);
    const agent = this.host.config.agentFor(state, stored);
    const limit = this.host.models.modelOf(agent.model)?.contextWindow;
    const scan = await (
      await this.host.channels.channel(id)
    ).stored.contextScan();
    const used = scan.used;
    const found = await this.host.skills.conversationSkills(id);
    const listing = skillsList(found?.skills ?? [], limit);
    const skillsShown = agent.tools.some((tool) => tool.name === READ_TOOL);
    const skillTokens = skillsShown ? tokens(listing.text?.length ?? 0) : 0;
    const folderTokens = tokens(
      folderFilesSection(found?.folderFiles ?? [])?.length ?? 0,
    );
    const instructionTokens = tokens(
      this.host.instructions.instructionsOf(state, stored).length,
    );
    // The prompt it was last sent, or, before its first answer, the parts it will get.
    const systemTotal = scan.systemChars
      ? tokens(scan.systemChars)
      : instructionTokens + skillTokens + folderTokens;
    const system = Math.max(
      0,
      systemTotal - instructionTokens - skillTokens - folderTokens,
    );
    // Claude Code looks for them itself, as an agent with `abilities` does.
    const searches =
      hasSearch(agent.tools) || this.env.claude?.mode.claude === true;
    const tools = tokens(
      agent.tools.reduce(
        (sum, tool) =>
          searches && tool.deferred === true
            ? sum
            : sum +
              tool.name.length +
              (tool.description?.length ?? 0) +
              JSON.stringify(tool.parameters ?? {}).length,
        0,
      ),
    );
    const messages =
      used === undefined
        ? tokens(scan.messageChars)
        : Math.max(0, used - systemTotal - tools);
    return {
      groups: this.env.tools.usable(this.host.tools.toolGroups(state, stored)),
      ...(folder === undefined ? {} : { folder }),
      context: {
        ...(used === undefined ? {} : { used }),
        ...(limit === undefined || limit <= 0 ? {} : { limit }),
        parts: {
          system,
          tools,
          messages,
          skills: skillTokens,
          instructions: instructionTokens,
          folderFiles: folderTokens,
        },
      },
      mayChange: this.host.places.given(id),
      skills: (found?.skills ?? []).map(({ dir: _dir, ...skill }) =>
        listing.dropped.includes(skill.name)
          ? { ...skill, dropped: true }
          : skill,
      ),
      agents: resolveAgents(
        (await this.env.agents.scan(folder)).agents.filter(
          (agent) => agent.status === "ok",
        ),
        this.host.switches.levels("agents", state, stored),
        this.host.switches.levels("tools", state, stored),
      ),
      folderFiles: found?.folderFiles ?? [],
      instructions: this.host.instructions.instructionsOf(state, stored),
      layers: this.host.instructions.layersOf(state, stored),
    };
  }
}

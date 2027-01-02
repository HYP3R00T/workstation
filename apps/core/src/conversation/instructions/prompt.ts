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
import { programOf } from "../../models/programs/programs.ts";
import { HostPart } from "../host/part.ts";
import type { StoredMessages } from "../messages/stored-messages.ts";
import type { RunConfig } from "../runs/run-config.ts";
import {
  profileOf,
  projectOf,
  type StoredConversation,
  type WorkspaceState,
} from "../workspace/workspace.ts";
import type { Instructions as ConversationInstructions } from "./instructions.ts";
import { layerSource, segment, tokens } from "./prompt-preview.ts";

type Agent = ReturnType<RunConfig["agentFor"]>;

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
    const { state, stored, projectId } = this.#drafted(request);
    // operating.md stands in for her profile while the parts are worked out; nothing awaits in between.
    const worked = withOperating(
      request.target === "coordinator" ? request.draft?.operating : undefined,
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
    const segments = [
      ...(await this.#extensionParts(state, stored, offered, worked.profile)),
      ...this.#layerParts(state, projectId, worked, false),
      ...segment("secrets", this.env.shortenNote(), "Preferences, Tools"),
      ...segment(
        "secrets",
        this.host.instructions.secretsNote(projectId),
        "Preferences, Secrets",
      ),
      ...this.#layerParts(state, projectId, worked, true),
    ];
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

  /** The conversation the preview is of, in a copy of the workspace that has the draft's changes. */
  #drafted(request: PromptPreviewRequest): {
    state: WorkspaceState;
    stored: StoredConversation;
    projectId: string | undefined;
  } {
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
        ...this.host.models.projectDefaults(state, section?.id),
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
    return { state, stored, projectId };
  }

  /** The sections Durable sends before the instructions, in the order the extensions add them. */
  async #extensionParts(
    state: WorkspaceState,
    stored: StoredConversation,
    offered: ReadonlySet<string>,
    profile: ReturnType<typeof profileOf>,
  ): Promise<PromptPreview["segments"]> {
    const folder = this.host.folders.folderOf(state, stored);
    const agent = this.host.config.agentFor(state, stored);
    const window = this.host.models.modelOf(agent.model)?.contextWindow;
    const found =
      stored.id === 0
        ? undefined
        : await this.host.skills.conversationSkills(stored.id);
    const listed = profile?.agents ?? "none";
    const agents =
      offered.has(AGENT_TOOL) && listed !== "none"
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
    return [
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
        this.env.tools.switchedOffNote(offered, programOf(agent.model)),
        "The tool switches",
      ),
      ...segment(
        "tools_found",
        this.env.tools.toFindNote(agent.tools),
        "Rarely used tools",
      ),
      ...segment(
        "after_summary",
        this.host.afterSummary.standing(stored.id),
        "Core's records, when older messages became a summary",
      ),
    ];
  }

  /** The instructions themselves, layer by layer: what is fixed, or how things are now. */
  #layerParts(
    state: WorkspaceState,
    projectId: string | undefined,
    {
      layers,
      profile,
    }: {
      layers: ReturnType<ConversationInstructions["layersOf"]>;
      profile: ReturnType<typeof profileOf>;
    },
    now: boolean,
  ): PromptPreview["segments"] {
    const root =
      this.env.workstationFolder === undefined ? undefined : this.store.root();
    const project = state.projects.find((item) => item.id === projectId);
    return layers.flatMap((layer) => {
      if ((layer.level === "state") !== now) return [];
      const { source, ...where } = layerSource(layer, {
        root,
        project: project?.name,
        ownOperating:
          profile === PROFILES.athena &&
          this.store.state.profile.operating !== undefined,
      });
      return segment(layer.level, layer.text, source, where);
    });
  }

  /** What a conversation runs with: its tools, its folder, how full its context is, and its instructions. */
  async setup(id: number): Promise<ConversationSetup> {
    const state = this.store.state;
    const stored = this.store.stored(state, id);
    const folder = this.host.folders.folderOf(state, stored);
    const agent = this.host.config.agentFor(state, stored);
    const program = programOf(agent.model);
    const limit = this.host.models.modelOf(agent.model)?.contextWindow;
    const scan = await (
      await this.host.channels.channel(id)
    ).stored.contextScan();
    const found = await this.host.skills.conversationSkills(id);
    const listing = skillsList(found?.skills ?? [], limit);
    const instructions = this.host.instructions.instructionsOf(state, stored);
    const folderFiles = folderFilesSection(found?.folderFiles ?? []);
    return {
      runsOn: program.id,
      ...(program.ownStep === undefined ? {} : { brings: program.name }),
      groups: this.env.tools.usable(this.host.tools.toolGroups(state, stored)),
      ...(folder === undefined ? {} : { folder }),
      context: {
        ...given({ used: scan.used }),
        ...(limit === undefined || limit <= 0 ? {} : { limit }),
        parts: this.#contextParts(agent.tools, scan, {
          skills: listing.text ?? "",
          instructions,
          folderFiles: folderFiles ?? "",
          finds: program.finds,
        }),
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
      instructions,
      layers: this.host.instructions.layersOf(state, stored),
    };
  }

  /** How much of what the model reads each part takes, in tokens. */
  #contextParts(
    tools: Agent["tools"],
    scan: Awaited<ReturnType<StoredMessages["contextScan"]>>,
    {
      finds,
      ...texts
    }: {
      skills: string;
      instructions: string;
      folderFiles: string;
      finds: boolean;
    },
  ): ConversationSetup["context"]["parts"] {
    const skillsShown = tools.some((tool) => tool.name === READ_TOOL);
    const skillTokens = skillsShown ? tokens(texts.skills.length) : 0;
    const folderTokens = tokens(texts.folderFiles.length);
    const instructionTokens = tokens(texts.instructions.length);
    // The prompt it was last sent, or, before its first answer, the parts it will get.
    const systemTotal = scan.systemChars
      ? tokens(scan.systemChars)
      : instructionTokens + skillTokens + folderTokens;
    const system = Math.max(
      0,
      systemTotal - instructionTokens - skillTokens - folderTokens,
    );
    const searches = hasSearch(tools) || finds;
    const toolTokens = tokens(
      tools.reduce(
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
      scan.used === undefined
        ? tokens(scan.messageChars)
        : Math.max(0, scan.used - systemTotal - toolTokens);
    return {
      system,
      tools: toolTokens,
      messages,
      skills: skillTokens,
      instructions: instructionTokens,
      folderFiles: folderTokens,
    };
  }
}

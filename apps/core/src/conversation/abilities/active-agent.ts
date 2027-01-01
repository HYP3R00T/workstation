// The agent a conversation has become with #name: found, merged into what the conversation runs with, and shown.
import {
  type ActiveAgent,
  type ModelRef,
  onTeam,
  type SendMessage,
} from "@workstation/protocol";
import {
  beInstructions,
  type HashCommand,
  parseHash,
} from "../../agent/agents/be.ts";
import { resolveAgents, switchedOn } from "../../agent/agents/switches.ts";
import { narrowTools, ruledOut } from "../../agent/agents/tools.ts";
import { agentDefs, agentFolder, findAgent } from "../../agent/agents/use.ts";
import {
  expandTools,
  type Profile,
  startsOf,
} from "../../agent/profiles/profiles.ts";
import { AGENT_TOOL } from "../../agent/tools/agent/tool.ts";
import { given } from "../../base/shared/given.ts";
import { WorkspaceError } from "../../base/shared/workspace-error.ts";
import {
  ALL_SERVICES,
  type Services,
  servicesOf,
} from "../../models/claude-code/connections/services.ts";
import { OTHER_STEP } from "../../models/claude-code/session/names.ts";
import { matchModel } from "../../models/providers/match-model.ts";
import { claudeAgents } from "../claude-code/claude-agents.ts";
import { HostPart } from "../host/part.ts";
import { replaced } from "../workspace/edits.ts";
import {
  folderFor,
  projectOf,
  type StoredConversation,
} from "../workspace/workspace.ts";

export class ActiveAgents extends HostPart {
  /** Who each conversation that has become an agent lists in its prompt, from that agent's file. */
  readonly activeLists = new Map<number, Profile["agents"]>();
  /** The model the file of each names, where the owner can use it. */
  readonly models = new Map<number, ModelRef>();

  /** `#name text`, or a lone `#`: stores the agent the conversation becomes, and says what the model gets instead of the text. */
  async hashCommand(
    id: number,
    message: SendMessage,
  ): Promise<{ text: string; changed: boolean; ask?: string }> {
    const command: HashCommand | undefined = parseHash(message.text);
    if (command === undefined) return { text: message.text, changed: false };
    const withImages = (message.images?.length ?? 0) > 0;
    if (command.kind === "clear") {
      if (!withImages)
        throw new WorkspaceError(
          400,
          "Nothing to send: a lone # only drops the agent.",
        );
      await this.setActiveAgent(id, { agent: null });
      return { text: "", changed: true };
    }
    const found = findAgent(await agentDefs.lookup(id), command.name);
    if ("error" in found)
      throw new WorkspaceError(404, `No agent is called ${command.name}.`);
    if (found.agent.mode === "ask") {
      const state = this.store.state;
      const stored = this.store.stored(state, id);
      if (
        !this.host.tools
          .toolsFor(state, stored)
          .some((tool) => tool.name === AGENT_TOOL)
      )
        throw new WorkspaceError(
          409,
          `${command.name} runs as a child agent, and the agent tool is switched off here.`,
        );
      if (command.rest === "" && !withImages)
        throw new WorkspaceError(
          400,
          `Say what ${command.name} should do after #${command.name}.`,
        );
      if (this.host.models.onClaude(state, stored)) {
        const why = (await claudeAgents(this.host, id)).unable[command.name];
        if (why !== undefined)
          throw new WorkspaceError(409, `${command.name} cannot run: ${why}`);
      }
      return { text: command.rest, changed: true, ask: command.name };
    }
    if (command.rest === "" && !withImages)
      throw new WorkspaceError(
        400,
        `Write your message after #${command.name}; to switch without one, use the agent control.`,
      );
    await this.setActiveAgent(id, { agent: command.name });
    return { text: command.rest, changed: true };
  }

  /** The file of the agent a conversation is, where it is found and switched on. */
  async #defOf(stored: StoredConversation) {
    const state = this.store.state;
    const scan = await this.env.agents.scan(folderFor(state, stored));
    return switchedOn(
      resolveAgents(
        scan.agents,
        this.host.switches.levels("agents", state, stored),
        this.host.switches.levels("tools", state, stored),
      ),
    ).find((agent) => agent.name === stored.agent);
  }

  /** Reads which model the agent a conversation is has, which says what program answers and so what tools it gets. */
  async readModel(stored: StoredConversation): Promise<void> {
    await this.#activeModel(
      stored,
      stored.agent === undefined ? undefined : await this.#defOf(stored),
    );
  }

  async #activeModel(
    stored: StoredConversation,
    def: { model?: string | undefined } | undefined,
  ): Promise<{ model?: ModelRef; missing: boolean }> {
    const named = def?.model?.trim();
    const wants = named !== undefined && named !== "" && named !== "inherit";
    const found = wants
      ? matchModel(
          named,
          await this.env.models.getAvailable().catch(() => []),
          this.host.models.modelFor(this.store.state, stored),
        )
      : undefined;
    if (found === undefined) {
      this.models.delete(stored.id);
      return { missing: wants };
    }
    const model = { provider: found.provider, modelId: found.id };
    this.models.set(stored.id, model);
    return { model, missing: false };
  }

  /**
   * What the conversation's active agent is here: the agent if it is found and switched on, the model its file names
   * when the owner can use it, and the tools it lists that this conversation cannot give it.
   */
  async #activeFor(stored: StoredConversation): Promise<
    | {
        services: Services;
        def: ReturnType<typeof resolveAgents>[number];
        model: ModelRef | undefined;
        modelMissing: boolean;
        tools: ReturnType<typeof narrowTools<{ name: string }>>;
      }
    | undefined
  > {
    if (stored.agent === undefined) {
      this.activeLists.delete(stored.id);
      return undefined;
    }
    const state = this.store.state;
    const def = await this.#defOf(stored);
    const { model, missing } = await this.#activeModel(stored, def);
    if (def === undefined) return undefined;
    // What is in its own folder is its own, so its list need not name it.
    // Told by the tool itself: a file there may bear the name of another tool, and then it is not that one. Nor is
    // the folder that of a project's agent with the same name.
    const itsFolder = new Set<unknown>(
      this.env.tools.groups.flatMap((group) =>
        group.agent === def.name ? group.registrations : [],
      ),
    );
    const isIt = agentFolder(def) !== undefined;
    const here = this.host.tools
      .toolsFor(state, stored)
      .filter((tool) => isIt || !itsFolder.has(tool));
    // Its tools, as a profile's: only those it lists, never those it rules out, and those it switches on are on
    // (where they can run here) whatever the conversation's switches say.
    const has = (name: string) => this.env.tools.has(name);
    const services = this.#servicesFor(stored, def);
    const claude = this.host.models.onClaude(state, stored);
    // A service's tool that its file names runs as a step of Claude Code's own.
    const theirs = claude ? (services.only ?? []) : [];
    const narrowed = narrowTools(
      def.tools === undefined || theirs.length === 0
        ? def.tools
        : [
            ...def.tools.filter((name) => !theirs.includes(name.trim())),
            OTHER_STEP,
          ],
      here,
      has,
    );
    const never = ruledOut(def.disallowedTools, this.env.tools.groupTools);
    const wanted = expandTools(def.on, this.env.tools.groupTools);
    const added =
      wanted.size === 0
        ? []
        : this.env.tools
            .enabled(
              {
                conversation: Object.fromEntries(
                  [...wanted].map((name) => [name, true]),
                ),
                projectId: projectOf(state, stored).project?.id,
                agent: def.name,
              },
              folderFor(state, stored) !== undefined,
            )
            .filter(
              (tool) =>
                wanted.has(tool.name) &&
                (isIt || !itsFolder.has(tool)) &&
                !narrowed.tools.some((have) => have.name === tool.name),
            );
    this.activeLists.set(stored.id, startsOf(def.agents));
    return {
      services,
      def,
      model,
      modelMissing: missing,
      tools: {
        ...narrowed,
        tools: [
          ...narrowed.tools,
          ...here.filter(
            (tool) => itsFolder.has(tool) && !narrowed.tools.includes(tool),
          ),
          ...added,
        ].filter((tool) => !never.has(tool.name)),
      },
    };
  }

  /** Whether it works for Athena, and so unwatched. */
  #unwatched(stored: StoredConversation): boolean {
    return onTeam(stored, this.store.coordinatorId);
  }

  /** An agent that works for Athena is unwatched, so it gets only what its file names, also where that lists no tools or is missing. */
  #servicesFor(
    stored: StoredConversation,
    def: Parameters<typeof servicesOf>[0] = {},
  ): Services {
    const said = servicesOf(def, (name) => this.env.tools.has(name));
    return this.#unwatched(stored) ? { only: [], ...said } : said;
  }

  /** `base` (what a conversation runs with) with its active agent merged in: instructions added, model replaced, tools narrowed. */
  async withActiveAgent<
    T extends {
      model: ModelRef;
      thinkingLevel: string;
      instructions: string;
      tools: { name: string }[];
    },
  >(stored: StoredConversation, base: T): Promise<T> {
    const active = await this.#activeFor(stored);
    // It works by itself: without its file nothing says how far it may go, so it gets nothing.
    if (active === undefined)
      return this.#unwatched(stored)
        ? {
            ...base,
            instructions: `${base.instructions}\n\nThe file of the agent you are, ${stored.agent}, is missing, broken or switched off. You have no tools until that is put right. Say so in one sentence, and do nothing else.`,
            tools: [],
          }
        : base;
    const skills = await this.host.skills.textsOf(stored.id, active.def.skills);
    const model = active.model ?? base.model;
    return {
      ...base,
      instructions: beInstructions(base.instructions, active.def, skills),
      tools: active.tools.tools as T["tools"],
      ...(active.model === undefined
        ? {}
        : {
            model,
            thinkingLevel: this.host.models.thinking(
              model,
              stored.thinkingLevel ??
                this.host.models.defaults(this.store.state).thinkingLevel,
            ).level,
          }),
    };
  }

  /** What a conversation may use of the services Claude Code is connected to: all, unless its agent's file says less. */
  async services(id: number): Promise<Services> {
    const stored = this.store.find(id);
    if (stored?.agent === undefined)
      return stored?.file === undefined
        ? ALL_SERVICES
        : servicesOf(stored.file, (name) => this.env.tools.has(name));
    const active = await this.#activeFor(stored);
    return active?.services ?? this.#servicesFor(stored);
  }

  /** The names of the tools a conversation has as the agent it is, which its helpers get no more than; undefined for one that is none. */
  async toolNames(id: number): Promise<string[] | undefined> {
    const stored = this.store.find(id);
    if (stored?.agent === undefined) return undefined;
    const active = await this.#activeFor(stored);
    if (active !== undefined) return active.tools.tools.map(({ name }) => name);
    return this.#unwatched(stored) ? [] : undefined;
  }

  /** The agent a conversation is, as the header shows it; undefined when it is itself. */
  async activeAgent(id: number): Promise<ActiveAgent | undefined> {
    const stored = this.store.stored(this.store.state, id);
    if (stored.agent === undefined) return undefined;
    const active = await this.#activeFor(stored);
    if (active === undefined)
      return {
        name: stored.agent,
        description: "",
        mode: "be",
        toolProblems: [],
        missing: true,
      };
    const { def } = active;
    return {
      name: def.name,
      description: def.description,
      mode: def.mode ?? "be",
      ...given({
        avatar: def.avatar,
        color: def.color,
        tone: def.tone,
        skills: def.skills,
        model: def.model,
      }),
      ...(active.modelMissing ? { modelMissing: true } : {}),
      toolProblems: active.tools.problems,
    };
  }

  /** Makes a conversation the named agent, or with `null` itself again. */
  async setActiveAgent(
    id: number,
    input: { agent: string | null },
  ): Promise<ActiveAgent | undefined> {
    if (input.agent !== null) {
      const found = findAgent(await agentDefs.lookup(id), input.agent);
      if ("error" in found)
        throw new WorkspaceError(404, `No agent is called ${input.agent}.`);
      if (found.agent.mode === "ask")
        throw new WorkspaceError(
          400,
          `${input.agent} runs as a subagent: write what it should do after #${input.agent}.`,
        );
    }
    await this.store.update(async (state) => {
      const { agent: _agent, ...rest } = this.store.stored(state, id);
      const conversation: StoredConversation =
        input.agent === null ? rest : { ...rest, agent: input.agent };
      return {
        ...state,
        conversations: replaced(state.conversations, id, conversation),
      };
    });
    return this.activeAgent(id);
  }
}

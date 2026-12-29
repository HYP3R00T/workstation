// The agent a conversation has become with #name: found, merged into what the conversation runs with, and shown.
import type { ActiveAgent, ModelRef, SendMessage } from "@workstation/protocol";
import {
  beInstructions,
  type HashCommand,
  parseHash,
} from "../../agent/agents/be.ts";
import { resolveAgents, switchedOn } from "../../agent/agents/switches.ts";
import { narrowTools, ruledOut } from "../../agent/agents/tools.ts";
import { agentDefs, findAgent } from "../../agent/agents/use.ts";
import {
  expandTools,
  type Profile,
  startsOf,
} from "../../agent/profiles/profiles.ts";
import { AGENT_TOOL } from "../../agent/tools/agent/tool.ts";
import { given } from "../../base/shared/given.ts";
import { WorkspaceError } from "../../base/shared/workspace-error.ts";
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
      if (this.env.claude?.mode.claude === true) {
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

  /**
   * What the conversation's active agent is here: the agent if it is found and switched on, the model its file names
   * when the owner can use it, and the tools it lists that this conversation cannot give it.
   */
  async #activeFor(stored: StoredConversation): Promise<
    | {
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
    const scan = await this.env.agents.scan(folderFor(state, stored));
    const def = switchedOn(
      resolveAgents(
        scan.agents,
        this.host.switches.levels("agents", state, stored),
        this.host.switches.levels("tools", state, stored),
      ),
    ).find((agent) => agent.name === stored.agent);
    if (def === undefined) return undefined;
    let model: ModelRef | undefined;
    const named = def.model?.trim();
    const wants = named !== undefined && named !== "" && named !== "inherit";
    if (wants) {
      const available = await this.env.models.getAvailable().catch(() => []);
      const found = matchModel(named, available);
      if (found !== undefined)
        model = { provider: found.provider, modelId: found.id };
    }
    // Its tools, as a profile's: only those it lists, never those it rules out, and those it switches on are on
    // (where they can run here) whatever the conversation's switches say.
    const here = this.host.tools.toolsFor(state, stored);
    const narrowed = narrowTools(def.tools, here, (name) =>
      this.env.tools.has(name),
    );
    // What is in its own folder is its own, so its list need not name it.
    const own = new Set(
      this.env.tools.groups.flatMap((group) =>
        group.agent === def.name ? group.tools.map(({ name }) => name) : [],
      ),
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
                !narrowed.tools.some((have) => have.name === tool.name),
            );
    this.activeLists.set(stored.id, startsOf(def.agents));
    return {
      def,
      model,
      modelMissing: wants && model === undefined,
      tools: {
        ...narrowed,
        tools: [
          ...narrowed.tools,
          ...here.filter(
            (tool) => own.has(tool.name) && !narrowed.tools.includes(tool),
          ),
          ...added,
        ].filter((tool) => !never.has(tool.name)),
      },
    };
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
    if (active === undefined) return base;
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

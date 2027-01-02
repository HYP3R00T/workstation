// Models and thinking levels: the defaults for new conversations, and each conversation's own.
import type {
  ConversationInfo,
  ModelOptions,
  ModelRef,
  StartsWith,
} from "@workstation/protocol";
import { given } from "../../base/shared/given.ts";
import { WorkspaceError } from "../../base/shared/workspace-error.ts";
import {
  clampThinkingLevel,
  getSupportedThinkingLevels,
  type ModelThinkingLevel,
} from "../../models/engine/ai.ts";
import type { Program } from "../../models/programs/program.ts";
import { programOf } from "../../models/programs/programs.ts";
import {
  controlsFor,
  type ModelOptionValues,
} from "../../models/providers/provider-options.ts";
import { HostPart } from "../host/part.ts";
import { replaced } from "../workspace/edits.ts";
import {
  projectOf,
  type StoredConversation,
  type WorkspaceState,
} from "../workspace/workspace.ts";

export class ModelChoices extends HostPart {
  /**
   * Whether the owner picked a model or a level for the next conversation since the last one started: that pick wins
   * over Preferences' default until a conversation starts with it.
   */
  picked: { model: boolean; thinking: boolean } = {
    model: false,
    thinking: false,
  };

  /** The model new conversations start with. */
  async model(): Promise<ModelRef | undefined> {
    return this.defaults(this.store.state).model;
  }

  async setModel(model: ModelRef): Promise<void> {
    this.picked.model = true;
    await this.store.update(async (state) => ({ ...state, model }));
  }

  /** The Fast switch and the answer length new conversations start with. */
  modelOptions(): ModelOptionValues {
    return this.store.state.modelOptions ?? {};
  }

  async setModelOptions(change: ModelOptions): Promise<void> {
    await this.store.update(async (state) => {
      const next: ModelOptionValues = { ...state.modelOptions };
      if (change.fast === true) next.fast = true;
      else if (change.fast !== undefined) delete next.fast;
      if (change.answerLength === null) delete next.answerLength;
      else if (change.answerLength !== undefined)
        next.answerLength = change.answerLength;
      return {
        ...state,
        modelOptions: Object.keys(next).length === 0 ? undefined : next,
      };
    });
  }

  /** A conversation's provider controls, for the request hook; undefined for one Core does not know. */
  providerOptionsOf(id: number): ModelOptionValues | undefined {
    const stored = this.store.find(id);
    if (stored === undefined) return undefined;
    return {
      ...(stored.fast === true ? { fast: true } : {}),
      ...given({ answerLength: stored.answerLength }),
    };
  }

  /** The thinking level new conversations start with. */
  async thinkingLevel(): Promise<string> {
    return this.defaults(this.store.state).thinkingLevel;
  }

  async setThinkingLevel(level: ModelThinkingLevel): Promise<void> {
    this.picked.thinking = true;
    await this.store.update(async (state) => ({
      ...state,
      thinkingLevel: level,
    }));
  }

  /** What a new conversation starts with: the defaults as they are now. */
  defaults(state: WorkspaceState): { model: ModelRef; thinkingLevel: string } {
    const chosen = this.env.newConversation();
    const ref = chosen.model.trim();
    const slash = ref.indexOf("/");
    const set =
      !this.picked.model &&
      slash > 0 &&
      this.env.models.getModel(ref.slice(0, slash), ref.slice(slash + 1)) !==
        undefined
        ? { provider: ref.slice(0, slash), modelId: ref.slice(slash + 1) }
        : undefined;
    const model = set ?? state.model ?? this.env.defaultModel;
    return {
      model,
      thinkingLevel: this.#asShown(
        model,
        !this.picked.thinking &&
          chosen.thinking !== "last" &&
          chosen.thinking !== ""
          ? chosen.thinking
          : (state.thinkingLevel ?? "medium"),
      ),
    };
  }

  /** The level a model really has for one, which is what the owner sees: another model goes on from that. */
  #asShown(model: ModelRef, level: string): string {
    const { level: real, levels } = this.thinking(model, level);
    return levels.length > 1 ? real : level;
  }

  /** The model chosen for a conversation: its own, else the default. */
  modelFor(
    state: WorkspaceState,
    { model }: { model?: ModelRef | undefined },
  ): ModelRef {
    return model ?? this.defaults(state).model;
  }

  /** The model that answers in a conversation: the one the file of the agent it is names, else the one chosen for it. */
  answering(state: WorkspaceState, stored: StoredConversation): ModelRef {
    return (
      (stored.agent === undefined
        ? undefined
        : this.host.activeAgent.models.get(stored.id)) ??
      this.modelFor(state, stored)
    );
  }

  /** The program that answers in a conversation. */
  program(
    state: WorkspaceState,
    stored: StoredConversation | undefined,
  ): Program {
    return programOf(stored && this.answering(state, stored));
  }

  /** What a new conversation in a section's project starts with, where the project sets its own. */
  projectDefaults(
    state: WorkspaceState,
    sectionId: string | undefined,
  ): { model?: ModelRef; thinkingLevel?: string } {
    const { project } = projectOf(state, {
      sectionId,
    } as StoredConversation);
    return {
      ...given({
        model: project?.model,
        thinkingLevel: project?.thinkingLevel,
      }),
    };
  }

  /** What a new conversation in a section starts with: what the owner just picked for it, its project's, the default. */
  startsWith(
    state: WorkspaceState,
    sectionId: string | undefined,
  ): { model: ModelRef; thinkingLevel: string } {
    const defaults = this.defaults(state);
    const project = this.projectDefaults(state, sectionId);
    return {
      model: (this.picked.model ? undefined : project.model) ?? defaults.model,
      thinkingLevel:
        (this.picked.thinking ? undefined : project.thinkingLevel) ??
        defaults.thinkingLevel,
    };
  }

  /** The same for the page, for each project that sets its own. */
  startsShown(state: WorkspaceState): { starts?: Record<string, StartsWith> } {
    const own = state.projects.filter(
      ({ model, thinkingLevel }) =>
        model !== undefined || thinkingLevel !== undefined,
    );
    if (own.length === 0) return {};
    const shown = ({ id }: { id: string }): StartsWith => {
      const section = state.sections.find((item) => item.projectId === id);
      const { model, thinkingLevel } = this.startsWith(state, section?.id);
      const { level, levels } = this.thinking(model, thinkingLevel);
      return {
        model,
        thinkingLevel: level,
        thinkingLevels: levels,
        controls: controlsFor(this.modelOf(model)),
      };
    };
    return {
      starts: Object.fromEntries(own.map((item) => [item.id, shown(item)])),
    };
  }

  /** A model's thinking levels, and `level` clamped to them. */
  thinking(
    ref: ModelRef,
    level: string,
  ): { level: ModelThinkingLevel; levels: ModelThinkingLevel[] } {
    const model = this.modelOf(ref);
    if (model === undefined) return { level: "off", levels: ["off"] };
    return {
      level: clampThinkingLevel(model, level as ModelThinkingLevel),
      levels: getSupportedThinkingLevels(model),
    };
  }

  modelOf(ref: ModelRef) {
    return this.env.models.getModel(ref.provider, ref.modelId);
  }

  /** Changes one conversation's model, keeping its thinking level one the new model supports. */
  setConversationModel(id: number, model: ModelRef): Promise<ConversationInfo> {
    return this.store.change(async (state) => {
      const current = this.store.stored(state, id);
      const conversation: StoredConversation = {
        ...current,
        model,
        thinkingLevel: this.thinking(
          model,
          this.#asShown(
            this.modelFor(state, current),
            current.thinkingLevel ?? this.defaults(state).thinkingLevel,
          ),
        ).level,
      };
      const next = {
        ...state,
        conversations: replaced(state.conversations, id, conversation),
      };
      this.env.log.info(
        `conversation ${id} model set to ${model.provider}/${model.modelId}`,
      );
      return {
        state: next,
        result: this.host.conversations.info(next, conversation),
      };
    });
  }

  /** Chooses the account that answers in a conversation from now on; null follows the one in use again. */
  setAccount(
    state: WorkspaceState,
    conversation: StoredConversation,
    account: string | null,
  ): void {
    const { provider } = this.modelFor(state, conversation);
    const { [provider]: _before, ...others } = conversation.accounts ?? {};
    if (account !== null && !this.env.claude?.plans?.has(provider, account))
      throw new WorkspaceError(404, "No such account.");
    const accounts =
      account === null ? others : { ...others, [provider]: account };
    if (Object.keys(accounts).length === 0) delete conversation.accounts;
    else conversation.accounts = accounts;
  }

  /** Changes one conversation's thinking level, one its model supports. */
  setConversationThinking(
    id: number,
    level: string,
  ): Promise<ConversationInfo> {
    return this.store.change(async (state) => {
      const current = this.store.stored(state, id);
      const { levels } = this.thinking(this.modelFor(state, current), "off");
      if (!levels.includes(level as ModelThinkingLevel))
        throw new WorkspaceError(
          400,
          `This model's thinking levels are ${levels.join(", ")}.`,
        );
      const conversation = { ...current, thinkingLevel: level };
      const next = {
        ...state,
        conversations: replaced(state.conversations, id, conversation),
      };
      return {
        state: next,
        result: this.host.conversations.info(next, conversation),
      };
    });
  }

  /**
   * A real provider is connected and new conversations no longer start on the built-in model: conversations and
   * projects still set to it move to the default model, so the built-in one answers nowhere once a sign-in exists.
   */
  leaveBuiltin(): Promise<number> {
    return this.store.change(async (state) => {
      const builtin = this.env.defaultModel;
      const same = (ref: ModelRef | undefined) =>
        ref?.provider === builtin.provider && ref.modelId === builtin.modelId;
      const defaults = this.defaults(state);
      const moving = state.conversations.filter((item) => same(item.model));
      const projects = state.projects.filter((item) => same(item.model));
      if (
        same(defaults.model) ||
        (moving.length === 0 && projects.length === 0)
      )
        return { state, result: 0 };
      const level = this.thinking(defaults.model, defaults.thinkingLevel).level;
      const answerLength = state.modelOptions?.answerLength;
      this.env.log.info(
        `${moving.length} conversation(s) moved off the built-in model to ${defaults.model.provider}/${defaults.model.modelId}`,
      );
      return {
        state: {
          ...state,
          conversations: state.conversations.map((item) =>
            same(item.model)
              ? {
                  ...item,
                  model: defaults.model,
                  thinkingLevel: level,
                  ...(answerLength === undefined ? {} : { answerLength }),
                }
              : item,
          ),
          projects: state.projects.map((item) => {
            if (!same(item.model)) return item;
            const { model: _model, thinkingLevel: _level, ...rest } = item;
            return rest;
          }),
        },
        result: moving.length,
      };
    });
  }

  /** A provider was disconnected: conversations that used it go back to the built-in model. */
  forgetProvider(providerId: string): Promise<void> {
    return this.store.update(async (state) => {
      if (
        !state.conversations.some((item) => item.model?.provider === providerId)
      )
        return state;
      return {
        ...state,
        conversations: state.conversations.map((item) =>
          item.model?.provider === providerId
            ? { ...item, model: this.env.defaultModel, thinkingLevel: "off" }
            : item,
        ),
      };
    });
  }
}

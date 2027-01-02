// Conversations: made, renamed, moved, archived, forked and deleted, and how the lists show one.
import {
  type ConversationInfo,
  type CreateConversation,
  type ForkConversation,
  OWNER_MESSAGE,
  type Provenance,
  type RunOverrides,
  type SendMessage,
  type UpdateConversation,
} from "@workstation/protocol";
import { given } from "../../base/shared/given.ts";
import { inBackground } from "../../base/shared/in-background.ts";
import { WorkspaceError } from "../../base/shared/workspace-error.ts";
import type { ConversationId, EntryId } from "../../models/engine/durable.ts";
import { USER_ENTRY, type UserEntryData } from "../../models/engine/mapping.ts";
import { controlsFor } from "../../models/providers/provider-options.ts";
import { context, HostPart } from "../host/part.ts";
import { HookRefusal } from "../messages/messages.ts";
import { fromStudio } from "../workers/studio-work.ts";
import { replaced, setInstructions } from "./edits.ts";
import {
  projectOf,
  type StoredConversation,
  titleFrom,
  titleOf,
  type WorkspaceState,
} from "./workspace.ts";
import {
  makeConversationFolder,
  removeConversationFolder,
} from "./workstation-folder.ts";

export class Conversations extends HostPart {
  /** The end of the last one that was deleted: only then is its folder free to go. */
  #over: Promise<unknown> = Promise.resolve();

  /**
   * A new conversation in a section, working in its project's folder, or on its own. With a message, that message is
   * sent as its first, from `from`, and titles it.
   */
  async createConversation(
    input: CreateConversation,
    from: Provenance,
  ): Promise<ConversationInfo> {
    const created = await this.#create(input, fromStudio(from));
    if (input.message === undefined) return created;
    await this.#sendFirst(created.id, input.message, from, true);
    return this.info(
      this.store.state,
      this.store.stored(this.store.state, created.id),
    );
  }

  /** Sends a new conversation's first message; when a hook holds it back, there is no conversation. */
  async #sendFirst(
    id: number,
    message: SendMessage,
    from: Provenance,
    ownFolder: boolean,
  ): Promise<void> {
    try {
      await this.host.messages.send(id, message, from);
    } catch (error) {
      if (error instanceof HookRefusal)
        await this.deleteConversation(id, ownFolder);
      throw error;
    }
  }

  /** A conversation the owner put away or deleted has ended, for the hooks that run then. */
  #ended(stored: StoredConversation): void {
    this.host.commands.stopAll(stored.id);
    // Nothing was ever sent in it.
    if (stored.updatedAt === stored.createdAt) return;
    inBackground(
      this.host.hooks.run("conversation-end", stored.id, {}),
      this.env.log,
      `run the hooks for the end of conversation ${stored.id}`,
    );
  }

  #create(
    input: CreateConversation,
    ofStudio: boolean,
  ): Promise<ConversationInfo> {
    return this.store.change(async (state) => {
      if (input.sectionId !== undefined)
        this.store.section(state, input.sectionId);
      const now = Date.now();
      const draft: StoredConversation = {
        id: 0,
        ...given({ sectionId: input.sectionId }),
        title: input.title ?? "New conversation",
        titled: input.title !== undefined,
        createdAt: now,
        updatedAt: now,
        ...(ofStudio ? { ofStudio: {} } : {}),
        ...this.host.models.startsWith(state, input.sectionId),
        ...(state.modelOptions?.fast === true ? { fast: true } : {}),
        ...given({ answerLength: state.modelOptions?.answerLength }),
        // It starts as the agent its project names, or else the machine's: a starting point the owner can change
        // with #name between messages.
        ...(() => {
          const startAs =
            projectOf(state, {
              sectionId: input.sectionId,
            } as StoredConversation).project?.startAs ?? state.startAs;
          return startAs === undefined || startAs === "none"
            ? {}
            : { agent: startAs };
        })(),
      };
      const conversation = await this.createFor(state, draft);
      const stored: StoredConversation = { ...draft, id: conversation.id };
      // Outside every project, a conversation gets a folder of its own under the Workstation folder.
      if (
        input.sectionId === undefined &&
        this.env.workstationFolder !== undefined
      ) {
        const title =
          input.title ??
          (input.message?.text ? titleFrom(input.message.text) : "");
        try {
          stored.folder = await makeConversationFolder(
            this.store.root(),
            title,
            conversation.id,
          );
        } catch (error) {
          this.env.log.warn(
            `could not make conversation ${conversation.id}'s folder`,
            {
              error: String(error),
            },
          );
        }
      }
      this.env.log.info(`created conversation ${conversation.id}`);
      // The next new conversation starts from Preferences' default again.
      this.host.models.picked = { model: false, thinking: false };
      const next = {
        ...state,
        conversations: [...state.conversations, stored],
      };
      return { state: next, result: this.info(next, stored) };
    });
  }

  /** A conversation in the store that runs with what `draft` gives it. */
  createFor(state: WorkspaceState, draft: StoredConversation) {
    return this.env.harness.createConversation(
      {
        ownership: { kind: "ownerless" },
        agent: this.host.config.agentFor(state, draft),
      },
      context,
    );
  }

  updateConversation(
    id: number,
    patch: UpdateConversation,
  ): Promise<ConversationInfo> {
    return this.store.change(async (state) => {
      const conversation = { ...this.store.stored(state, id) };
      if (patch.title !== undefined) {
        conversation.title = patch.title;
        conversation.titled = true;
      }
      setInstructions(conversation, patch.instructions);
      if (patch.pinned !== undefined) {
        if (patch.pinned) conversation.pinned = true;
        else delete conversation.pinned;
      }
      if (patch.fast !== undefined) {
        if (patch.fast) conversation.fast = true;
        else delete conversation.fast;
      }
      if (patch.answerLength === null) delete conversation.answerLength;
      else if (patch.answerLength !== undefined)
        conversation.answerLength = patch.answerLength;
      if (patch.account !== undefined)
        this.host.models.setAccount(state, conversation, patch.account);
      if (patch.archived === true) {
        if (
          id === this.store.coordinatorId ||
          conversation.coordinatorOf !== undefined
        )
          throw new WorkspaceError(409, "A coordinator cannot be archived.");
        if (this.host.runs.busy.has(id))
          throw new WorkspaceError(
            409,
            "It is answering now. Stop it or wait for it to finish, then archive it.",
          );
        if (conversation.archived !== true) this.#ended(conversation);
        // Its schedule would bring an agent back that was put away.
        this.store.afterPublish.push(() => this.host.team.rests(id));
        conversation.archived = true;
        conversation.archivedAt = Date.now();
      } else if (patch.archived === false) {
        delete conversation.archived;
        delete conversation.archivedAt;
      }
      if (patch.sectionId !== undefined) {
        if (id === this.store.coordinatorId)
          throw new WorkspaceError(
            409,
            "The coordinator sits above projects and cannot move into one.",
          );
        if (patch.sectionId === null) delete conversation.sectionId;
        else {
          this.store.section(state, patch.sectionId);
          conversation.sectionId = patch.sectionId;
        }
      }
      const next = {
        ...state,
        conversations: replaced(state.conversations, id, conversation),
      };
      return { state: next, result: this.info(next, conversation) };
    });
  }

  /**
   * Deletes the conversations archived more than `days` days ago (0: never). One archived before archive times were
   * kept counts from now. Returns the ids deleted.
   */
  async deleteExpiredArchives(
    days: number,
    now = Date.now(),
  ): Promise<number[]> {
    if (!(days > 0)) return [];
    const cutoff = now - days * 24 * 60 * 60 * 1000;
    const expired = this.store.state.conversations
      .filter(
        (item) =>
          item.archived === true &&
          item.archivedAt !== undefined &&
          item.archivedAt <= cutoff &&
          item.id !== this.store.coordinatorId,
      )
      .map((item) => item.id);
    // Older archives have no time yet: they start counting now.
    if (
      this.store.state.conversations.some(
        (item) => item.archived === true && item.archivedAt === undefined,
      )
    )
      await this.store.update(async (state) => ({
        ...state,
        conversations: state.conversations.map((item) =>
          item.archived === true && item.archivedAt === undefined
            ? { ...item, archivedAt: now }
            : item,
        ),
      }));
    const deleted: number[] = [];
    for (const id of expired) {
      try {
        await this.deleteConversation(id);
        deleted.push(id);
      } catch (error) {
        this.env.log.warn(`could not delete archived conversation ${id}`, {
          error: String(error),
        });
      }
    }
    return deleted;
  }

  /** Deletes a conversation; with `files`, its own folder under the Workstation folder too (the owner was asked). */
  deleteConversation(id: number, files = false): Promise<void> {
    return this.store.update(async (state) => {
      const stored = this.store.stored(state, id);
      if (id === this.store.coordinatorId)
        throw new WorkspaceError(409, "The coordinator cannot be deleted.");
      if (stored.archived !== true) this.#ended(stored);
      await this.retire([id]);
      const folder = stored.folder;
      if (files && folder !== undefined) {
        const root = this.store.root();
        this.store.afterPublish.push(() => {
          void this.#over
            .then(() => removeConversationFolder(root, folder))
            .catch(() => false);
        });
      }
      this.host.changes.forget(id);
      this.host.afterSummary.forget(id);
      this.host.folderRules.forget(id);
      this.host.instructions.states.delete(id);
      this.store.afterPublish.push(() => this.host.answers.know());
      this.env.log.info(`deleted conversation ${id}`);
      return {
        ...state,
        conversations: state.conversations.filter((item) => item.id !== id),
      };
    });
  }

  /**
   * Stops deleted conversations and disconnects their viewers. Durable cannot remove a transcript from its store, so
   * the entries stay in the database file, out of every list.
   */
  async retire(ids: readonly number[]): Promise<void> {
    for (const id of ids) {
      const conversation = await this.env.harness.conversation(
        id as ConversationId,
        context,
      );
      // Not awaited here: a worker that is just reporting waits for this very change of the workspace to be over.
      if (conversation !== undefined)
        this.store.afterPublish.push(() => {
          this.#over = conversation
            .abort(context, { background: true })
            .catch((error) =>
              this.env.log.warn(`could not stop conversation ${id}`, { error }),
            );
        });
      const channel = await this.host.channels.open
        .get(id)
        ?.catch(() => undefined);
      this.host.channels.open.delete(id);
      if (channel !== undefined)
        this.store.afterPublish.push(() => {
          channel.gone();
          inBackground(
            channel.close(),
            this.env.log,
            `close conversation ${id}`,
          );
        });
    }
  }

  /**
   * A new conversation beside this one with its messages up to item `at`. With a message, it edits user message `at`:
   * the fork stops just before it, and the new text is sent there instead.
   */
  async fork(
    id: number,
    input: ForkConversation,
    from = OWNER_MESSAGE,
  ): Promise<ConversationInfo> {
    // Coordinators only delegate and can be cleared: nothing sensible could open a fork of one.
    if (
      id === this.store.coordinatorId ||
      this.store.find(id)?.coordinatorOf !== undefined
    )
      throw new WorkspaceError(
        409,
        "A coordinator's messages cannot be edited or forked. Clear it to start over.",
      );
    const channel = await this.host.channels.channel(id);
    const source = channel.conversation;
    const found =
      input.at === undefined
        ? await source.entries({ order: "descending" }, 1, undefined, context)
        : await source.entries(
            {
              minEntryId: input.at as EntryId,
              maxEntryId: input.at as EntryId,
            },
            1,
            undefined,
            context,
          );
    const entry = found.items[0];
    if (entry === undefined && input.side === true && input.at === undefined)
      throw new WorkspaceError(
        409,
        "Nothing has been said here yet: start a new conversation instead.",
      );
    if (entry === undefined)
      throw new WorkspaceError(404, "No such message in this conversation.");
    let at: EntryId | undefined = entry.id;
    if (input.message !== undefined) {
      // Messages an agent, a schedule or Core sent are kept as they were; only the owner's own are edited.
      const from = (entry.data as UserEntryData | undefined)?.from;
      if (
        entry.kind !== USER_ENTRY ||
        (from !== undefined && from.trust !== "owner")
      )
        throw new WorkspaceError(400, "Only your own messages can be edited.");
      const earlier = await source.entries(
        { maxEntryId: (entry.id - 1) as EntryId, order: "descending" },
        1,
        undefined,
        context,
      );
      at = earlier.items[0]?.id;
    }
    const created = await this.store.change(async (state) => {
      const parent = this.store.stored(state, id);
      const conversation =
        at === undefined
          ? await this.env.harness.createConversation(
              {
                ownership: { kind: "ownerless" },
                agent: this.host.config.agentFor(state, parent),
              },
              context,
            )
          : await source.fork(
              at,
              { ownership: { kind: "ownerless" } },
              context,
            );
      const now = Date.now();
      const { sideOf: _sideOf, ofStudio: _ofStudio, ...rest } = parent;
      const stored: StoredConversation = {
        ...rest,
        id: conversation.id,
        title:
          input.side === true
            ? `Side: ${parent.title}`
            : `${parent.title} (${input.message === undefined ? "fork" : "edit"})`,
        titled: true,
        createdAt: now,
        updatedAt: now,
        ...(input.side === true ? { sideOf: id } : {}),
      };
      this.env.log.info(
        `forked conversation ${id} at entry ${at ?? "start"} into ${conversation.id}`,
      );
      const next = {
        ...state,
        conversations: [...state.conversations, stored],
      };
      return { state: next, result: this.info(next, stored) };
    });
    if (input.message === undefined) return created;
    // Only the owner edits a message, from the transcript.
    // A fork works in the folder of the conversation it came from: that one stays.
    await this.#sendFirst(created.id, input.message, from, false);
    return this.info(
      this.store.state,
      this.store.stored(this.store.state, created.id),
    );
  }

  /** Sets this conversation's own turn limit and compaction choice; `null` follows the defaults again. */
  setRun(id: number, overrides: RunOverrides): Promise<ConversationInfo> {
    return this.store.change(async (state) => {
      const conversation = { ...this.store.stored(state, id) };
      if (overrides.maxTurns === null) delete conversation.maxTurns;
      else if (overrides.maxTurns !== undefined)
        conversation.maxTurns = overrides.maxTurns;
      if (overrides.autoCompaction === null) delete conversation.autoCompaction;
      else if (overrides.autoCompaction !== undefined)
        conversation.autoCompaction = overrides.autoCompaction;
      if (overrides.compaction !== undefined) {
        const thresholds: Record<string, number | undefined> = {
          ...conversation.compaction,
        };
        for (const [key, value] of Object.entries(overrides.compaction)) {
          if (value === null || value === undefined) delete thresholds[key];
          else if (value !== undefined) thresholds[key] = value;
        }
        if (Object.keys(thresholds).length === 0)
          delete conversation.compaction;
        else conversation.compaction = thresholds;
      }
      const next = {
        ...state,
        conversations: replaced(state.conversations, id, conversation),
      };
      return { state: next, result: this.info(next, conversation) };
    });
  }

  /** A conversation as the browser sees it: what is stored, whether it is answering, and its model's levels. */
  info(state: WorkspaceState, stored: StoredConversation): ConversationInfo {
    const {
      titled: _titled,
      model: _model,
      thinkingLevel: _level,
      accounts,
      tools: _tools,
      skills: _skills,
      agents: _agents,
      hooks: _hooks,
      instructions: _instructions,
      mayChange: _mayChange,
      ofStudio: _ofStudio,
      failureSeen,
      ...rest
    } = stored;
    const defaults = this.host.models.defaults(state);
    const model = this.host.models.modelFor(state, stored);
    const thinking = this.host.models.thinking(
      model,
      stored.thinkingLevel ?? defaults.thinkingLevel,
    );
    const run = this.host.runs.runState(stored.id);
    if (failureSeen === true) delete run.failure;
    const helpers = (this.env.claude?.code.behind(stored.id) ?? []).map(
      ({ id, title, since, agent, step }) => ({
        ...{ id, title, since },
        ...(agent && step !== undefined ? { step } : {}),
      }),
    );
    const waiting = this.host.questions.waitingQuestions(state, stored.id);
    // At a spending limit the Inbox has one line for all that wait, so none of them needs the owner by itself.
    const parked =
      this.host.spending.waiting(stored.id) ||
      (run.waiting === true &&
        waiting.length > 0 &&
        waiting.every((item) => item.savedAt !== undefined));
    return {
      ...rest,
      title: titleOf(stored),
      busy: this.host.runs.busy.has(stored.id),
      ...run,
      ...(helpers.length === 0 ? {} : { helpers }),
      ...(parked ? { parked: true } : {}),
      model,
      ...given({ account: accounts?.[model.provider] }),
      thinkingLevel: thinking.level,
      thinkingLevels: thinking.levels,
      controls: controlsFor(this.host.models.modelOf(model)),
    };
  }
}

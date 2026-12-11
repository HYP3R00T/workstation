import { createRequire } from "node:module";
// Durable's conversations, the workspace that files them into projects and sections, and the clients watching them.
//
// Durable replays nothing to a client that joins late: a watch gives the current view, then changes. So Core holds one
// watch per watched conversation and turns each change into protocol events for every open client, and a client that
// connects or reconnects first gets a snapshot (the latest page, the live state and the partial answer).
import {
  BACKGROUND_CONTEXT,
  type Context,
} from "@earendil-works/chord/context";
import {
  clampThinkingLevel,
  getSupportedThinkingLevels,
  type Models,
  type ModelThinkingLevel,
} from "@earendil-works/pi-ai";
import {
  type Conversation,
  type ConversationId,
  type ConversationView,
  type Cursor,
  createRegistry,
  type EntryId,
  type EntryRecord,
  Harness,
  type InboxState,
  type LiveState,
  type Report,
  type TaskGraph,
  type TaskGraphWatch,
  type WatchHandle,
} from "@earendil-works/pi-durable";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import type {
  ConversationInfo,
  CoordinatorProfile,
  CreateConversation,
  CreateProject,
  CreateSection,
  ModelRef,
  Project,
  Section,
  UpdateConversation,
  UpdateCoordinator,
  UpdateProject,
  UpdateSection,
  Workspace,
} from "@workstation/protocol";
import {
  type Item,
  type Live,
  type LiveText,
  type Page,
  PROTOCOL_VERSION,
  type SendMessage,
  type SendResult,
  type ServerEvent,
} from "@workstation/protocol";
import type { Logger } from "../logging/logger.ts";
import { createStubTools } from "../providers/stub.ts";
import {
  liveText,
  toItem,
  toLive,
  USER_ENTRY,
  type UserEntryData,
} from "./mapping.ts";
import {
  checkFolders,
  folderFor,
  fromStored,
  GENERAL,
  instructionsFor,
  newId,
  type StoredConversation,
  titleFrom,
  toStored,
  WorkspaceDoc,
  WorkspaceError,
  type WorkspaceState,
} from "./workspace.ts";

const context: Context = BACKGROUND_CONTEXT;
const DURABLE_VERSION = (
  createRequire(import.meta.url)("@earendil-works/pi-durable/package.json") as {
    version: string;
  }
).version;

export const DEFAULT_PAGE_SIZE = 30;

/** The storage was written by a newer Pi Durable than this Core runs. Durable cannot read it, so Core stops. */
export class StorageTooNew extends Error {
  constructor(path: string, detail: string) {
    super(
      `${path} was written by a newer Pi Durable than this Core uses (${DURABLE_VERSION}), so Core cannot open it ` +
        `(${detail}). Upgrade Core's Durable, or move the file and its -wal and -shm files aside to start empty.`,
    );
    this.name = "StorageTooNew";
  }
}

export type ConversationOptions = {
  /** The SQLite file Durable keeps everything in. */
  storagePath: string;
  /** Every provider and its auth; see providers.ts. */
  models: Models;
  /** The model a new conversation starts with. */
  defaultModel: ModelRef;
  /** Pause between the stub tool's output lines. */
  stubToolLineDelayMs: number;
  /** The model that names conversations, as provider/model; empty to name them after their first message. */
  titleModel?: () => string;
  log: Logger;
};

/** What the title model is asked, with the first message after it. */
const TITLE_PROMPT =
  "Name this conversation from its first message. Answer with only the title: at most 8 words, no quotes, " +
  "no full stop, in the message's language.";

/** How much of the first message the title model reads: enough to know the subject, and cheap. */
const TITLE_INPUT_CHARS = 1500;

type Client = (event: ServerEvent) => void;
type WorkspaceClient = (workspace: Workspace) => void;

/** How long a conversation nobody watches keeps its watch, in case someone comes back to it. */
const IDLE_CHANNEL_MS = 60_000;

/** One conversation's watch and the clients streaming it. */
class Channel {
  readonly #conversation: Conversation;
  readonly #log: Logger;
  readonly #clients = new Set<Client>();
  #watch: WatchHandle<ConversationView> | undefined;
  #lastEntryId = 0;
  #live: Live = { busy: false, tools: [], queued: [] };
  #liveJson = "";
  #text: { generation: string; text: string } | undefined;
  /** Clients told when the conversation is deleted. */
  readonly #gone = new Set<() => void>();
  idleTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(conversation: Conversation, log: Logger) {
    this.#conversation = conversation;
    this.#log = log;
  }

  get id(): number {
    return this.#conversation.id;
  }

  get conversation(): Conversation {
    return this.#conversation;
  }

  /** Starts watching; call once, before `subscribe`. */
  async open(): Promise<void> {
    const watch = await this.#conversation.watch(context, {
      min: DEFAULT_PAGE_SIZE,
    });
    this.#watch = watch;
    const value = watch.value;
    this.#lastEntryId = value.entries.at(-1)?.id ?? value.before ?? 0;
    this.#updateLive(value, false);
    watch.start(async (call) => {
      if (call.kind === "value") await this.#onView(call.value);
    });
    void watch.closed.then((end) => {
      if (end.kind !== "stopped")
        this.#log.warn(`conversation watch ended: ${end.kind}`);
    });
  }

  async #onView(view: ConversationView): Promise<void> {
    const newest = view.entries.at(-1)?.id ?? view.before ?? 0;
    if (newest > this.#lastEntryId) {
      // A window that starts past what was sent means commits were folded together: read the missed ones from storage.
      const fresh =
        view.before !== undefined && view.before > this.#lastEntryId
          ? await this.#entriesAfter(this.#lastEntryId, newest)
          : view.entries.filter((entry) => entry.id > this.#lastEntryId);
      this.#lastEntryId = newest;
      const items = fresh
        .map((entry) => toItem(entry))
        .filter((item) => item !== undefined);
      if (items.length > 0) this.#broadcast({ type: "items", items });
    }
    this.#updateLive(view, true);
  }

  #updateLive(view: ConversationView, broadcast: boolean): void {
    const liveDoc = view.docs["pi.live"] as LiveState | undefined;
    const live = toLive(
      liveDoc,
      view.docs["pi.inbox"] as InboxState | undefined,
    );
    const json = JSON.stringify(live);
    if (json !== this.#liveJson) {
      this.#live = live;
      this.#liveJson = json;
      if (broadcast) this.#broadcast({ type: "live", live });
    }
    const next = liveText(liveDoc);
    const previous = this.#text;
    this.#text = next;
    if (!broadcast || next === undefined) return;
    if (
      previous?.generation === next.generation &&
      next.text.startsWith(previous.text)
    ) {
      if (next.text.length > previous.text.length) {
        const text = {
          generation: next.generation,
          offset: previous.text.length,
          text: next.text.slice(previous.text.length),
        };
        this.#broadcast({ type: "text", text });
      }
    } else if (
      next.text.length > 0 ||
      previous?.generation !== next.generation
    ) {
      this.#broadcast({
        type: "text",
        text: { generation: next.generation, offset: 0, text: next.text },
      });
    }
  }

  async #entriesAfter(after: number, through: number): Promise<EntryRecord[]> {
    const entries: EntryRecord[] = [];
    let cursor: Cursor | undefined;
    do {
      const page = await this.#conversation.entries(
        {
          minEntryId: (after + 1) as EntryId,
          maxEntryId: through as EntryId,
          order: "ascending",
        },
        200,
        cursor,
        context,
      );
      entries.push(...page.items);
      cursor = page.next;
    } while (cursor !== undefined);
    return entries;
  }

  #broadcast(event: ServerEvent): void {
    for (const client of this.#clients) client(event);
  }

  /** `notify` is called if the conversation is deleted while the client streams it. */
  onGone(notify: () => void): () => void {
    this.#gone.add(notify);
    return () => this.#gone.delete(notify);
  }

  /** The conversation was deleted: tell its clients, which then reconnect elsewhere. */
  gone(): void {
    for (const notify of [...this.#gone]) notify();
  }

  /**
   * Starts sending events to `send`: a snapshot first, then every change. Items committed while the snapshot is read
   * are sent after it; a client keys items by ID, so one it already has is harmless. Returns the unsubscribe function.
   */
  async subscribe(send: Client): Promise<() => void> {
    const early: ServerEvent[] = [];
    let ready = false;
    const client: Client = (event) => {
      if (ready) send(event);
      else if (event.type === "items") early.push(event);
    };
    this.#clients.add(client);
    try {
      const page = await this.page(undefined, DEFAULT_PAGE_SIZE);
      const text: LiveText | undefined =
        this.#text === undefined
          ? undefined
          : {
              generation: this.#text.generation,
              offset: 0,
              text: this.#text.text,
            };
      ready = true;
      send({
        type: "snapshot",
        protocol: PROTOCOL_VERSION,
        conversationId: this.#conversation.id,
        page,
        live: this.#live,
        ...(text === undefined ? {} : { text }),
      });
      for (const event of early) send(event);
    } catch (error) {
      this.#clients.delete(client);
      throw error;
    }
    return () => this.#clients.delete(client);
  }

  get clientCount(): number {
    return this.#clients.size;
  }

  /** Up to `limit` items older than entry `before` (the newest when absent), oldest first. */
  async page(before: number | undefined, limit: number): Promise<Page> {
    const newestFirst: Item[] = [];
    let lowest: number | undefined;
    let cursor: Cursor | undefined;
    let exhausted = false;
    if (before !== undefined && before <= 1) return { items: [] };
    scan: do {
      const page = await this.#conversation.entries(
        before === undefined
          ? { order: "descending" }
          : { maxEntryId: (before - 1) as EntryId, order: "descending" },
        limit,
        cursor,
        context,
      );
      for (const entry of page.items) {
        lowest = entry.id;
        const item = toItem(entry);
        if (item !== undefined) newestFirst.push(item);
        if (newestFirst.length >= limit) break scan;
      }
      cursor = page.next;
      exhausted = cursor === undefined;
    } while (cursor !== undefined);
    const items = newestFirst.reverse();
    if (exhausted || lowest === undefined || lowest <= 1) return { items };
    const older = await this.#conversation.entries(
      { maxEntryId: (lowest - 1) as EntryId, order: "descending" },
      1,
      undefined,
      context,
    );
    return older.items.length > 0 ? { items, before: lowest } : { items };
  }

  /** One item with its texts whole, for "show full output". */
  async item(id: number): Promise<Item | undefined> {
    const page = await this.#conversation.entries(
      { minEntryId: id as EntryId, maxEntryId: id as EntryId },
      1,
      undefined,
      context,
    );
    const entry = page.items[0];
    return entry === undefined ? undefined : toItem(entry, true);
  }

  /** Sends a user message. The client ID is Durable's request ID, so a retried send finds the first one. */
  async send(message: SendMessage): Promise<SendResult> {
    const data: UserEntryData = {
      text: message.text,
      clientId: message.clientId,
    };
    const submission = await this.#conversation.submit(
      {
        type: "input",
        content: message.text,
        requestId: message.clientId,
        entry: { kind: USER_ENTRY, data },
      },
      context,
    );
    const record = await submission.status(context);
    return { submissionId: submission.id, status: record.status };
  }

  /** Stops the answer being written and withdraws queued messages; resolves once the conversation is idle. */
  async stop(): Promise<void> {
    await this.#conversation.abort(context);
  }

  async close(): Promise<void> {
    clearTimeout(this.idleTimer);
    this.#clients.clear();
    await this.#watch?.stop();
  }
}

/**
 * Durable's one store: the coordinator, every project's conversations, and the workspace document that files them.
 * Workspace changes run one at a time, so each reads what the last one wrote.
 */
export class ConversationHost {
  readonly #harness: Harness;
  readonly #log: Logger;
  readonly #defaultModel: ModelRef;
  readonly #models: Models;
  readonly #titleModel: () => string;
  #state: WorkspaceState;
  readonly #channels = new Map<number, Promise<Channel>>();
  readonly #workspaceClients = new Set<WorkspaceClient>();
  #busy = new Set<number>();
  #graph: TaskGraphWatch | undefined;
  #queue: Promise<unknown> = Promise.resolve();
  /** Run once the change being made is stored and published, such as disconnecting a deleted conversation's viewers. */
  #afterPublish: (() => void)[] = [];

  private constructor(
    harness: Harness,
    state: WorkspaceState,
    options: ConversationOptions,
  ) {
    this.#harness = harness;
    this.#state = state;
    this.#log = options.log;
    this.#defaultModel = options.defaultModel;
    this.#models = options.models;
    this.#titleModel = options.titleModel ?? (() => "");
  }

  static async open(options: ConversationOptions): Promise<ConversationHost> {
    const { models } = options;
    const registry = createRegistry();
    registry.install(
      createStubTools({ lineDelayMs: options.stubToolLineDelayMs }),
    );
    const onReport = (report: Report) =>
      options.log.error(`durable reported ${report.kind}`, {
        error: report.error,
      });
    const storage = await openNodeSqliteStorage(options.storagePath);
    let harness: Harness | undefined;
    try {
      harness = await Harness.open(
        storage,
        { models, registry, onReport },
        context,
      );
      // The root conversation is the coordinator. Before projects it was the one conversation, so its history stays.
      const root = await harness.root(context, {
        agent: { model: options.defaultModel },
      });
      const stored = await harness.snapshot(WorkspaceDoc, context);
      let state = fromStored(stored ?? WorkspaceDoc.definition.initial());
      if (state.coordinator === undefined) {
        const agent = await root.agent(context);
        const now = Date.now();
        state = {
          ...state,
          coordinator: root.id,
          conversations: [
            {
              id: root.id,
              title: "Coordinator",
              titled: true,
              createdAt: now,
              updatedAt: now,
            },
            ...state.conversations,
          ],
          ...(agent.model === undefined
            ? {}
            : {
                model: {
                  provider: agent.model.provider,
                  modelId: agent.model.modelId,
                },
              }),
          thinkingLevel: agent.thinkingLevel,
        };
        const first = state;
        await harness.commit(async (tx) => {
          Object.assign(await tx.doc(WorkspaceDoc), toStored(first));
        }, context);
      }
      // Every conversation keeps its own model and thinking level, so none follows a later change of the defaults.
      const model = state.model ?? options.defaultModel;
      const thinkingLevel = state.thinkingLevel ?? "off";
      state = {
        ...state,
        conversations: state.conversations.map((conversation) => ({
          ...conversation,
          model: conversation.model ?? model,
          thinkingLevel: conversation.thinkingLevel ?? thinkingLevel,
        })),
      };
      const host = new ConversationHost(harness, state, options);
      await host.#watchBusy();
      // Continue whatever the last process left unfinished, such as an answer a crash cut off.
      harness.resume();
      return host;
    } catch (error) {
      await harness?.close(context).catch(() => {});
      if (error instanceof Error && /has newer version/.test(error.message)) {
        throw new StorageTooNew(options.storagePath, error.message);
      }
      throw error;
    }
  }

  // ---- The workspace

  get coordinatorId(): number {
    return this.#state.coordinator ?? 0;
  }

  workspace(): Workspace {
    const state = this.#state;
    return {
      coordinator: this.coordinatorId,
      profile: state.profile,
      projects: state.projects,
      sections: state.sections,
      conversations: state.conversations.map((conversation) =>
        this.#info(state, conversation),
      ),
    };
  }

  /** Sends the workspace now and after every change, until the returned function is called. */
  subscribeWorkspace(send: WorkspaceClient): () => void {
    this.#workspaceClients.add(send);
    send(this.workspace());
    return () => this.#workspaceClients.delete(send);
  }

  #publish(): void {
    const workspace = this.workspace();
    for (const client of this.#workspaceClients) client(workspace);
  }

  /** Busy conversations are the ones with live work: Durable's task graph says which. */
  async #watchBusy(): Promise<void> {
    const watch = await this.#harness.watchTaskGraph(context);
    this.#graph = watch;
    const update = (graph: TaskGraph) => {
      const busy = new Set<number>();
      for (const task of Object.values(graph.tasks))
        if (!task.background) busy.add(task.conversationId);
      const same =
        busy.size === this.#busy.size &&
        [...busy].every((id) => this.#busy.has(id));
      if (same) return;
      this.#busy = busy;
      this.#publish();
    };
    update(watch.value);
    watch.start(async (call) => {
      if (call.kind === "value") update(call.value);
    });
  }

  /** Runs one workspace change after the last, stores it, then tells every client. */
  #change<T>(
    change: (
      state: WorkspaceState,
    ) => Promise<{ state: WorkspaceState; result: T }>,
  ): Promise<T> {
    const run = this.#queue.then(async () => {
      this.#afterPublish = [];
      const { state, result } = await change(this.#state);
      if (state !== this.#state) {
        await this.#harness.commit(async (tx) => {
          Object.assign(await tx.doc(WorkspaceDoc), toStored(state));
        }, context);
        this.#state = state;
        this.#publish();
      }
      // Viewers learn the new workspace first, then a deleted conversation's streams end.
      for (const task of this.#afterPublish.splice(0)) task();
      return result;
    });
    this.#queue = run.catch(() => {});
    return run;
  }

  #project(state: WorkspaceState, id: string): Project {
    const project = state.projects.find((item) => item.id === id);
    if (project === undefined)
      throw new WorkspaceError(404, "No such project.");
    return project;
  }

  #section(state: WorkspaceState, id: string): Section {
    const section = state.sections.find((item) => item.id === id);
    if (section === undefined)
      throw new WorkspaceError(404, "No such section.");
    return section;
  }

  #stored(state: WorkspaceState, id: number): StoredConversation {
    const conversation = state.conversations.find((item) => item.id === id);
    if (conversation === undefined)
      throw new WorkspaceError(404, "No such conversation.");
    return conversation;
  }

  /** A new project, with a "General" section to start in. */
  createProject(input: CreateProject): Promise<Project> {
    return this.#change(async (state) => {
      const folders = await checkFolders(input.folders);
      const now = Date.now();
      const project: Project = {
        id: newId(),
        name: input.name,
        icon: input.icon ?? "folder",
        color: input.color ?? "default",
        folders,
        createdAt: now,
      };
      const section: Section = {
        id: newId(),
        projectId: project.id,
        name: GENERAL,
        createdAt: now,
      };
      this.#log.info(`created project ${project.id} at ${folders.join(", ")}`);
      return {
        state: {
          ...state,
          projects: [...state.projects, project],
          sections: [...state.sections, section],
        },
        result: project,
      };
    });
  }

  updateProject(id: string, patch: UpdateProject): Promise<Project> {
    return this.#change(async (state) => {
      const project = { ...this.#project(state, id) };
      if (patch.name !== undefined) project.name = patch.name;
      if (patch.folders !== undefined)
        project.folders = await checkFolders(patch.folders);
      if (patch.icon !== undefined) project.icon = patch.icon;
      if (patch.color !== undefined) project.color = patch.color;
      if (patch.instructions !== undefined) {
        if (patch.instructions.trim() === "") delete project.instructions;
        else project.instructions = patch.instructions;
      }
      return {
        state: {
          ...state,
          projects: state.projects.map((item) =>
            item.id === id ? project : item,
          ),
        },
        result: project,
      };
    });
  }

  /** Deletes a project with its sections and conversations. Its folder is left alone. */
  deleteProject(id: string): Promise<void> {
    return this.#change(async (state) => {
      this.#project(state, id);
      const sections = new Set(
        state.sections
          .filter((item) => item.projectId === id)
          .map((item) => item.id),
      );
      const removed = state.conversations.filter(
        (item) => item.sectionId !== undefined && sections.has(item.sectionId),
      );
      await this.#retire(removed.map((item) => item.id));
      this.#log.info(`deleted project ${id}`);
      return {
        state: {
          ...state,
          projects: state.projects.filter((item) => item.id !== id),
          sections: state.sections.filter((item) => !sections.has(item.id)),
          conversations: state.conversations.filter(
            (item) => !removed.includes(item),
          ),
        },
        result: undefined,
      };
    });
  }

  createSection(projectId: string, input: CreateSection): Promise<Section> {
    return this.#change(async (state) => {
      this.#project(state, projectId);
      const section: Section = {
        id: newId(),
        projectId,
        name: input.name,
        createdAt: Date.now(),
      };
      return {
        state: { ...state, sections: [...state.sections, section] },
        result: section,
      };
    });
  }

  updateSection(id: string, patch: UpdateSection): Promise<Section> {
    return this.#change(async (state) => {
      const section = { ...this.#section(state, id) };
      if (patch.name !== undefined) section.name = patch.name;
      if (patch.instructions !== undefined) {
        if (patch.instructions.trim() === "") delete section.instructions;
        else section.instructions = patch.instructions;
      }
      return {
        state: {
          ...state,
          sections: state.sections.map((item) =>
            item.id === id ? section : item,
          ),
        },
        result: section,
      };
    });
  }

  /** Deletes a section and its conversations. A project keeps at least one section. */
  deleteSection(id: string): Promise<void> {
    return this.#change(async (state) => {
      const section = this.#section(state, id);
      const siblings = state.sections.filter(
        (item) => item.projectId === section.projectId,
      );
      if (siblings.length <= 1) {
        throw new WorkspaceError(
          409,
          "A project needs at least one section. Delete the project instead.",
        );
      }
      const removed = state.conversations.filter(
        (item) => item.sectionId === id,
      );
      await this.#retire(removed.map((item) => item.id));
      return {
        state: {
          ...state,
          sections: state.sections.filter((item) => item.id !== id),
          conversations: state.conversations.filter(
            (item) => !removed.includes(item),
          ),
        },
        result: undefined,
      };
    });
  }

  /**
   * A new conversation in a section, working in its project's folder, or on its own. With a message, that message is
   * sent as its first, and titles it.
   */
  async createConversation(
    input: CreateConversation,
  ): Promise<ConversationInfo> {
    const created = await this.#create(input);
    if (input.message === undefined) return created;
    await this.send(created.id, input.message);
    return this.#info(this.#state, this.#stored(this.#state, created.id));
  }

  #create(input: CreateConversation): Promise<ConversationInfo> {
    return this.#change(async (state) => {
      if (input.sectionId !== undefined) this.#section(state, input.sectionId);
      const now = Date.now();
      const draft: StoredConversation = {
        id: 0,
        ...(input.sectionId === undefined
          ? {}
          : { sectionId: input.sectionId }),
        title: input.title ?? "New conversation",
        titled: input.title !== undefined,
        createdAt: now,
        updatedAt: now,
        ...this.#defaults(state),
      };
      const conversation = await this.#harness.createConversation(
        {
          ownership: { kind: "ownerless" },
          agent: this.#agentFor(state, draft),
        },
        context,
      );
      const stored = { ...draft, id: conversation.id };
      this.#log.info(`created conversation ${conversation.id}`);
      const next = {
        ...state,
        conversations: [...state.conversations, stored],
      };
      return { state: next, result: this.#info(next, stored) };
    });
  }

  updateConversation(
    id: number,
    patch: UpdateConversation,
  ): Promise<ConversationInfo> {
    return this.#change(async (state) => {
      const conversation = { ...this.#stored(state, id) };
      if (patch.title !== undefined) {
        conversation.title = patch.title;
        conversation.titled = true;
      }
      if (patch.sectionId !== undefined) {
        if (id === this.coordinatorId)
          throw new WorkspaceError(
            409,
            "The coordinator sits above projects and cannot move into one.",
          );
        if (patch.sectionId === null) delete conversation.sectionId;
        else {
          this.#section(state, patch.sectionId);
          conversation.sectionId = patch.sectionId;
        }
      }
      const next = {
        ...state,
        conversations: state.conversations.map((item) =>
          item.id === id ? conversation : item,
        ),
      };
      return { state: next, result: this.#info(next, conversation) };
    });
  }

  /**
   * Starts the coordinator afresh: a new, empty conversation takes its place and the old one is retired like a
   * deleted conversation. Its viewers are moved to the new one.
   */
  clearCoordinator(): Promise<ConversationInfo> {
    return this.#change(async (state) => {
      const old = this.#stored(state, this.coordinatorId);
      const now = Date.now();
      const draft: StoredConversation = {
        id: 0,
        title: old.title,
        titled: true,
        createdAt: now,
        updatedAt: now,
        // The coordinator keeps its model and thinking level through a clear.
        ...this.#defaults(state),
        ...(old.model === undefined ? {} : { model: old.model }),
        ...(old.thinkingLevel === undefined
          ? {}
          : { thinkingLevel: old.thinkingLevel }),
      };
      const conversation = await this.#harness.createConversation(
        {
          ownership: { kind: "ownerless" },
          agent: this.#agentFor(state, draft),
        },
        context,
      );
      const fresh = { ...draft, id: conversation.id };
      await this.#retire([old.id]);
      this.#log.info(`cleared the coordinator: ${old.id} → ${fresh.id}`);
      const next = {
        ...state,
        coordinator: fresh.id,
        conversations: [
          fresh,
          ...state.conversations.filter((item) => item.id !== old.id),
        ],
      };
      return { state: next, result: this.#info(next, fresh) };
    });
  }

  /** Changes the coordinator's name, look or instructions; it uses them from its next answer. */
  updateCoordinator(patch: UpdateCoordinator): Promise<CoordinatorProfile> {
    return this.#change(async (state) => {
      const profile: CoordinatorProfile = { ...state.profile };
      if (patch.name !== undefined) profile.name = patch.name;
      if (patch.avatar !== undefined) profile.avatar = patch.avatar;
      if (patch.color !== undefined) profile.color = patch.color;
      if (patch.instructions !== undefined) {
        if (patch.instructions.trim() === "") delete profile.instructions;
        else profile.instructions = patch.instructions;
      }
      return {
        state: {
          ...state,
          profile,
          // The coordinator's title follows its name.
          conversations: state.conversations.map((item) =>
            item.id === state.coordinator
              ? { ...item, title: profile.name }
              : item,
          ),
        },
        result: profile,
      };
    });
  }

  deleteConversation(id: number): Promise<void> {
    return this.#change(async (state) => {
      this.#stored(state, id);
      if (id === this.coordinatorId)
        throw new WorkspaceError(409, "The coordinator cannot be deleted.");
      await this.#retire([id]);
      this.#log.info(`deleted conversation ${id}`);
      return {
        state: {
          ...state,
          conversations: state.conversations.filter((item) => item.id !== id),
        },
        result: undefined,
      };
    });
  }

  /**
   * Stops deleted conversations and disconnects their viewers. Durable cannot remove a transcript from its store, so
   * the entries stay in the database file, out of every list.
   */
  async #retire(ids: readonly number[]): Promise<void> {
    for (const id of ids) {
      const conversation = await this.#harness.conversation(
        id as ConversationId,
        context,
      );
      await conversation?.abort(context, { background: true });
      const channel = await this.#channels.get(id)?.catch(() => undefined);
      this.#channels.delete(id);
      if (channel !== undefined)
        this.#afterPublish.push(() => {
          channel.gone();
          void channel.close();
        });
    }
  }

  // ---- Models: a default for new conversations, and each conversation's own

  /** The model new conversations start with. */
  async model(): Promise<ModelRef | undefined> {
    return this.#state.model;
  }

  async setModel(model: ModelRef): Promise<void> {
    await this.#change(async (state) => ({
      state: { ...state, model },
      result: undefined,
    }));
  }

  /** The thinking level new conversations start with. */
  async thinkingLevel(): Promise<string> {
    return this.#state.thinkingLevel ?? "off";
  }

  async setThinkingLevel(level: ModelThinkingLevel): Promise<void> {
    await this.#change(async (state) => ({
      state: { ...state, thinkingLevel: level },
      result: undefined,
    }));
  }

  /** What a new conversation starts with: the defaults as they are now. */
  #defaults(state: WorkspaceState): { model: ModelRef; thinkingLevel: string } {
    return {
      model: state.model ?? this.#defaultModel,
      thinkingLevel: state.thinkingLevel ?? "off",
    };
  }

  /** A model's thinking levels, and `level` clamped to them. */
  #thinking(
    ref: ModelRef,
    level: string,
  ): { level: ModelThinkingLevel; levels: ModelThinkingLevel[] } {
    const model = this.#models.getModel(ref.provider, ref.modelId);
    if (model === undefined) return { level: "off", levels: ["off"] };
    return {
      level: clampThinkingLevel(model, level as ModelThinkingLevel),
      levels: getSupportedThinkingLevels(model),
    };
  }

  /** A conversation as the browser sees it: what is stored, whether it is answering, and its model's levels. */
  #info(state: WorkspaceState, stored: StoredConversation): ConversationInfo {
    const {
      titled: _titled,
      model: own,
      thinkingLevel: _level,
      ...rest
    } = stored;
    const defaults = this.#defaults(state);
    const model = own ?? defaults.model;
    const thinking = this.#thinking(
      model,
      stored.thinkingLevel ?? defaults.thinkingLevel,
    );
    return {
      ...rest,
      busy: this.#busy.has(stored.id),
      model,
      thinkingLevel: thinking.level,
      thinkingLevels: thinking.levels,
    };
  }

  /** Changes one conversation's model, keeping its thinking level one the new model supports. */
  setConversationModel(id: number, model: ModelRef): Promise<ConversationInfo> {
    return this.#change(async (state) => {
      const current = this.#stored(state, id);
      const conversation: StoredConversation = {
        ...current,
        model,
        thinkingLevel: this.#thinking(
          model,
          current.thinkingLevel ?? this.#defaults(state).thinkingLevel,
        ).level,
      };
      const next = {
        ...state,
        conversations: state.conversations.map((item) =>
          item.id === id ? conversation : item,
        ),
      };
      this.#log.info(
        `conversation ${id} model set to ${model.provider}/${model.modelId}`,
      );
      return { state: next, result: this.#info(next, conversation) };
    });
  }

  /** Changes one conversation's thinking level, one its model supports. */
  setConversationThinking(
    id: number,
    level: string,
  ): Promise<ConversationInfo> {
    return this.#change(async (state) => {
      const current = this.#stored(state, id);
      const { levels } = this.#thinking(
        current.model ?? this.#defaults(state).model,
        "off",
      );
      if (!levels.includes(level as ModelThinkingLevel))
        throw new WorkspaceError(
          400,
          `This model's thinking levels are ${levels.join(", ")}.`,
        );
      const conversation = { ...current, thinkingLevel: level };
      const next = {
        ...state,
        conversations: state.conversations.map((item) =>
          item.id === id ? conversation : item,
        ),
      };
      return { state: next, result: this.#info(next, conversation) };
    });
  }

  /** A provider was disconnected: conversations that used it go back to the built-in model. */
  forgetProvider(providerId: string): Promise<void> {
    return this.#change(async (state) => {
      if (
        !state.conversations.some((item) => item.model?.provider === providerId)
      )
        return { state, result: undefined };
      return {
        state: {
          ...state,
          conversations: state.conversations.map((item) =>
            item.model?.provider === providerId
              ? { ...item, model: this.#defaultModel, thinkingLevel: "off" }
              : item,
          ),
        },
        result: undefined,
      };
    });
  }

  /** What a conversation runs with: its own model, and its project's folder and instructions. */
  #agentFor(state: WorkspaceState, conversation: StoredConversation) {
    const defaults = this.#defaults(state);
    const model = conversation.model ?? defaults.model;
    return {
      model,
      thinkingLevel: this.#thinking(
        model,
        conversation.thinkingLevel ?? defaults.thinkingLevel,
      ).level,
      cwd: folderFor(state, conversation) ?? null,
      instructions: instructionsFor(state, conversation),
    };
  }

  /** Brings a conversation's stored agent in line with the workspace before it answers. */
  async #prepare(conversation: Conversation): Promise<void> {
    const want = this.#agentFor(
      this.#state,
      this.#stored(this.#state, conversation.id),
    );
    const have = await conversation.agent(context);
    const same =
      have.model?.provider === want.model.provider &&
      have.model?.modelId === want.model.modelId &&
      have.thinkingLevel === want.thinkingLevel &&
      (have.cwd ?? null) === want.cwd &&
      (have.instructions ?? null) === want.instructions;
    if (!same) await conversation.configure(want, context);
  }

  // ---- One conversation

  /** The conversation to stream: the coordinator when none is named, else the one named if it exists. */
  resolve(id: number | undefined): number | undefined {
    if (id === undefined) return this.coordinatorId;
    return this.#state.conversations.some((item) => item.id === id)
      ? id
      : undefined;
  }

  async #channel(id: number): Promise<Channel> {
    this.#stored(this.#state, id);
    let channel = this.#channels.get(id);
    if (channel === undefined) {
      channel = (async () => {
        const conversation = await this.#harness.conversation(
          id as ConversationId,
          context,
        );
        if (conversation === undefined)
          throw new WorkspaceError(404, "No such conversation.");
        const opened = new Channel(conversation, this.#log);
        await opened.open();
        return opened;
      })();
      this.#channels.set(id, channel);
      channel.catch(() => this.#channels.delete(id));
    }
    return channel;
  }

  /**
   * Streams one conversation to `send`: a snapshot, then every change. `gone` is called if it is deleted meanwhile.
   * Returns the unsubscribe function.
   */
  async subscribe(
    id: number,
    send: Client,
    gone: () => void = () => {},
  ): Promise<() => void> {
    const channel = await this.#channel(id);
    clearTimeout(channel.idleTimer);
    const unsubscribe = await channel.subscribe(send);
    const ungone = channel.onGone(gone);
    return () => {
      unsubscribe();
      ungone();
      if (channel.clientCount > 0) return;
      clearTimeout(channel.idleTimer);
      channel.idleTimer = setTimeout(() => {
        if (channel.clientCount > 0 || this.#channels.get(id) === undefined)
          return;
        this.#channels.delete(id);
        void channel.close();
      }, IDLE_CHANNEL_MS);
      channel.idleTimer.unref?.();
    };
  }

  async page(
    id: number,
    before: number | undefined,
    limit: number,
  ): Promise<Page> {
    return (await this.#channel(id)).page(before, limit);
  }

  async item(id: number, itemId: number): Promise<Item | undefined> {
    return (await this.#channel(id)).item(itemId);
  }

  /** Sends a message. The first one titles a conversation that has no title yet. */
  async send(id: number, message: SendMessage): Promise<SendResult> {
    const channel = await this.#channel(id);
    await this.#prepare(channel.conversation);
    const result = await channel.send(message);
    const named = await this.#change(async (state) => {
      const stored = state.conversations.find((item) => item.id === id);
      if (stored === undefined) return { state, result: undefined };
      const title = stored.titled ? undefined : titleFrom(message.text);
      const next: StoredConversation = {
        ...stored,
        updatedAt: Date.now(),
        ...(title === undefined ? {} : { title, titled: true }),
      };
      return {
        state: {
          ...state,
          conversations: state.conversations.map((item) =>
            item.id === id ? next : item,
          ),
        },
        result: title,
      };
    });
    if (named !== undefined) void this.#nameWithModel(id, message.text, named);
    return result;
  }

  /**
   * Asks the title model, when one is set, for a better title than the first message's start. It runs after the
   * message is sent and never holds it up; the title changes only if nobody renamed the conversation meanwhile.
   */
  async #nameWithModel(id: number, text: string, first: string): Promise<void> {
    const ref = this.#titleModel().trim();
    const slash = ref.indexOf("/");
    if (slash <= 0) return;
    const model = this.#models.getModel(
      ref.slice(0, slash),
      ref.slice(slash + 1),
    );
    if (model === undefined) {
      this.#log.warn(`no title model ${ref}; titles use the first message`);
      return;
    }
    try {
      const answer = await this.#models.completeSimple(
        model,
        {
          systemPrompt: TITLE_PROMPT,
          messages: [
            {
              role: "user",
              content: text.slice(0, TITLE_INPUT_CHARS),
              timestamp: Date.now(),
            },
          ],
        },
        { maxTokens: 40, signal: AbortSignal.timeout(30_000) },
      );
      const said = answer.content
        .map((part) => (part.type === "text" ? part.text : ""))
        .join("")
        .split("\n")
        .find((line) => line.trim() !== "");
      const title =
        said === undefined
          ? undefined
          : titleFrom(said.replace(/^["'“”‘’*#\s]+|["'“”‘’*.\s]+$/g, ""));
      if (
        answer.stopReason === "error" ||
        title === undefined ||
        title === ""
      ) {
        this.#log.warn(`the title model gave no title`, {
          error: answer.errorMessage,
        });
        return;
      }
      this.#log.debug("conversation titled", {
        id,
        tokensIn: answer.usage.input,
        tokensOut: answer.usage.output,
      });
      await this.#change(async (state) => {
        const stored = state.conversations.find((item) => item.id === id);
        if (stored?.title !== first) return { state, result: undefined };
        return {
          state: {
            ...state,
            conversations: state.conversations.map((item) =>
              item.id === id ? { ...item, title } : item,
            ),
          },
          result: undefined,
        };
      });
    } catch (error) {
      this.#log.warn("the title model failed", { error });
    }
  }

  async stop(id: number): Promise<void> {
    await (await this.#channel(id)).stop();
  }

  async close(): Promise<void> {
    this.#workspaceClients.clear();
    await this.#graph?.stop();
    for (const channel of this.#channels.values())
      await (await channel.catch(() => undefined))?.close();
    this.#channels.clear();
    await this.#queue;
    await this.#harness.close(context);
  }
}

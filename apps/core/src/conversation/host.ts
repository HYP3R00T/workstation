import { createRequire } from "node:module";
// The one Durable conversation of this slice, and the clients watching it.
//
// Durable replays nothing to a client that joins late: a watch gives the current view, then changes. So Core holds one
// watch on the conversation and turns each change into protocol events for every open client, and a client that
// connects or reconnects first gets a snapshot (the latest page, the live state and the partial answer).
import {
  BACKGROUND_CONTEXT,
  type Context,
} from "@earendil-works/chord/context";
import type { Models, ModelThinkingLevel } from "@earendil-works/pi-ai";
import {
  type Conversation,
  type ConversationView,
  type Cursor,
  createRegistry,
  type EntryId,
  type EntryRecord,
  Harness,
  type InboxState,
  type LiveState,
  type Report,
  type WatchHandle,
} from "@earendil-works/pi-durable";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import type { ModelRef } from "@workstation/protocol";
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
  log: Logger;
};

type Client = (event: ServerEvent) => void;

export class ConversationHost {
  readonly #harness: Harness;
  readonly #root: Conversation;
  readonly #log: Logger;
  readonly #clients = new Set<Client>();
  #watch: WatchHandle<ConversationView> | undefined;
  #lastEntryId = 0;
  #live: Live = { busy: false, tools: [], queued: [] };
  #liveJson = "";
  #text: { generation: string; text: string } | undefined;

  private constructor(harness: Harness, root: Conversation, log: Logger) {
    this.#harness = harness;
    this.#root = root;
    this.#log = log;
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
      const root = await harness.root(context, {
        agent: { model: options.defaultModel },
      });
      const host = new ConversationHost(harness, root, options.log);
      await host.#startWatch();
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

  /** The model the conversation answers with. */
  async model(): Promise<ModelRef | undefined> {
    const model = (await this.#root.agent(context)).model;
    return model === undefined
      ? undefined
      : { provider: model.provider, modelId: model.modelId };
  }

  /** Change the model; the next answer uses it. */
  async setModel(model: ModelRef): Promise<void> {
    await this.#root.configure({ model }, context);
  }

  /** How hard the model thinks; Pi resolves an unset level to its default. */
  async thinkingLevel(): Promise<string> {
    return (await this.#root.agent(context)).thinkingLevel;
  }

  /** Change the thinking level; the next answer uses it. */
  async setThinkingLevel(level: ModelThinkingLevel): Promise<void> {
    await this.#root.configure({ thinkingLevel: level }, context);
  }

  get conversationId(): number {
    return this.#root.id;
  }

  async #startWatch(): Promise<void> {
    const watch = await this.#root.watch(context, { min: DEFAULT_PAGE_SIZE });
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
      const page = await this.#root.entries(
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
        conversationId: this.#root.id,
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
      const page = await this.#root.entries(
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
    const older = await this.#root.entries(
      { maxEntryId: (lowest - 1) as EntryId, order: "descending" },
      1,
      undefined,
      context,
    );
    return older.items.length > 0 ? { items, before: lowest } : { items };
  }

  /** One item with its texts whole, for "show full output". */
  async item(id: number): Promise<Item | undefined> {
    const page = await this.#root.entries(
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
    const submission = await this.#root.submit(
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
    await this.#root.abort(context);
  }

  async close(): Promise<void> {
    this.#clients.clear();
    await this.#watch?.stop();
    await this.#harness.close(context);
  }
}

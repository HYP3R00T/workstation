// One conversation's watch: what changes in it goes to every client that follows it.
import {
  type Live,
  type LiveText,
  PROTOCOL_VERSION,
  type ServerEvent,
} from "@workstation/protocol";
import type { Logger } from "../../base/logging/logger.ts";
import { inBackground } from "../../base/shared/in-background.ts";
import type {
  Conversation,
  ConversationView,
  EntryRecord,
  InboxState,
  LiveState,
  UsageState,
  WatchHandle,
} from "../../models/engine/durable.ts";
import { liveText, toLive } from "../../models/engine/mapping.ts";
import { context } from "../host/part.ts";
import { StoredMessages } from "./stored-messages.ts";
import { type AskWatch, WaitingQuestions } from "./waiting-questions.ts";

const DEFAULT_PAGE_SIZE = 30;

type Client = (event: ServerEvent) => void;

/** How long a conversation nobody watches keeps its watch, in case someone comes back to it. */
export const IDLE_CHANNEL_MS = 60_000;

/** One conversation's watch and the clients streaming it. */
export class Channel {
  readonly #conversation: Conversation;
  /** What is stored of it, for whoever reads it. */
  readonly stored: StoredMessages;
  /** The questions it waits on now. */
  readonly #asks: WaitingQuestions;
  readonly #log: Logger;
  readonly #clients = new Set<Client>();
  #watch: WatchHandle<ConversationView> | undefined;
  #lastEntryId = 0;
  #live: Live = { busy: false, tools: [], queued: [] };
  #liveJson = "";
  #text: { generation: string; text: string } | undefined;
  /** Answers sent while the run that wrote them still went on, with its tools. */
  #unfinished: EntryRecord[] = [];
  /** Clients told when the conversation is deleted. */
  readonly #gone = new Set<() => void>();
  idleTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(conversation: Conversation, log: Logger, askWatch?: AskWatch) {
    this.#conversation = conversation;
    this.#log = log;
    this.stored = new StoredMessages(conversation);
    this.#asks = new WaitingQuestions(askWatch);
  }

  /** How many questions it waits on now: a channel with any stays open for Core's question index. */
  get waitingCount(): number {
    return this.#asks.count;
  }

  /** Those questions, each with the call and the task that waits. */
  get questions(): Pick<WaitingQuestions, "find" | "all"> {
    return this.#asks;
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
    this.#asks.note(value.entries);
    // Its work may go on still. One that ended is told once more, which changes nothing.
    this.#unfinished = value.entries
      .filter((entry) => entry.kind === "pi.assistant")
      .slice(-1);
    this.#updateLive(value, false);
    watch.start(async (call) => {
      if (call.kind === "value") await this.#onView(call.value);
    });
    inBackground(
      watch.closed.then((end) => {
        if (end.kind !== "stopped")
          this.#log.warn(`conversation watch ended: ${end.kind}`);
      }),
      this.#log,
      "follow a conversation",
    );
  }

  async #onView(view: ConversationView): Promise<void> {
    const newest = view.entries.at(-1)?.id ?? view.before ?? 0;
    const idle =
      (view.docs["pi.live"] as LiveState | undefined)?.run === undefined;
    if (newest > this.#lastEntryId || idle) await this.#tellFinished();
    if (newest > this.#lastEntryId) {
      // A window that starts past what was sent means commits were folded together: read the missed ones from storage.
      const fresh =
        view.before !== undefined && view.before > this.#lastEntryId
          ? await this.stored.after(this.#lastEntryId, newest)
          : view.entries.filter((entry) => entry.id > this.#lastEntryId);
      this.#lastEntryId = newest;
      this.#asks.note(fresh);
      const items = await this.stored.items(fresh);
      for (const item of items)
        if (item.kind === "assistant" && item.workFinishedAt === undefined) {
          const entry = fresh.find(({ id }) => id === item.id);
          if (entry !== undefined) this.#unfinished.push(entry);
        }
      if (items.length > 0) this.#broadcast({ type: "items", items });
    }
    this.#updateLive(view, true);
  }

  /** Tells when the work behind answers that were sent before it ended did end. */
  async #tellFinished(): Promise<void> {
    if (this.#unfinished.length === 0) return;
    const entries = this.#unfinished;
    const ended = (await this.stored.items(entries)).flatMap((item) =>
      item.kind === "assistant" && item.workFinishedAt !== undefined
        ? [{ id: item.id as number, at: item.workFinishedAt }]
        : [],
    );
    if (ended.length === 0) return;
    const done = new Set(ended.map(({ id }) => id));
    this.#unfinished = entries.filter((entry) => !done.has(entry.id));
    this.#broadcast({ type: "finished", items: ended });
  }

  #updateLive(view: ConversationView, broadcast: boolean): void {
    const liveDoc = view.docs["pi.live"] as LiveState | undefined;
    const live = toLive(
      liveDoc,
      view.docs["pi.inbox"] as InboxState | undefined,
      view.docs["pi.usage"] as UsageState | undefined,
    );
    // A call that sleeps between two looks at long work keeps what it last said.
    live.tools = live.tools.map((tool) => {
      const said = this.#live.tools.find(
        (before) => before.callId === tool.callId,
      )?.output;
      return tool.output !== undefined ||
        said === undefined ||
        tool.status === "done"
        ? tool
        : { ...tool, output: said };
    });
    const asks = this.#asks.waiting(liveDoc, live.tools);
    if (asks.length > 0) live.asks = asks;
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
      else if (event.type === "items" || event.type === "finished")
        early.push(event);
    };
    this.#clients.add(client);
    try {
      const page = await this.stored.page(undefined, DEFAULT_PAGE_SIZE);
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

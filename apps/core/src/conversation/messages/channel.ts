import {
  type AskQuestion,
  type Item,
  type Live,
  type LiveText,
  type Page,
  PROTOCOL_VERSION,
  type Provenance,
  type SendMessage,
  type SendResult,
  type ServerEvent,
} from "@workstation/protocol";
import { builtinQuestion } from "../../agent/builtins/kernel.ts";
import { ASK_TOOL, callOf, linkedAgent } from "../../agent/tools/ask.ts";
import { parseQuestion } from "../../agent/tools/ask-check.ts";
import type { Logger } from "../../base/logging/logger.ts";
import { envelope, referenceNotice } from "../../base/provenance/envelope.ts";
import { inBackground } from "../../base/shared/in-background.ts";
import type { ImageContent, TextContent } from "../../models/engine/ai.ts";
import {
  BACKGROUND_CONTEXT,
  type Context,
} from "../../models/engine/chord-context.ts";
import type {
  Conversation,
  ConversationView,
  Cursor,
  EntryId,
  EntryRecord,
  InboxState,
  LiveState,
  TaskId,
  UsageState,
  WatchHandle,
} from "../../models/engine/durable.ts";
import { fitImage } from "../../models/engine/durable-images-fit.ts";
import {
  type ImageProcessor,
  imageLimits,
} from "../../models/engine/durable-tools.ts";
import {
  liveText,
  toItem,
  toLive,
  type UserEntryData,
  userEntry,
} from "../../models/engine/mapping.ts";

const DEFAULT_PAGE_SIZE = 30;

const context: Context = BACKGROUND_CONTEXT;

type Client = (event: ServerEvent) => void;

/**
 * The questions a conversation waits on now, for Core's question index: each with the background agent its call links
 * it to, and every call that is still asleep (a question whose call no longer sleeps is not waiting anymore).
 */
export type WaitingAsks = {
  asks: { callId: string; question: AskQuestion; agent?: number }[];
  sleeping: ReadonlySet<string>;
};

/** Who follows a conversation's questions. */
export type AskWatch = {
  /** Told what it waits on whenever that changes, and once when it opens. */
  changed: (waiting: WaitingAsks) => void;
  /** The question that holds a call back: a hook's, or the tool's own. */
  held: (
    callId: string,
  ) => { callId: string; question: AskQuestion } | undefined;
};

/** How long a conversation nobody watches keeps its watch, in case someone comes back to it. */
export const IDLE_CHANNEL_MS = 60_000;

/** What a call puts to the owner while it sleeps: `ask_human`'s question, or a built-in tool's own. */
function questionOf(tool: string, args: unknown): AskQuestion | undefined {
  if (tool !== ASK_TOOL) {
    const own = builtinQuestion(tool, args);
    return own && { ...own, cardOnly: true };
  }
  const question = parseQuestion(args);
  return typeof question === "string" ? undefined : question;
}

/** One conversation's watch and the clients streaming it. */
export class Channel {
  readonly #conversation: Conversation;
  readonly #log: Logger;
  readonly #clients = new Set<Client>();
  #watch: WatchHandle<ConversationView> | undefined;
  #lastEntryId = 0;
  #live: Live = { busy: false, tools: [], queued: [] };
  #liveJson = "";
  #text: { generation: string; text: string } | undefined;
  /** `ask_human` questions by call ID, read from the assistant entries that made them; the newest few. */
  readonly #questions = new Map<string, AskQuestion>();
  /** The background agent each of those calls links its question to, when it names one. */
  readonly #links = new Map<string, number>();
  /** Answers sent while the run that wrote them still went on, with its tools. */
  #unfinished: EntryRecord[] = [];
  readonly #askWatch: AskWatch | undefined;
  #asksJson = "";
  /** Tool tasks by call ID in the current round, for delivering answers. */
  #toolTasks = new Map<string, TaskId>();
  /** Clients told when the conversation is deleted. */
  readonly #gone = new Set<() => void>();
  idleTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(conversation: Conversation, log: Logger, askWatch?: AskWatch) {
    this.#conversation = conversation;
    this.#log = log;
    this.#askWatch = askWatch;
  }

  /** How many questions it waits on now: a channel with any stays open for Core's question index. */
  get waitingCount(): number {
    return this.#live.asks?.length ?? 0;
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
    this.#noteQuestions(value.entries);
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
          ? await this.#entriesAfter(this.#lastEntryId, newest)
          : view.entries.filter((entry) => entry.id > this.#lastEntryId);
      this.#lastEntryId = newest;
      this.#noteQuestions(fresh);
      const items = await this.#items(fresh);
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
    const ended = (await this.#items(entries)).flatMap((item) =>
      item.kind === "assistant" && item.workFinishedAt !== undefined
        ? [{ id: item.id as number, at: item.workFinishedAt }]
        : [],
    );
    if (ended.length === 0) return;
    const done = new Set(ended.map(({ id }) => id));
    this.#unfinished = entries.filter((entry) => !done.has(entry.id));
    this.#broadcast({ type: "finished", items: ended });
  }

  async #items(entries: readonly EntryRecord[], full = false): Promise<Item[]> {
    const runIds = new Set(
      entries.flatMap((entry) =>
        entry.kind === "pi.assistant" && entry.byTaskId !== undefined
          ? [entry.byTaskId]
          : [],
      ),
    );
    const runs =
      runIds.size === 0
        ? undefined
        : await this.#conversation.commit(
            async (tx) =>
              new Map(
                await Promise.all(
                  [...runIds].map(
                    async (id) => [id, await tx.task(id)] as const,
                  ),
                ),
              ),
            context,
          );
    return entries.flatMap<Item>((entry) => {
      const item = toItem(entry, full);
      if (item === undefined) return [];
      if (item.kind !== "assistant" || entry.byTaskId === undefined)
        return [item];
      const run = runs?.get(entry.byTaskId);
      if (run?.kind !== "pi.generation") return [item];
      return [
        {
          ...item,
          ...(run.startedAt === undefined
            ? {}
            : { workStartedAt: run.startedAt }),
          ...(run.endedAt === undefined ? {} : { workFinishedAt: run.endedAt }),
        },
      ];
    });
  }

  #noteQuestions(entries: readonly EntryRecord[]): void {
    for (const entry of entries) {
      const message = entry.model?.[0];
      if (entry.kind !== "pi.assistant" || message?.role !== "assistant")
        continue;
      for (const block of message.content) {
        if (block.type !== "toolCall") continue;
        const question = questionOf(block.name, block.arguments);
        if (question === undefined) continue;
        this.#questions.set(block.id, question);
        const agent =
          block.name === ASK_TOOL ? linkedAgent(block.arguments) : undefined;
        if (agent !== undefined) this.#links.set(block.id, agent);
        if (this.#questions.size > 20) {
          const oldest = this.#questions.keys().next().value ?? "";
          this.#questions.delete(oldest);
          this.#links.delete(oldest);
        }
      }
    }
  }

  /** The question a parked `ask_human` call is waiting on, with its task. */
  waitingAsk(
    callId: string,
  ): { question: AskQuestion; taskId: TaskId } | undefined {
    const parked = this.#live.asks?.find((ask) => ask.callId === callId);
    const question = parked?.question ?? this.#questions.get(callId);
    const taskId = this.#toolTasks.get(callOf(callId));
    return parked !== undefined &&
      question !== undefined &&
      taskId !== undefined
      ? { question, taskId }
      : undefined;
  }

  /** The calls waiting on the owner's answer now. */
  waitingAsks(): { callId: string; taskId: TaskId }[] {
    return (this.#live.asks ?? []).flatMap((ask) => {
      const taskId = this.#toolTasks.get(callOf(ask.callId));
      return taskId === undefined ? [] : [{ callId: ask.callId, taskId }];
    });
  }

  #updateLive(view: ConversationView, broadcast: boolean): void {
    const liveDoc = view.docs["pi.live"] as LiveState | undefined;
    // Model-issued calls and the calls a script made through code mode (`<parent>/<key>`) are both answerable.
    this.#toolTasks = new Map(
      [...(liveDoc?.tools ?? []), ...(liveDoc?.nestedTools ?? [])].flatMap(
        (tool) =>
          tool.taskId === undefined ? [] : [[tool.callId, tool.taskId]],
      ),
    );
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
    // A hook may hold back any call, also one whose tool would ask something itself.
    const held = [
      ...(liveDoc?.tools ?? []),
      ...(liveDoc?.nestedTools ?? []),
    ].flatMap(({ callId, status }) => {
      const ask =
        status === "sleeping" ? this.#askWatch?.held(callId) : undefined;
      return ask === undefined ? [] : [ask];
    });
    const holds = new Map(held.map((ask) => [callOf(ask.callId), ask.callId]));
    const asks = live.tools.flatMap((tool) => {
      if (holds.has(tool.callId)) return [];
      const question = this.#questions.get(tool.callId);
      return tool.status === "sleeping" && question !== undefined
        ? [{ callId: tool.callId, question }]
        : [];
    });
    // A script's `tools.ask_human(...)` has no assistant entry: its question is the call's own arguments.
    const nestedLinks = new Map<string, number>();
    for (const nested of liveDoc?.nestedTools ?? []) {
      if (nested.status !== "sleeping" || holds.has(nested.callId)) continue;
      const question = questionOf(nested.name, nested.arguments);
      if (question === undefined) continue;
      asks.push({ callId: nested.callId, question });
      const agent =
        nested.name === ASK_TOOL ? linkedAgent(nested.arguments) : undefined;
      if (agent !== undefined) nestedLinks.set(nested.callId, agent);
    }
    asks.push(...held);
    if (asks.length > 0) live.asks = asks;
    if (this.#askWatch !== undefined) {
      const sleeping = new Set(
        [...(liveDoc?.tools ?? []), ...(liveDoc?.nestedTools ?? [])].flatMap(
          (tool) =>
            tool.status !== "sleeping"
              ? []
              : [holds.get(tool.callId) ?? tool.callId],
        ),
      );
      const waiting: WaitingAsks = {
        asks: asks.map((ask) => {
          const agent =
            this.#links.get(ask.callId) ?? nestedLinks.get(ask.callId);
          return agent === undefined ? ask : { ...ask, agent };
        }),
        sleeping,
      };
      const json = JSON.stringify([waiting.asks, [...sleeping].sort()]);
      if (json !== this.#asksJson) {
        this.#asksJson = json;
        this.#askWatch.changed(waiting);
      }
    }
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
      else if (event.type === "items" || event.type === "finished")
        early.push(event);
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
    const newestFirst: EntryRecord[] = [];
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
        if (entry.kind !== "pi.system") newestFirst.push(entry);
        if (newestFirst.length >= limit) break scan;
      }
      cursor = page.next;
      exhausted = cursor === undefined;
    } while (cursor !== undefined);
    const items = await this.#items(newestFirst.reverse());
    if (exhausted || lowest === undefined || lowest <= 1) return { items };
    const older = await this.#conversation.entries(
      { maxEntryId: (lowest - 1) as EntryId, order: "descending" },
      1,
      undefined,
      context,
    );
    return older.items.length > 0 ? { items, before: lowest } : { items };
  }

  /**
   * What its context holds, read oldest first: the system prompt as the model sees it (its system messages' sections
   * replayed), the characters of everything else, and the token count of the newest answer that reports usage.
   */
  async contextScan(): Promise<{
    systemChars: number;
    messageChars: number;
    used: number | undefined;
    /** The system prompt's sections as last sent, in order, and the tools offered then. */
    sections: [string, string][];
    tools: string[];
  }> {
    const sections = new Map<string, string>();
    const tools = new Set<string>();
    let messageChars = 0;
    let used: number | undefined;
    let cursor: Cursor | undefined;
    let scanned = 0;
    do {
      const page = await this.#conversation.entries(
        { order: "ascending" },
        200,
        cursor,
        context,
      );
      for (const entry of page.items)
        for (const message of entry.model ?? []) {
          if (message.role === "system") {
            for (const [key, value] of Object.entries(message.sections ?? {}))
              if (value === null) sections.delete(key);
              else sections.set(key, value);
            for (const removed of message.toolsRemoved ?? [])
              tools.delete(removed.name);
            for (const added of message.toolsAdded ?? []) tools.add(added.name);
            continue;
          }
          messageChars += JSON.stringify(message.content).length;
          if (message.role === "assistant") {
            const usage = message.usage;
            const total =
              usage.totalTokens ||
              usage.input + usage.output + usage.cacheRead + usage.cacheWrite;
            if (total > 0) used = total;
          }
        }
      scanned += page.items.length;
      cursor = page.next;
    } while (cursor !== undefined && scanned < 5_000);
    let systemChars = 0;
    for (const value of sections.values()) systemChars += value.length;
    return {
      systemChars,
      messageChars,
      used,
      sections: [...sections.entries()],
      tools: [...tools],
    };
  }

  /**
   * What the person and the agent said after entry `after`, oldest first, whole: user messages and answer text, no
   * tool calls, tool output or thinking. For the conversation search index.
   */
  async transcript(
    after: number,
    limit: number,
  ): Promise<
    {
      id: number;
      role: "user" | "assistant";
      text: string;
      at: number | undefined;
    }[]
  > {
    const page = await this.#conversation.entries(
      { minEntryId: (after + 1) as EntryId, order: "ascending" },
      limit,
      undefined,
      context,
    );
    return page.items.flatMap((entry) => {
      const item = toItem(entry, true);
      const message = entry.model?.[0] as { timestamp?: number } | undefined;
      const at = message?.timestamp;
      const text =
        item?.kind === "user"
          ? item.text.text
          : item?.kind === "assistant"
            ? item.blocks
                .flatMap((block) =>
                  block.type === "text" ? [block.text.text] : [],
                )
                .join("\n")
            : "";
      // An entry with nothing to index still moves the index past it.
      return [
        {
          id: entry.id,
          role:
            item?.kind === "user" ? ("user" as const) : ("assistant" as const),
          text: text.trim(),
          at,
        },
      ];
    });
  }

  /** Every item with its texts whole, oldest first. */
  async everything(): Promise<Item[]> {
    const items: Item[] = [];
    let after = 0;
    for (;;) {
      const page = await this.#conversation.entries(
        { minEntryId: (after + 1) as EntryId, order: "ascending" },
        200,
        undefined,
        context,
      );
      const last = page.items.at(-1);
      if (last === undefined) return items;
      items.push(...(await this.#items(page.items, true)));
      after = last.id;
    }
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
    return entry === undefined
      ? undefined
      : (await this.#items([entry], true))[0];
  }

  /**
   * Sends a message from `from`. The client ID is Durable's request ID, so a retried send finds the first one. The model
   * gets the text in the envelope `from` names; the transcript keeps the text as written and the provenance beside it.
   * Images are fitted to the model's limits first, with notes for the model on what changed or was left out.
   */
  async send(
    message: SendMessage,
    from: Provenance,
    images?: ImageProcessor,
    /** What the model gets instead of the text, such as a skill put in by `/skill:name`; the owner still sees the text. */
    modelText?: string,
    /** Notices of Core's own the model gets beside the message. */
    notices: readonly string[] = [],
    /** Where the files it carries are kept. */
    files: readonly string[] = [],
  ): Promise<SendResult> {
    const data: UserEntryData = {
      text: message.text,
      clientId: message.clientId,
      from,
      ...(files.length === 0 ? {} : { files: [...files] }),
      ...(message.card === undefined ? {} : { card: message.card }),
      ...(message.selection === undefined
        ? {}
        : { selection: message.selection }),
    };
    const notes = files.map((path) => `Attached file: ${path}`);
    const blocks: ImageContent[] = [];
    for (const image of message.images ?? []) {
      const bytes = Buffer.from(image.data, "base64");
      if (images === undefined) {
        blocks.push({
          type: "image",
          data: image.data,
          mimeType: image.mimeType,
        });
        continue;
      }
      const fitted = await fitImage(
        bytes,
        image.mimeType,
        imageLimits(undefined),
        images,
      );
      if (fitted.kind === "fitted") {
        blocks.push(fitted.image);
        notes.push(...fitted.notes);
      } else notes.push(fitted.note);
    }
    const body = [
      modelText ?? message.text,
      ...notes.map((note) => `(${note})`),
    ]
      .filter((part) => part !== "")
      .join("\n\n");
    // A quote of the owner's original request travels beside the message as a notice, never inside it.
    const text = [envelope(from, body), referenceNotice(from), ...notices]
      .filter((part) => part !== undefined)
      .join("\n");
    const content: string | (TextContent | ImageContent)[] =
      (message.images?.length ?? 0) > 0
        ? [{ type: "text" as const, text }, ...blocks]
        : text;
    const submission = await this.#conversation.submit(
      {
        type: "input",
        content,
        requestId: message.clientId,
        entry: userEntry(data),
        whenBusy: message.mode === "steer" ? "steer" : "followUp",
      },
      context,
    );
    const record = await submission.status(context);
    return { submissionId: submission.id, status: record.status };
  }

  /** Image `n` of user message `entryId`, or undefined. */
  async image(
    entryId: number,
    n: number,
  ): Promise<{ mimeType: string; bytes: Buffer } | undefined> {
    const page = await this.#conversation.entries(
      { minEntryId: entryId as EntryId, maxEntryId: entryId as EntryId },
      1,
      undefined,
      context,
    );
    const content = page.items[0]?.model?.[0]?.content;
    if (!Array.isArray(content)) return undefined;
    const image = content.filter(
      (block): block is ImageContent => block.type === "image",
    )[n];
    return image === undefined
      ? undefined
      : { mimeType: image.mimeType, bytes: Buffer.from(image.data, "base64") };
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

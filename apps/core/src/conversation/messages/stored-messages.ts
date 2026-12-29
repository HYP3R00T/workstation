// Reads what is stored of a conversation: its messages in pages, one item or all of them, what its context holds, and an
// image that was sent.
import type { Item, Page } from "@workstation/protocol";
import type { ImageContent } from "../../models/engine/ai.ts";
import type {
  Conversation,
  Cursor,
  EntryId,
  EntryRecord,
} from "../../models/engine/durable.ts";
import { toItem } from "../../models/engine/mapping.ts";
import { context } from "../host/part.ts";

export class StoredMessages {
  readonly #conversation: Conversation;

  constructor(conversation: Conversation) {
    this.#conversation = conversation;
  }

  /** Entries as clients get them, each answer with when its work began and ended. */
  async items(entries: readonly EntryRecord[], full = false): Promise<Item[]> {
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

  /** Everything after entry `after`, up to `through`. */
  async after(after: number, through: number): Promise<EntryRecord[]> {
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
    const items = await this.items(newestFirst.reverse());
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
      items.push(...(await this.items(page.items, true)));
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
      : (await this.items([entry], true))[0];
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
}

// The open conversation, and how each event of the live line changes it.
import type { Item, Live, Page, ServerEvent } from "@workstation/protocol";

export type Chat = {
  id: number;
  /** Oldest first. */
  items: readonly Item[];
  /** Where the next older page ends; undefined at the start of the conversation. */
  before: number | undefined;
  live: Live;
  /** The answer being written. */
  text: { generation: string; text: string } | undefined;
};

/** `items` with `added`, each once. What is new replaces what is there. */
export function merged(
  items: readonly Item[],
  added: readonly Item[],
): readonly Item[] {
  if (added.length === 0) return items;
  const all = new Map(items.map((item) => [item.id, item]));
  for (const item of added) all.set(item.id, item);
  return [...all.values()].sort((a, b) => a.id - b.id);
}

export const withOlder = (chat: Chat, page: Page): Chat => ({
  ...chat,
  items: merged(page.items, chat.items),
  before: page.before,
});

/** The chat after an event, or `lost` when a part of the answer is missing: then only a new line tells it whole. */
export function changed(
  chat: Chat | undefined,
  event: ServerEvent,
): Chat | undefined | "lost" {
  if (event.type === "snapshot") {
    const { conversationId: id, page, live, text } = event;
    // What was loaded before stays when it reaches as far as what comes now.
    const newest = chat?.id === id ? (chat.items.at(-1)?.id ?? 0) : 0;
    const joins = page.before !== undefined && newest >= page.before;
    return {
      id,
      items: joins && chat ? merged(chat.items, page.items) : page.items,
      before: joins && chat ? chat.before : page.before,
      live,
      text:
        text === undefined
          ? undefined
          : { generation: text.generation, text: text.text },
    };
  }
  if (chat === undefined) return chat;
  switch (event.type) {
    case "items":
      return { ...chat, items: merged(chat.items, event.items) };
    case "finished": {
      const ends = new Map(event.items.map(({ id, at }) => [id, at]));
      return {
        ...chat,
        items: chat.items.map((item) => {
          const at = ends.get(item.id);
          return item.kind === "assistant" && at !== undefined
            ? { ...item, workFinishedAt: at }
            : item;
        }),
      };
    }
    case "live":
      return {
        ...chat,
        live: event.live,
        text: event.live.generation === undefined ? undefined : chat.text,
      };
    case "text": {
      const { generation, offset, text } = event.text;
      if (offset === 0) return { ...chat, text: { generation, text } };
      return chat.text?.generation === generation &&
        chat.text.text.length === offset
        ? { ...chat, text: { generation, text: chat.text.text + text } }
        : "lost";
    }
    default:
      return chat;
  }
}

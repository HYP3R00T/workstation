// The chats of the Claude app and of ChatGPT are on their servers, not on this computer. Both give the owner a copy of
// their data, which they unpack into `conversations/imports/` in their own folder: conversations.json, or several of that name.
import { readFile } from "node:fs/promises";
import {
  files,
  type Line,
  moment,
  type Reader,
  record,
  type Said,
  string,
  type Talk,
  textOf,
} from "./reader.ts";

const FILE = /^conversations.*\.json$/;
/** A longer text than this does not fit into one string. */
const MOST_BYTES = 500_000_000;

const list = (value: unknown): Line[] =>
  Array.isArray(value) ? value.map(record) : [];

/** Seconds, as ChatGPT counts. */
const seconds = (value: unknown) =>
  typeof value === "number" ? value * 1000 : 0;

type Form = {
  /** Whether a chat is of this program. */
  is(chat: Line): boolean;
  about(chat: Line): Pick<Talk, "id" | "title" | "startedAt" | "changedAt">;
  said(chat: Line): Said[];
};

const FORMS: Record<"claude" | "chatgpt", Form> = {
  claude: {
    is: (chat) => Array.isArray(chat.chat_messages),
    about: (chat) => ({
      id: String(chat.uuid),
      title: string(chat.name),
      startedAt: moment(chat.created_at),
      changedAt: moment(chat.updated_at ?? chat.created_at),
    }),
    said: (chat) =>
      list(chat.chat_messages).map((message, at) => ({
        who: message.sender === "human" ? "owner" : "agent",
        at: moment(message.created_at),
        text: (textOf(message.content) || (string(message.text) ?? "")).trim(),
        place: String(at + 1),
      })),
  },
  chatgpt: {
    is: (chat) => typeof chat.mapping === "object" && chat.mapping !== null,
    about: (chat) => ({
      id: String(chat.conversation_id ?? chat.id),
      title: string(chat.title),
      startedAt: seconds(chat.create_time),
      changedAt: seconds(chat.update_time ?? chat.create_time),
    }),
    said: (chat) =>
      Object.values(record(chat.mapping))
        .map((node) => record(record(node).message))
        .flatMap((message) => {
          const role = record(message.author).role;
          const { parts } = record(message.content);
          if (
            (role !== "user" && role !== "assistant") ||
            !Array.isArray(parts) ||
            record(message.metadata).is_visually_hidden_from_conversation
          )
            return [];
          const text = parts.filter((part) => typeof part === "string");
          return [
            {
              who: role === "user" ? ("owner" as const) : ("agent" as const),
              at: seconds(message.create_time),
              text: text.join("\n").trim(),
            },
          ];
        })
        .sort((a, b) => a.at - b.at)
        .map((one, at) => ({ ...one, place: String(at + 1) })),
  },
};

async function chats(path: string): Promise<Line[]> {
  try {
    return list(JSON.parse(await readFile(path, "utf8")));
  } catch {
    return [];
  }
}

export function exported(
  program: "claude" | "chatgpt",
  folder: string,
): Reader {
  const form = FORMS[program];
  const all = async () =>
    (await files(folder, 3, (name) => FILE.test(name))).filter(
      ({ stats }) => stats.size < MOST_BYTES,
    );
  const talks = async (since: number) => {
    const byId = new Map<string, Talk>();
    for (const { path } of await all())
      for (const chat of await chats(path)) {
        if (!form.is(chat)) continue;
        const talk = { program, path, ...form.about(chat) };
        // A later copy has the earlier chats too.
        if (
          talk.changedAt > since &&
          talk.changedAt >= (byId.get(talk.id)?.changedAt ?? 0)
        )
          byId.set(talk.id, talk);
      }
    return [...byId.values()];
  };
  return {
    program,
    there: async () => (await talks(0)).length > 0,
    talks,
    async *said({ path, id }) {
      const chat = (await chats(path)).find(
        (one) => form.is(one) && form.about(one).id === id,
      );
      if (chat !== undefined)
        yield* form.said(chat).filter(({ text }) => text !== "");
    },
  };
}

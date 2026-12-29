// The chats of the Claude app and of ChatGPT are on their servers, not on this computer. Both give the owner a copy of
// their data, which they unpack into `conversations/imports/` in their own folder: conversations.json, or several of that name.
import { createReadStream, type Stats } from "node:fs";
import { open } from "node:fs/promises";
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
/** A longer chat than this holds pictures, not what somebody wrote. */
const LONGEST_CHAT = 64_000_000;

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

const QUOTE = 34;
const BACKSLASH = 92;
const OPEN = new Set([91, 123]);
const CLOSE = new Set([93, 125]);

/** Where each chat is in a file. The file is one list, and can be longer than fits into a text. */
async function* parts(
  path: string,
): AsyncGenerator<{ from: number; bytes: Buffer }> {
  let depth = 0;
  let quoted = false;
  let escaped = false;
  let before = 0;
  let from = 0;
  let held: Buffer[] = [];
  for await (const chunk of createReadStream(path, {
    highWaterMark: 256 * 1024,
  }) as AsyncIterable<Buffer>) {
    let begun = 0;
    for (let at = 0; at < chunk.length; at += 1) {
      const byte = chunk[at] as number;
      if (escaped) escaped = false;
      else if (quoted) {
        if (byte === BACKSLASH) escaped = true;
        else if (byte === QUOTE) quoted = false;
      } else if (byte === QUOTE) quoted = true;
      else if (OPEN.has(byte)) {
        depth += 1;
        if (depth === 2) {
          from = before + at;
          begun = at;
        }
      } else if (CLOSE.has(byte)) {
        depth -= 1;
        if (depth === 1) {
          held.push(chunk.subarray(begun, at + 1));
          if (before + at - from < LONGEST_CHAT)
            yield { from, bytes: Buffer.concat(held) };
          held = [];
        }
      }
    }
    before += chunk.length;
    if (depth > 1 && before - from < LONGEST_CHAT)
      held.push(chunk.subarray(begun));
    else held = [];
  }
}

/** A chat, with where it is in its file. */
type Kept = Talk & { from: number; length: number };

const parse = (bytes: Buffer): Line => {
  try {
    return record(JSON.parse(bytes.toString()));
  } catch {
    return {};
  }
};

/** Which chats a file has. It keeps where they are, not what was said, and looks again when the file changed. */
function contents(program: "claude" | "chatgpt") {
  const form = FORMS[program];
  const known = new Map<string, { version: string; chats: Promise<Kept[]> }>();
  const look = async (path: string) => {
    const chats: Kept[] = [];
    try {
      for await (const { from, bytes } of parts(path)) {
        const chat = parse(bytes);
        if (form.is(chat))
          chats.push({
            ...{ program, path, from, length: bytes.length },
            ...form.about(chat),
          });
      }
    } catch {
      // Gone meanwhile: what was found is not there either.
    }
    return chats;
  };
  return (path: string, { size, mtimeMs }: Stats) => {
    const version = `${size} ${mtimeMs}`;
    const there = known.get(path);
    if (there?.version === version) return there.chats;
    const chats = look(path);
    known.set(path, { version, chats });
    return chats;
  };
}

/** The part of a file that has one chat. */
async function chatAt(path: string, from: number, length: number) {
  const file = await open(path).catch(() => undefined);
  if (file === undefined) return {};
  try {
    const bytes = Buffer.alloc(length);
    await file.read(bytes, 0, length, from);
    return parse(bytes);
  } finally {
    await file.close();
  }
}

export function exported(
  program: "claude" | "chatgpt",
  folder: string,
): Reader {
  const form = FORMS[program];
  const chatsOf = contents(program);
  const talks = async (since: number) => {
    const byId = new Map<string, Kept>();
    // A later copy has the earlier chats too.
    for (const { path, stats } of await files(folder, 3, (name) =>
      FILE.test(name),
    ))
      for (const chat of await chatsOf(path, stats))
        if (
          chat.changedAt > since &&
          chat.changedAt >= (byId.get(chat.id)?.changedAt ?? 0)
        )
          byId.set(chat.id, chat);
    return [...byId.values()];
  };
  return {
    program,
    there: async () => (await talks(0)).length > 0,
    talks,
    async *said(talk) {
      const { path, from, length } = talk as Kept;
      const chat = await chatAt(path, from, length);
      if (form.is(chat))
        yield* form.said(chat).filter(({ text }) => text !== "");
    },
  };
}

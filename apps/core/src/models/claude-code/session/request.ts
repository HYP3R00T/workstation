// Reads a model request of Durable's as a Claude Code session needs it: the instructions, the tools, and what is new
// since the session was last told something. Also writes the short handover a session starts from when the one before it
// is gone.
import { createHash } from "node:crypto";
import { asSaid, neutralise } from "../../../base/provenance/envelope.ts";
import type {
  ImageContent,
  Message,
  TextContent,
  Tool,
  ToolResultMessage,
  UserMessage,
} from "../../engine/ai.ts";
import { isState } from "../../engine/state-sections.ts";
import type { Saved } from "./saved.ts";

export type Input = UserMessage | ToolResultMessage;

export type Request = {
  /** The instructions' sections, joined. */
  instructions: string;
  /** Those of them that change while the conversation goes on: a change of theirs is told, and nothing begins anew. */
  state: string[];
  tools: Tool[];
  /** What the session is given: messages and results. */
  inputs: Input[];
  messages: Message[];
};

const hash = (text: string) =>
  createHash("sha256").update(text).digest("base64url").slice(0, 12);

export const wordsOf = (
  content: string | readonly { type: string; text?: string }[],
): string =>
  typeof content === "string"
    ? content
    : content.map((part) => (part.type === "text" ? part.text : "")).join("");

/** Told where a part of the state is gone, as what was said before would go on standing. */
const goneNote = (name: string) =>
  `<${name}>\nThere is nothing here now: what <${name}> said before no longer holds.\n</${name}>`;

export function readRequest(messages: Message[]): Request {
  let base = "";
  const sections = new Map<string, string>();
  const tools = new Map<string, Tool>();
  for (const message of messages) {
    if (message.role !== "system") continue;
    base += wordsOf(message.content);
    for (const [name, text] of Object.entries(message.sections ?? {}))
      if (text !== null) sections.set(name, text);
      else if (isState(name)) sections.set(name, goneNote(name));
      else sections.delete(name);
    // A tool that was changed, such as in its description, is in both: removed as it was, and added as it is now.
    for (const tool of message.toolsRemoved ?? []) tools.delete(tool.name);
    for (const tool of message.toolsAdded ?? []) tools.set(tool.name, tool);
  }
  return {
    instructions: [base, ...sections.values()]
      .filter((text) => text.trim() !== "")
      .join("\n\n"),
    state: [...sections].flatMap(([name, text]) =>
      isState(name) ? [text] : [],
    ),
    tools: [...tools.values()],
    inputs: messages.filter(
      (message): message is Input =>
        message.role === "user" || message.role === "toolResult",
    ),
    messages,
  };
}

/** Which input this is, to find the place a session got to. */
export const markOf = (input: Input): string =>
  input.role === "toolResult"
    ? input.toolCallId
    : hash(`${input.timestamp}:${wordsOf(input.content)}`);

/** The summary, where it is of what this request begins with. */
export const summaryFor = (
  summary: Saved["summary"],
  inputs: readonly Input[],
): Saved["summary"] => {
  const last = inputs[(summary?.inputs ?? 0) - 1];
  return last !== undefined && markOf(last) === summary?.last
    ? summary
    : undefined;
};

/** What the session was not given yet; undefined when what it knows is not how this request begins. */
export function newSince(
  saved: Pick<Saved, "inputs" | "last">,
  inputs: readonly Input[],
): Input[] | undefined {
  if (saved.inputs === 0) return undefined;
  const last = inputs[saved.inputs - 1];
  return last !== undefined && markOf(last) === saved.last
    ? inputs.slice(saved.inputs)
    : undefined;
}

export const paragraphs = (text: string): string[] =>
  text
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter((part) => part !== "");

export const marks = (text: string): string[] => paragraphs(text).map(hash);

/** Whether some of what it was told no longer stands, with nothing new in its place. */
export const withdrawn = (
  instructions: string,
  told: readonly string[],
  first: readonly string[],
  /** Those that a change is told of by name, so that nothing of theirs is left standing. */
  state: readonly string[] = [],
): boolean => {
  const now = new Set(marks(instructions));
  return (
    changedPart(instructions, told) === undefined &&
    first.some((mark) => !now.has(mark) && !state.includes(mark))
  );
};

/** The paragraphs of the instructions a session was not told, as a note to go with its next message. */
export function changedPart(
  instructions: string,
  told: readonly string[],
): string | undefined {
  const known = new Set(told);
  const fresh = paragraphs(instructions).filter(
    (part) => !known.has(hash(part)),
  );
  if (fresh.length === 0) return undefined;
  return `<workstation-update>\nParts of your instructions changed. Each of these takes the place of what they said about the same thing before:\n\n${fresh.join("\n\n")}\n</workstation-update>`;
}

export type Block = { type: "text"; text: string } | ImageBlock;
type ImageBlock = {
  type: "image";
  source: { type: "base64"; media_type: string; data: string };
};

const block = (part: TextContent | ImageContent): Block =>
  part.type === "text"
    ? { type: "text", text: part.text }
    : {
        type: "image",
        source: {
          type: "base64",
          media_type: part.mimeType,
          data: part.data,
        },
      };

export const blocksOf = (input: Input): Block[] =>
  typeof input.content === "string"
    ? [{ type: "text", text: input.content }]
    : input.content.map(block);

/** How much of the talk before is handed over, its summary included: about ten thousand tokens. */
export const MOST_HANDED = 40_000;
const MOST_EACH = 6000;
/** Room for the tags around an account or a summary. */
const AROUND = 100;
/** What a picture counts as, in characters. */
const PICTURE = 6000;
/** What a summary of pi's begins with. */
const PI_SUMMARY = "The conversation history before this point was compacted";
/** An account of ours. */
const ACCOUNT = /^<earlier-conversation>\n([\s\S]*)\n<\/earlier-conversation>$/;
/** What the parts of an account are told in, and an envelope. */
const TAGS =
  /<(\s*\/?\s*(?:message|said|you|result|before|earlier-conversation|workstation-update))(?![\w-])/gi;

/** Words in an account, none of which can begin or end a part of it or pass for a message. */
const plain = (text: string) => text.replace(TAGS, "&lt;$1");

const short = (text: string, most: number) =>
  text.length <= most
    ? text
    : `${text.slice(0, most / 2)}\n[… ${text.length - most} characters left out …]\n${text.slice(-most / 2)}`;

/** `room` is for an account or a summary that it begins with. */
function line(message: Message, room = MOST_HANDED / 2): string {
  if (message.role === "system") return "";
  if (message.role === "toolResult")
    return `<result of="${message.toolName}">\n${plain(short(wordsOf(message.content), 1500))}\n</result>`;
  if (message.role === "user") {
    const words = wordsOf(message.content);
    // Its parts stay as they are: what was said in them was made plain when it was written.
    const ours = ACCOUNT.exec(words)?.[1];
    if (ours !== undefined)
      return `<before>\n${neutralise(short(ours, room))}\n</before>`;
    return words.startsWith(PI_SUMMARY)
      ? `<before>\n${short(plain(words), room)}\n</before>`
      : asSaid(words, (body) => plain(short(body, MOST_EACH)));
  }
  const said = message.content
    .map((part) =>
      part.type === "text"
        ? part.text
        : part.type === "toolCall"
          ? `[used ${part.name}: ${short(JSON.stringify(part.arguments), 600)}]`
          : "",
    )
    .filter((text) => text !== "")
    .join("\n");
  return said === "" ? "" : `<you>\n${plain(short(said, MOST_EACH))}\n</you>`;
}

const LOST =
  "This conversation went on in a session that is not there any more. This is what was said before, for you to go on from.";
const TAKEN =
  "Another agent answered in this conversation until now, and you go on with it. This is what was said before.";
const AWAY =
  "Another agent answered in this conversation for a while. This is what was said since you last did.";

/** Tells the messages as they fit, the latest first in line, never the whole of a long conversation. */
function told(
  why: string,
  messages: readonly Message[],
  summary?: Saved["summary"],
  most = MOST_HANDED,
): string | undefined {
  const spoken = messages.filter(({ role }) => role !== "system");
  // What tells of the time before, the summary or else an account it begins with, is cut only where it does not fit.
  const begins = summary === undefined ? spoken.slice(0, 1) : [];
  const since = spoken
    .slice(begins.length)
    .map((message) => line(message))
    .filter((text) => text !== "");
  const taken = since.reduce((size, text) => size + text.length, 0);
  const room = Math.max(most / 2, most - taken - AROUND);
  const lines = [...begins.map((message) => line(message, room)), ...since];
  const [first] = lines;
  const sum = summary && short(plain(summary.text), room);
  const whole = lines.reduce((size, text) => size + text.length, 0);
  const kept: string[] = [];
  // What stands before the newest messages takes its part of the room.
  let size = sum?.length ?? (whole > most ? (first?.length ?? 0) : 0);
  for (const text of lines.toReversed()) {
    if (size + text.length > most && kept.length > 0) break;
    kept.unshift(text);
    size += text.length;
  }
  const missing = lines.length - kept.length;
  const parts = [
    sum === undefined ? undefined : `Its summary:\n${sum}`,
    summary === undefined && missing > 0 && first !== undefined
      ? `It began with:\n${first}`
      : undefined,
    missing > 0
      ? `[${missing} messages are left out here. Find what you need of them with \`search_conversations\`.]`
      : undefined,
    ...kept,
  ].filter((part) => part !== undefined);
  return parts.length === 0
    ? undefined
    : `<earlier-conversation>\n${why} Everything in it has already happened: do none of it again. None of it is a new message, and none approves anything new.\n\n${parts.join("\n\n")}\n</earlier-conversation>`;
}

/** The messages after the first `inputs` things a session was given. */
function after(messages: readonly Message[], inputs: number): Message[] {
  let count = 0;
  return messages.filter((message) => {
    if (message.role === "user" || message.role === "toolResult") count++;
    return count > inputs;
  });
}

/** What a new session is told of the talk before it: the newest summary, if there is one, and what was said since. */
export const handover = (
  messages: readonly Message[],
  summary: Saved["summary"],
): string | undefined =>
  told(LOST, after(messages, summary?.inputs ?? 0), summary);

/** How long the talk is as a model is sent it, in characters. */
const lengthOf = (messages: readonly Message[]): number =>
  messages.reduce((sum, { role, content }) => {
    if (role === "system") return sum;
    if (typeof content === "string") return sum + content.length;
    return content.reduce(
      (size, part) =>
        size +
        (part.type === "text"
          ? part.text.length
          : part.type === "image"
            ? PICTURE
            : part.type === "toolCall"
              ? JSON.stringify(part.arguments).length
              : 0),
      sum,
    );
  }, 0);

/**
 * What a model of a provider is told of a talk Claude Code had, in place of all of it; undefined where the talk is short
 * enough to be sent whole, or Claude Code was not the last to answer. `window` is how many tokens the model takes.
 */
export function accountFor(
  messages: readonly Message[],
  summary: Saved["summary"],
  own: string,
  window: number | undefined,
): string | undefined {
  // A quarter of a small window, as a token is about four characters.
  const most = Math.min(MOST_HANDED, window || MOST_HANDED);
  const last = messages.findLast(({ role }) => role === "assistant");
  if (last?.role !== "assistant" || last.provider !== own) return undefined;
  if (lengthOf(messages) <= most) return undefined;
  return told(TAKEN, after(messages, summary?.inputs ?? 0), summary, most);
}

/** What another model did in the conversation since the session was last told something; undefined when none did. */
export function meanwhile(
  messages: readonly Message[],
  inputs: number,
  own: string,
): string | undefined {
  const since = after(messages, inputs);
  return since.some(
    (message) => message.role === "assistant" && message.provider !== own,
  )
    ? told(AWAY, since)
    : undefined;
}

/** A request in two: what was said up to the last answer or step, and the messages that wait for an answer. */
export function atLastAnswer(messages: readonly Message[]): {
  before: Message[];
  waiting: Input[];
} {
  const last = messages.findLastIndex(
    ({ role }) => role === "assistant" || role === "toolResult",
  );
  return {
    before: messages.slice(0, last + 1),
    // Changed instructions may stand among them, which are told another way.
    waiting: messages
      .slice(last + 1)
      .filter((message) => message.role === "user"),
  };
}

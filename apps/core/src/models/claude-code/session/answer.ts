// One answer of the model: what Claude Code prints while it works, as the events Pi's engine reads from any provider.
import {
  type Api,
  type AssistantMessage,
  type AssistantMessageEventStream,
  calculateCost,
  type Model,
} from "../../engine/ai.ts";
import { shownAs } from "./names.ts";
import type { Said } from "./said.ts";
import type { Session } from "./session.ts";

type Usage = {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
};
type Event = {
  type: string;
  index?: number;
  message?: { usage?: Usage };
  usage?: Usage;
  content_block?: { type: string; id?: string; name?: string };
  delta?: {
    type?: string;
    text?: string;
    thinking?: string;
    partial_json?: string;
    stop_reason?: string | null;
  };
};
type Part = AssistantMessage["content"][number];
type Call = { id: string; tool: string; json: string };

/** An answer also says which of the accounts gave it, for what each one spent (conversation/usage/ran-on.ts). */
export const emptyAnswer = (
  model: Model<Api>,
  account?: string,
): AssistantMessage & { account?: string } => ({
  ...(account === undefined ? {} : { account }),
  role: "assistant",
  content: [],
  api: model.api,
  provider: model.provider,
  model: model.id,
  stopReason: "stop",
  timestamp: Date.now(),
  usage: {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: 0,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
  },
});

/** What went wrong, in words that say what to do about it. */
export function whyFailed(said: string): string {
  if (/not logged in|\/login|authentication|oauth token/i.test(said))
    return `Claude Code is not signed in. Run \`claude\` in a terminal, sign in there, and send the message again. (${said})`;
  return said === "" ? "Claude Code ended without an answer." : said;
}

export function finish(
  out: AssistantMessageEventStream,
  answer: AssistantMessage,
  reason: AssistantMessage["stopReason"],
  why?: string,
): void {
  answer.stopReason = reason;
  if (reason === "error" || reason === "aborted") {
    if (why !== undefined) answer.errorMessage = why;
    out.push({ type: "error", reason, error: answer });
  } else
    out.push({
      type: "done",
      reason: reason as "stop" | "length" | "toolUse",
      message: answer,
    });
}

/** Puts text into an answer in one piece. */
export function sayWhole(
  out: AssistantMessageEventStream,
  answer: AssistantMessage,
  text: string,
): void {
  out.push({ type: "start", partial: answer });
  answer.content.push({ type: "text", text });
  out.push({ type: "text_start", contentIndex: 0, partial: answer });
  out.push({
    type: "text_delta",
    contentIndex: 0,
    delta: text,
    partial: answer,
  });
  out.push({
    type: "text_end",
    contentIndex: 0,
    content: text,
    partial: answer,
  });
}

/**
 * Follows a session until it asks for steps Workstation shows, or ends its turn. Rounds of steps nobody sees are part of
 * the same answer.
 */
export function follow(
  session: Session,
  model: Model<Api>,
  out: AssistantMessageEventStream,
  done: (reason: AssistantMessage["stopReason"]) => void,
): { stop(): void } {
  const answer = emptyAnswer(model, session.start.account);
  const { usage } = answer;
  /** The answer's parts by their place in the message under way, and the calls being written. */
  let parts = new Map<number, number>();
  let calls = new Map<number, Call>();
  let shown = 0;
  let before = 0;
  let started = false;
  let over = false;

  const end = (reason: AssistantMessage["stopReason"], why?: string) => {
    if (over) return;
    over = true;
    session.listen(undefined);
    usage.cost = calculateCost(model, usage);
    done(reason);
    finish(out, answer, reason, why);
  };
  const count = (given: Usage | undefined) => {
    if (given === undefined) return;
    usage.input = given.input_tokens ?? usage.input;
    usage.cacheRead = given.cache_read_input_tokens ?? usage.cacheRead;
    usage.cacheWrite = given.cache_creation_input_tokens ?? usage.cacheWrite;
    usage.output = before + (given.output_tokens ?? 0);
    usage.totalTokens =
      usage.input + usage.output + usage.cacheRead + usage.cacheWrite;
  };
  const add = (index: number, part: Part): number => {
    const at = answer.content.length;
    parts.set(index, at);
    answer.content.push(part);
    return at;
  };

  const open = (index: number, block: Event["content_block"]) => {
    if (block?.type === "text")
      out.push({
        type: "text_start",
        contentIndex: add(index, { type: "text", text: "" }),
        partial: answer,
      });
    else if (block?.type === "thinking")
      out.push({
        type: "thinking_start",
        contentIndex: add(index, { type: "thinking", thinking: "" }),
        partial: answer,
      });
    else if (block?.type === "tool_use") {
      const { id = "", name = "" } = block;
      const as = shownAs(name, {});
      if (as === undefined) return;
      calls.set(index, { id, tool: name, json: "" });
      out.push({
        type: "toolcall_start",
        contentIndex: add(index, {
          type: "toolCall",
          id,
          name: as.name,
          arguments: {},
        }),
        partial: answer,
      });
    }
  };
  const grow = (index: number, delta: Event["delta"]) => {
    const at = parts.get(index);
    const part = at === undefined ? undefined : answer.content[at];
    if (at === undefined || part === undefined || delta === undefined) return;
    if (part.type === "text" && delta.text !== undefined) {
      part.text += delta.text;
      out.push({
        type: "text_delta",
        contentIndex: at,
        delta: delta.text,
        partial: answer,
      });
    } else if (part.type === "thinking" && delta.thinking !== undefined) {
      part.thinking += delta.thinking;
      out.push({
        type: "thinking_delta",
        contentIndex: at,
        delta: delta.thinking,
        partial: answer,
      });
    } else if (part.type === "toolCall" && delta.partial_json !== undefined) {
      const call = calls.get(index);
      if (call !== undefined) call.json += delta.partial_json;
    }
  };
  const close = (index: number) => {
    const at = parts.get(index);
    const part = at === undefined ? undefined : answer.content[at];
    if (at === undefined || part === undefined) return;
    if (part.type === "text")
      out.push({
        type: "text_end",
        contentIndex: at,
        content: part.text,
        partial: answer,
      });
    else if (part.type === "thinking")
      out.push({
        type: "thinking_end",
        contentIndex: at,
        content: part.thinking,
        partial: answer,
      });
    else {
      const call = calls.get(index);
      if (call === undefined) return;
      const input = argumentsOf(call.json);
      const as = shownAs(call.tool, input);
      if (as === undefined) return;
      const args = as.own
        ? asMeant(
            as.args,
            session.start.tools.find(({ name }) => name === as.name)
              ?.parameters,
          )
        : as.args;
      part.arguments = (
        as.about === undefined ? args : { ...args, description: as.about }
      ) as typeof part.arguments;
      shown++;
      session.announce(call.id, { tool: call.tool, input, own: as.own });
      out.push({
        type: "toolcall_end",
        contentIndex: at,
        toolCall: part,
        partial: answer,
      });
    }
  };

  session.listen((said: Said) => {
    if (over) return;
    if (said.type === "gone") return end("error", whyFailed(said.result ?? ""));
    if (said.type === "result") {
      if (said.is_error === true)
        return end(
          "error",
          whyFailed(said.result ?? said.errors?.join("\n") ?? ""),
        );
      return end(answer.stopReason === "length" ? "length" : "stop");
    }
    const event = said.event as Event | undefined;
    if (event === undefined) return;
    const { index = 0 } = event;
    if (event.type === "message_start") {
      parts = new Map();
      calls = new Map();
      shown = 0;
      before = usage.output;
      count(event.message?.usage);
      if (!started) out.push({ type: "start", partial: answer });
      started = true;
    } else if (event.type === "content_block_start")
      open(index, event.content_block);
    else if (event.type === "content_block_delta") grow(index, event.delta);
    else if (event.type === "content_block_stop") close(index);
    else if (event.type === "message_delta") {
      count(event.usage);
      if (event.delta?.stop_reason === "max_tokens")
        answer.stopReason = "length";
      else answer.stopReason = "stop";
    } else if (event.type === "message_stop" && shown > 0) end("toolUse");
  });
  return { stop: () => end("aborted", "Stopped.") };
}

/** What was meant where a model wrote an object or a list as text, which a small one keeps doing however often it fails. */
export function asMeant(
  args: Record<string, unknown>,
  schema: unknown,
): Record<string, unknown> {
  const { properties = {} } = (schema ?? {}) as {
    properties?: Record<string, { type?: unknown }>;
  };
  return Object.fromEntries(
    Object.entries(args).map(([name, value]) => {
      const type = properties[name]?.type;
      if (typeof value !== "string" || (type !== "object" && type !== "array"))
        return [name, value];
      try {
        const read: unknown = JSON.parse(value);
        const fits =
          type === "array"
            ? Array.isArray(read)
            : typeof read === "object" && read !== null && !Array.isArray(read);
        return [name, fits ? read : value];
      } catch {
        return [name, value];
      }
    }),
  );
}

export function argumentsOf(json: string): Record<string, unknown> {
  try {
    const value = JSON.parse(json === "" ? "{}" : json) as unknown;
    return typeof value === "object" && value !== null
      ? (value as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

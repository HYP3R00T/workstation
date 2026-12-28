// How long Claude keeps a main conversation in its cache between messages: five minutes, which Pi asks for, or an hour.
// Storing for an hour costs 2 times the price of input instead of 1.25, and pays only when the next message comes after
// five minutes but within the hour. So a conversation gets the hour once its last two pauses were that long, and goes
// back to five minutes after a pause of more than an hour. The design note is docs/designs/core-and-protocol.md.

import { baseProvider } from "@workstation/protocol";
import { defineExtension, GenerationTask, hook } from "../engine/durable.ts";

const MINUTE = 60_000;
const SHORT = 5 * MINUTE;
const LONG = 60 * MINUTE;
/** The pauses in a row that say the next one is likely too. */
const PAUSES = 2;

/**
 * Whether the hour is worth its price now. `messages` are the ones about to be sent: an answer's time is when it was
 * asked for, which is also when the cache was last used, so the time between two answers is what the cache has to last.
 */
export function pausesWithinTheHour(
  messages: readonly { role: string; timestamp: number }[],
  now: number,
): boolean {
  const asked = messages
    .filter((message) => message.role === "assistant")
    .map((message) => message.timestamp);
  let pauses = 0;
  for (const [index, at] of asked.entries()) {
    const gap = (asked[index + 1] ?? now) - at;
    if (gap >= LONG) pauses = 0;
    else if (gap >= SHORT) pauses += 1;
  }
  return pauses >= PAUSES;
}

type ModelLike = { provider: string; api: string; id: string };
type Block = Record<string, unknown>;

/** A block with its cache mark, if it has one without a lifetime, set to an hour. */
function marked(block: unknown): unknown {
  if (typeof block !== "object" || block === null) return block;
  const mark = (block as Block).cache_control as Block | null | undefined;
  if (mark?.type !== "ephemeral" || mark.ttl !== undefined) return block;
  return { ...block, cache_control: { ...mark, ttl: "1h" } };
}

/**
 * The request body with every cache mark set to an hour, or undefined when it is not Anthropic's own. All of them,
 * because Anthropic refuses a longer mark after a shorter one.
 */
export function withLongerCache(model: ModelLike, payload: unknown): unknown {
  if (
    baseProvider(model.provider) !== "anthropic" ||
    model.api !== "anthropic-messages" ||
    typeof payload !== "object" ||
    payload === null
  )
    return undefined;
  const body = payload as Block;
  // The request went to another subscription's model (models/usage/subscriptions.ts).
  if (body.model !== model.id) return undefined;
  const all = (blocks: unknown) =>
    Array.isArray(blocks) ? blocks.map(marked) : blocks;
  return {
    ...body,
    ...(body.system === undefined ? {} : { system: all(body.system) }),
    ...(body.tools === undefined ? {} : { tools: all(body.tools) }),
    messages: Array.isArray(body.messages)
      ? body.messages.map((message: Block) => ({
          ...message,
          content: all(message.content),
        }))
      : body.messages,
  };
}

/** `isMain` says whether a conversation is one of the owner's, not a helper's: those end soon and are not returned to. */
export function longerCacheExtension(isMain: (id: number) => boolean) {
  /** The conversations whose request now being made gets the hour. */
  const longer = new Set<string>();
  return defineExtension({
    name: "workstation-longer-cache",
    hooks: [
      hook(GenerationTask, {
        beforeRequest: ({ messages }, api) => {
          const id = String(api.conversationId);
          if (isMain(Number(id)) && pausesWithinTheHour(messages, Date.now()))
            longer.add(id);
          else longer.delete(id);
          return undefined;
        },
        beforeProviderRequest: ({ model, payload }, api) => {
          if (!longer.has(String(api.conversationId))) return undefined;
          const next = withLongerCache(model, payload);
          return next === undefined ? undefined : { payload: next };
        },
      }),
    ],
  });
}

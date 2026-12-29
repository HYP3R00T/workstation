// A hook's file: Markdown with a few fields on top, as agents and skills are written.
//
//   ---
//   description: Keeps my home address out of messages.
//   on: before-prompt
//   do: decision
//   then: ask
//   say: This holds your home address.
//   ---
//   Does this message contain my home address, 12 Elm Street?
//
// `do: command` runs the body in bash with the step as JSON on its input. `do: text` adds the body. `do: decision` asks
// the body as a yes or no question about the step, and on a yes does `then` with the words in `say`.
import {
  HOOK_EVENTS,
  type HookEffect,
  type HookEvent,
} from "@workstation/protocol";
import { parseFrontmatter } from "../../base/shared/frontmatter.ts";

type HookFields = {
  name: string;
  description: string;
  event: HookEvent;
  /** For the two tool events: the tools it is for; empty for every tool. */
  tools: readonly string[];
  timeoutMs: number;
  body: string;
};
export type DecisionHook = HookFields & {
  action: "decision";
  then: Exclude<HookEffect, "change">;
  /** What a yes adds, or its reason. */
  say: string;
};
export type Hook = (HookFields & { action: "command" | "text" }) | DecisionHook;

const TIMEOUT = { standard: 10, most: 120 };

export const mayDo = (event: HookEvent, effect: HookEffect): boolean =>
  (HOOK_EVENTS[event].may as readonly HookEffect[]).includes(effect);

const list = (items: readonly string[]) => items.join(", ");

/** The hook in a file, or why it is not one. */
export function parseHook(
  name: string,
  text: string,
): Hook | { problem: string } {
  const parsed = parseFrontmatter(text);
  if (parsed === undefined)
    return { problem: "It does not start with a --- block of fields." };
  const { fields } = parsed;
  const body = parsed.body.trim();
  if (body === "") return { problem: "There is nothing under its fields." };
  const event = fields.on as HookEvent | undefined;
  if (event === undefined || !Object.hasOwn(HOOK_EVENTS, event))
    return { problem: `"on" is one of ${list(Object.keys(HOOK_EVENTS))}.` };
  const tools = (fields.tools ?? "")
    .split(/[\s,]+/)
    .filter((tool) => tool !== "" && tool !== "*");
  const forTools = event === "before-tool" || event === "after-tool";
  if (fields.tools !== undefined && !forTools)
    return { problem: '"tools" goes with before-tool and after-tool only.' };
  const seconds = Number(fields.timeout ?? TIMEOUT.standard);
  if (!(seconds > 0 && seconds <= TIMEOUT.most))
    return { problem: `"timeout" is 1 to ${TIMEOUT.most} seconds.` };
  const shared = {
    name,
    description: fields.description?.trim() ?? "",
    event,
    tools,
    timeoutMs: seconds * 1000,
    body,
  };
  const action = fields.do;
  if (action === "command") return { ...shared, action };
  if (action === "text")
    // On turn-end it would send the agent back after every answer.
    return mayDo(event, "add") && event !== "turn-end"
      ? { ...shared, action }
      : { problem: `A text cannot be added on ${event}.` };
  if (action !== "decision")
    return { problem: '"do" is one of command, text, decision.' };
  // Each run asks a model: not on every tool call.
  if (forTools && tools.length === 0)
    return { problem: 'A decision about tools names them in "tools".' };
  const { then } = fields;
  if (
    (then !== "add" && then !== "stop" && then !== "ask") ||
    !mayDo(event, then)
  )
    return {
      problem: `"then" says what a yes does. On ${event} it is one of ${list(HOOK_EVENTS[event].may.filter((effect) => effect !== "change")) || "nothing, so a decision has no use there"}.`,
    };
  const say = fields.say?.trim() ?? "";
  if (say === "")
    return { problem: '"say" gives the words a yes adds or its reason.' };
  return { ...shared, action, then, say };
}

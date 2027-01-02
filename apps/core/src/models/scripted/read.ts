// Reading the request a scripted model gets: the last message, the prompt, the tools offered and the results so far.
import { unwrap } from "../../base/provenance/envelope.ts";
import type { Message } from "../engine/ai.ts";
import { isState } from "../engine/state-sections.ts";

/** A message's text; a user message's without the envelope Core put it in, which the stub's routes would not match. */
export function textOf(message: Message): string {
  if (typeof message.content === "string") return unwrap(message.content);
  return unwrap(
    message.content
      .map((block) => (block.type === "text" ? block.text : ""))
      .join(""),
  );
}

/** The system prompt as the model sees it: every system message's sections, replayed in order. */
export function systemText(messages: readonly Message[]): string {
  const sections = new Map<string, string>();
  for (const message of messages) {
    if (message.role !== "system" || message.sections === undefined) continue;
    for (const [key, value] of Object.entries(message.sections)) {
      if (value === null) sections.delete(key);
      else sections.set(key, value);
    }
  }
  return sections.size === 0
    ? "There is no system prompt."
    : [...sections.values()].join("\n\n");
}

/** Only the agent's own instructions: the `instructions` section of the system prompt, and those on how things are now. */
export function instructionsText(messages: readonly Message[]): string {
  const sections = new Map<string, string>();
  for (const message of messages) {
    if (message.role !== "system") continue;
    for (const [key, value] of Object.entries(message.sections ?? {}))
      if (value === null) sections.delete(key);
      else if (key === "instructions" || isState(key)) sections.set(key, value);
  }
  return [...sections.values()].join("\n\n") || "There are no instructions.";
}

/** The tools the model is offered now: every system message's added and removed tools, replayed in order. */
export function toolsOffered(
  messages: readonly Message[],
): Map<string, { name: string; description: string }> {
  const tools = new Map<string, { name: string; description: string }>();
  for (const message of messages) {
    if (message.role !== "system") continue;
    for (const removed of message.toolsRemoved ?? [])
      tools.delete(removed.name);
    for (const added of message.toolsAdded ?? []) tools.set(added.name, added);
  }
  return tools;
}

/** The message the stub answers: the newest one that is not a system message, nor an assistant message a crash or an error cut off. */
export function lastPrompt(messages: readonly Message[]): Message | undefined {
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index];
    if (message === undefined || message.role === "system") continue;
    if (
      message.role === "assistant" &&
      (message.stopReason === "aborted" || message.stopReason === "error")
    )
      continue;
    return message;
  }
  return undefined;
}

export function lastUserText(messages: readonly Message[]): string {
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index];
    if (message?.role === "user") return textOf(message);
  }
  return "";
}

/** The ask_human results since the last user message. */
export function askResults(messages: readonly Message[]): number {
  let count = 0;
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index];
    if (message?.role === "user") break;
    if (message?.role === "toolResult" && message.toolName === "ask_human")
      count++;
  }
  return count;
}

/** The tool results since the last user message: how many steps have run. */
export function resultsSinceUser(messages: readonly Message[]): number {
  let count = 0;
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index];
    if (message?.role === "user") break;
    if (message?.role === "toolResult") count++;
  }
  return count;
}

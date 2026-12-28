// `#name` in the owner's message: what it means and what an agent adds to a conversation that becomes it (Be). Core
// resolves it next to `/skill:name` and `$name`. `#name text` makes the conversation that agent until changed; a lone
// `#` drops it; an agent whose file says `mode: ask` runs the text as a child instead. The design note is
// docs/designs/agents.md
import type { AgentDef } from "@workstation/protocol";
import { toneText } from "./voice.ts";

export type HashCommand =
  | { kind: "clear" }
  | { kind: "agent"; name: string; rest: string };

/**
 * A message that starts with `#name` (then a space or the end) or is only `#`. A `#` followed by a space is text, so a
 * Markdown heading is not taken for a command.
 */
export function parseHash(text: string): HashCommand | undefined {
  const trimmed = text.trim();
  if (trimmed === "#") return { kind: "clear" };
  const match = /^#([A-Za-z0-9][A-Za-z0-9._-]*)(?:\s+([\s\S]*))?$/.exec(
    trimmed,
  );
  if (match === null) return undefined;
  return {
    kind: "agent",
    // A trailing dot or dash belongs to the sentence, not the name.
    name: (match[1] ?? "").replace(/[.-]+$/, ""),
    rest: match[2]?.trim() ?? "",
  };
}

/** Who an agent is, as its instructions say it: the first lines of what it adds to a conversation or a child's task. */
export function agentIntro(
  agent: Pick<AgentDef, "name" | "description" | "tone" | "instructions">,
): string {
  const tone = toneText(agent.tone);
  return [
    `You are the ${agent.name} agent: ${agent.description.replace(/\s+/g, " ").trim()}`,
    ...(tone === undefined ? [] : [tone]),
    ...(agent.instructions === "" ? [] : ["", agent.instructions]),
  ].join("\n");
}

/** What a conversation that becomes the agent gets after its own instructions: the agent's, then the skills it lists. */
export function beInstructions(
  own: string,
  agent: Pick<AgentDef, "name" | "description" | "tone" | "instructions">,
  skills: readonly string[],
): string {
  return [own, agentIntro(agent), ...skills]
    .filter((part) => part !== "")
    .join("\n\n");
}

/** The message the model gets for `#name text` when the agent runs as a child: it hands the text to the `agent` tool. */
export function askMessage(name: string, text: string): string {
  return [
    `Hand this to the "${name}" agent: call the agent tool with agent "${name}" and the whole request below as the task, then give me its answer. If it cannot run, say so instead of answering in its place.`,
    "",
    text,
  ].join("\n");
}

/**
 * The model a `model` line names among the models the owner can use: a full `provider/id`, a bare id, or a word such
 * as `sonnet` that is part of one id (the newest such id wins). `inherit` and nothing name no model. A file written on
 * one program names the same model on the other, where another provider has it.
 */
export function matchModel<T extends { provider: string; id: string }>(
  wanted: string | undefined,
  available: readonly T[],
): T | undefined {
  const value = wanted?.trim();
  if (value === undefined || value === "" || value === "inherit")
    return undefined;
  const exact =
    available.find((model) => `${model.provider}/${model.id}` === value) ??
    available.find((model) => model.id === value);
  if (exact !== undefined) return exact;
  const bare = value.split("/").at(-1) ?? value;
  const elsewhere = available.find((model) => model.id === bare);
  if (elsewhere !== undefined) return elsewhere;
  const word = value.toLowerCase();
  return available
    .filter((model) => model.id.toLowerCase().includes(word))
    .sort((a, b) => b.id.localeCompare(a.id))[0];
}

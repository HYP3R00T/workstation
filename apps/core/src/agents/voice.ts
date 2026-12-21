// How an agent speaks: its `tone` and name, as text in its instructions. `concise`, `friendly` and `formal` have
// canned wording; any other tone is free text and is used as written. The design note is
// docs/discovery/agents-registry-and-modes.md, section 7.
import type { AgentDef } from "@workstation/protocol";

export const TONES: Record<string, string> = {
  concise: "Keep your answers short and to the point. Skip preamble.",
  friendly: "Talk in a warm, relaxed and encouraging way.",
  formal: "Talk in a precise, professional and measured way.",
};

/** The line a tone becomes: the canned wording of a known tone, else the text as written. */
export function toneText(tone: string | undefined): string | undefined {
  const text = tone?.trim();
  if (text === undefined || text === "") return undefined;
  return TONES[text.toLowerCase()] ?? text;
}

/** How an agent reads in its instructions: who it is, its tone, then its own words. */
export function voiceText(
  agent: Pick<AgentDef, "name" | "tone" | "instructions">,
): string {
  const tone = toneText(agent.tone);
  return [
    `You speak as ${agent.name}. Always call yourself ${agent.name}.`,
    ...(tone === undefined ? [] : [tone]),
    ...(agent.instructions === "" ? [] : [agent.instructions]),
  ].join("\n");
}

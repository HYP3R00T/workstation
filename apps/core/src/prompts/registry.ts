// Texts Workstation writes to models outside the owner's instruction layers, each with a name and a default kept here.
// The owner can replace one for the whole machine; Core stores the override with a hash of the default it replaced,
// so a later Workstation whose default differs can say so. Variables are written `{name}`. The design note is
// docs/discovery/advanced-controls-skills-workflows.md, section 3.
import { createHash } from "node:crypto";
import type { PromptInfo } from "@workstation/protocol";

export type PromptDefault = {
  id: string;
  title: string;
  /** Where the text is used, in a sentence. */
  where: string;
  text: string;
  /** The `{name}` variables filled in where it is used. */
  variables?: readonly string[];
};

export const PROMPT_DEFAULTS = [
  {
    id: "skills.preface",
    title: "Skills list",
    where:
      "Above the list of skills in the system prompt, while load_skill is on.",
    text: "Skills are folders of instructions for particular tasks. When a task matches a skill's description, load it with the load_skill tool before you start, and follow it. Paths in a skill are relative to its folder.",
  },
  {
    id: "compaction.instructions",
    title: "Summary instructions",
    where:
      "Given to the summarizer when you summarize older messages yourself (/compact without words of your own). Automatic summaries use Durable's own prompt.",
    text: "",
  },
  {
    id: "reset.handoff",
    title: "Handoff after a new context",
    where:
      "The note a conversation starts its new context with after /reset, when you give none.",
    text: "",
  },
  {
    id: "subagent.preface",
    title: "Subagent task preface",
    where: "Put before the task the agent hands to a subagent.",
    text: "",
    variables: ["task"],
  },
  {
    id: "check.failed",
    title: "Failed check",
    where: "Sent back to the agent when a project's check after edits fails.",
    text: "The check `{command}` failed after your changes (exit code {exitCode}). Fix what broke. Its output:\n\n{output}",
    variables: ["command", "exitCode", "output"],
  },
  {
    id: "reminder.delivery",
    title: "Reminder",
    where: "The message a reminder arrives as.",
    text: "Reminder you set earlier: {text}",
    variables: ["text"],
  },
  {
    id: "review.prompt",
    title: "Review before the answer stands",
    where:
      "Sent once after a final answer while the review hook is on (Advanced › Hooks).",
    text: "Before this answer stands, check it against the request: is anything wrong, missing or unclear? If so, correct it and give the whole corrected answer. If not, repeat the answer as it is.",
  },
  {
    id: "title.prompt",
    title: "Conversation titles",
    where:
      "The system prompt of the title model, when one is chosen in Preferences, followed by the first message.",
    text: "Name this conversation from its first message. Answer with only the title: at most 8 words, no quotes, no full stop, in the message's language.",
  },
] as const satisfies readonly PromptDefault[];

export type PromptId = (typeof PROMPT_DEFAULTS)[number]["id"];

/** An owner's override, with the hash of the default it was written over. */
export type PromptOverride = { text: string; base: string };

export const hashText = (text: string): string =>
  createHash("sha256").update(text).digest("hex").slice(0, 16);

/** The texts in effect: defaults, with the owner's overrides over them. Read where each text is used. */
export class PromptTexts {
  overrides: Readonly<Record<string, PromptOverride>> = {};

  isPrompt(id: string): id is PromptId {
    return PROMPT_DEFAULTS.some((item) => item.id === id);
  }

  defaultOf(id: PromptId): string {
    return PROMPT_DEFAULTS.find((item) => item.id === id)?.text ?? "";
  }

  /** The text in effect, with `{name}` variables filled in. */
  text(id: PromptId, variables: Record<string, string> = {}): string {
    const raw = this.overrides[id]?.text ?? this.defaultOf(id);
    return raw.replace(/\{(\w+)\}/g, (whole, name: string) =>
      Object.hasOwn(variables, name) ? (variables[name] ?? "") : whole,
    );
  }
}

/** The machine's texts. Core sets the overrides when it opens and after each change; tasks read them when they run. */
export const prompts = new PromptTexts();

/** Every text as Preferences shows it: in effect, changed, and whether its default moved since the owner's text. */
export function promptInfos(
  overrides: Readonly<Record<string, PromptOverride>>,
): PromptInfo[] {
  return PROMPT_DEFAULTS.map((item) => {
    const own = overrides[item.id];
    return {
      id: item.id,
      title: item.title,
      where: item.where,
      default: item.text,
      text: own?.text ?? item.text,
      changed: own !== undefined,
      defaultChanged: own !== undefined && own.base !== hashText(item.text),
      variables: [...("variables" in item ? item.variables : [])],
    };
  });
}

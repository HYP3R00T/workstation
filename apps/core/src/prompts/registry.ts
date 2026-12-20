// Texts Workstation writes to models outside the owner's instruction layers, each with a name and a fixed text kept
// here. Variables are written `{name}`. Whoever wants other wording writes their own instructions or skills.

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
    where: "Above the list of skills in the system prompt.",
    text: "Skills are folders of instructions for particular tasks, listed below under the folder they are in. When a task matches a skill's description, read `<skill>/SKILL.md` in that folder with the read tool before you start, and follow it. Paths in a skill are relative to its own folder.",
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
    where:
      "Put before the task the agent hands to another agent with the agent tool.",
    text: "",
    variables: ["task"],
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

/** The texts, with `{name}` variables filled in where each is used. */
export class PromptTexts {
  defaultOf(id: PromptId): string {
    return PROMPT_DEFAULTS.find((item) => item.id === id)?.text ?? "";
  }

  text(id: PromptId, variables: Record<string, string> = {}): string {
    return this.defaultOf(id).replace(/\{(\w+)\}/g, (whole, name: string) =>
      Object.hasOwn(variables, name) ? (variables[name] ?? "") : whole,
    );
  }
}

export const prompts = new PromptTexts();

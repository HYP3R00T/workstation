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
    text: "Skills are folders of instructions for particular tasks. When a task matches a skill's description, read its SKILL.md with the read tool before you start, and follow it. Paths in a skill are relative to its folder.",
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
    id: "worker.contract",
    title: "Worker contract",
    where:
      "Added to the instructions of every agent another agent starts (subagents, background agents, a coordinator's workers).",
    text: [
      "You are a worker: another agent started you with a task and reads only your final answer. You cannot ask the owner, and nobody sees your work until you finish.",
      "Do the task as far as you can on your own. When a decision is not yours to make, or you need something only the agent that started you can give, stop and say so under Open instead of guessing.",
      "Before you report a change as done, check it: run the tests, build or type check that cover what you changed, when the project has them, and reread your changes for mistakes and leftovers. A change you could not check is partly done, not done, unless it needs no check (say why).",
      "End your final answer with this report, each label at the start of its own line:",
      "Outcome: done, partly done, or blocked, and in one line why.",
      "Changed: what you changed (files, or commands with lasting effects), or nothing.",
      "Verified: each check you ran and its result, or not verified and why.",
      "Open: each question or decision for the agent that started you, or none.",
    ].join("\n"),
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

// Texts Workstation writes to models besides the owner's instruction layers, each replaceable for the whole machine,
// and the prompt a conversation was last sent. The design note is docs/discovery/advanced-controls-skills-workflows.md,
// section 3.
import { z } from "zod";

/** One named text: `GET /api/prompts`. */
export const PromptInfo = z.object({
  id: z.string(),
  title: z.string(),
  /** Where it is used, in a sentence. */
  where: z.string(),
  /** Workstation's own text; empty means none is sent. */
  default: z.string(),
  /** The text in effect: the owner's when set, else the default. */
  text: z.string(),
  /** The owner replaced it. */
  changed: z.boolean(),
  /** Workstation's default is no longer the one the owner's text replaced. */
  defaultChanged: z.boolean(),
  /** `{name}` variables filled in where it is used. */
  variables: z.array(z.string()),
});
export type PromptInfo = z.infer<typeof PromptInfo>;

export const PromptList = z.object({
  prompts: z.array(PromptInfo),
  /** Workstation's own fixed layer, as a conversation in a project gets it. */
  workstation: z.string(),
  /** The owner's instructions for every conversation. */
  everyone: z.string(),
});
export type PromptList = z.infer<typeof PromptList>;

/** `PUT /api/prompts`: the owner's texts by ID; `null` goes back to the default. An empty text sends nothing. */
export const SetPrompts = z.object({
  prompts: z.record(z.string(), z.string().max(20_000).nullable()),
});
export type SetPrompts = z.infer<typeof SetPrompts>;

/** `GET /api/conversations/:id/prompt`: the system prompt it was last sent, section by section, in order. */
export const FinalPrompt = z.object({
  sections: z.array(z.object({ key: z.string(), text: z.string() })),
  /** The tools it was offered then, by name. */
  tools: z.array(z.string()),
});
export type FinalPrompt = z.infer<typeof FinalPrompt>;

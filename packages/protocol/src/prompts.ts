// What reaches a model besides a conversation's own messages: Workstation's fixed layer and the owner's instructions
// for every conversation, and the prompt a conversation was last sent.
import { z } from "zod";

export const PromptList = z.object({
  /** Workstation's own fixed layer, as a conversation in a project gets it. */
  workstation: z.string(),
  /** The owner's instructions for every conversation. */
  everyone: z.string(),
});
export type PromptList = z.infer<typeof PromptList>;

/** `GET /api/conversations/:id/prompt`: the system prompt it was last sent, section by section, in order. */
export const FinalPrompt = z.object({
  sections: z.array(z.object({ key: z.string(), text: z.string() })),
  /** The tools it was offered then, by name. */
  tools: z.array(z.string()),
});
export type FinalPrompt = z.infer<typeof FinalPrompt>;

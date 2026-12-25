// The prompt a conversation was last sent.
import { z } from "zod";

/** `GET /api/conversations/:id/prompt`: the system prompt it was last sent, section by section, in order. */
export const FinalPrompt = z.object({
  sections: z.array(z.object({ key: z.string(), text: z.string() })),
  /** The tools it was offered then, by name. */
  tools: z.array(z.string()),
});
export type FinalPrompt = z.infer<typeof FinalPrompt>;

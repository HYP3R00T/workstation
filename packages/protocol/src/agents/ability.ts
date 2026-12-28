// What a tool, a skill or a studio says about its own use, for choosing between them.
import { z } from "zod";

/** Read on demand, never part of every prompt: the one-line description is what is always sent. */
export const AbilityCard = z.object({
  /** When it is the right one. */
  use: z.string().max(300).optional(),
  /** When something else is better. */
  avoid: z.string().max(300).optional(),
  /** The tools, skills or studios it goes well with, by name. */
  with: z.array(z.string().max(80)).max(10).optional(),
});

export type AbilityCard = z.infer<typeof AbilityCard>;

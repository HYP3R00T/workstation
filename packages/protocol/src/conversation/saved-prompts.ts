// Messages the owner keeps to send again. In the message box, `/` and the name puts one in.
import { z } from "zod";

export const SavedPrompt = z.object({ name: z.string(), text: z.string() });
export type SavedPrompt = z.infer<typeof SavedPrompt>;

/** `GET /api/saved-prompts`. */
export const SavedPrompts = z.object({ prompts: z.array(SavedPrompt) });
export type SavedPrompts = z.infer<typeof SavedPrompts>;

/** `PUT /api/saved-prompts`. `was` is the name of the one it changes; without it, it is a new one. */
export const SavePrompt = z.object({
  name: z.string().trim().min(1).max(200),
  text: z.string().trim().min(1).max(100_000),
  was: z.string().optional(),
});
export type SavePrompt = z.infer<typeof SavePrompt>;

/** The name as it is typed after `/`: "Weekly report" is `weekly-report`. */
export const promptName = (words: string): string =>
  words
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 48)
    .replace(/^-+|-+$/g, "");

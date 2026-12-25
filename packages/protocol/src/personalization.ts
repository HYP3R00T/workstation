// What every agent knows of the owner, and the sections a coordinator's own instructions are made of.
import { z } from "zod";

export const Personalization = z.object({
  /** What agents call the owner, and Home greets. */
  nickname: z.string().max(60).optional(),
});

export type Personalization = z.infer<typeof Personalization>;

/** `PATCH /api/personalization`: an empty text removes it. */
export const UpdatePersonalization = Personalization;

export type UpdatePersonalization = z.infer<typeof UpdatePersonalization>;

/** Sections merged into one text, each under its title. */
export function mergeSections(
  sections: readonly { title: string; text: string }[],
): string {
  return sections
    .filter((section) => section.text.trim() !== "")
    .map((section) => `## ${section.title}\n${section.text.trim()}`)
    .join("\n\n");
}

/** A section of the owner's own instructions for the coordinator, with a title of its own. */
export const InstructionSection = z.object({
  id: z.string().trim().min(1).max(40),
  title: z.string().trim().min(1, "Give the section a title.").max(80),
  text: z.string().max(20_000),
});

export type InstructionSection = z.infer<typeof InstructionSection>;

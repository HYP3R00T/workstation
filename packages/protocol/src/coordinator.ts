// Athena's profile: her name, her look and the owner's words for her.

import { z } from "zod";
import { Instructions } from "./base.ts";
import { InstructionSection, mergeSections } from "./personalization.ts";
import { ProjectColor } from "./projects.ts";

/** The coordinator's avatar: the seed of a DiceBear "gaze" face, which the web app draws. The same seed is always the same face. */
export const CoordinatorAvatar = z.string().trim().min(1).max(40);

export type CoordinatorAvatar = z.infer<typeof CoordinatorAvatar>;

/** The coordinator's personality: the name it answers to, how it looks, and the owner's instructions in sections. */
export const CoordinatorProfile = z.object({
  name: z.string(),
  avatar: CoordinatorAvatar,
  color: ProjectColor,
  /** The owner's general instructions for it; the coordinator may rewrite these itself. */
  instructions: z.string().optional(),
  /** Sections the owner added, in order. */
  sections: z.array(InstructionSection).optional(),
  /** Her folder (`coordinator/` in the Workstation folder), where persona.md, operating.md, notes.md and topics/ live. */
  folder: z.string().optional(),
  /** operating.md as it is now: how she works, frontmatter and all. */
  operating: z.string().optional(),
  /** Set while an update and her own edits of operating.md both stand in it, where they changed the same lines. */
  operatingClashed: z.boolean().optional(),
});

export type CoordinatorProfile = z.infer<typeof CoordinatorProfile>;

/** The coordinator's own instruction sections, on top of Personalization; an empty one is left out of the merge. */
export function coordinatorSections(
  profile: CoordinatorProfile,
): { id: string; title: string; text: string }[] {
  return [
    {
      id: "instructions",
      title: "Instructions",
      text: profile.instructions ?? "",
    },
    ...(profile.sections ?? []),
  ];
}

/** The coordinator's own sections merged into the one text it is given. */
export function mergeCoordinatorSections(profile: CoordinatorProfile): string {
  return mergeSections(coordinatorSections(profile));
}

/** `PATCH /api/coordinator`: its name, look or instructions. */
export const UpdateCoordinator = z.object({
  name: z.string().trim().min(1, "Give it a name.").max(40).optional(),
  avatar: CoordinatorAvatar.optional(),
  color: ProjectColor.optional(),
  instructions: Instructions.optional(),
  sections: z.array(InstructionSection).max(20).optional(),
  /** operating.md's new text, whole. */
  operating: z.string().max(100_000).optional(),
  /** Replace operating.md with the built-in file as it ships now; the old one stays in the folder's history. */
  resetOperating: z.literal(true).optional(),
});

export type UpdateCoordinator = z.infer<typeof UpdateCoordinator>;

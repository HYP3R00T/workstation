// The owner's personalization: how every agent talks to them, and the text it becomes.
import { z } from "zod";

/** How every agent talks, like ChatGPT's base styles. "default" adds nothing. */
export const PersonalStyle = z.enum([
  "default",
  "efficient",
  "friendly",
  "professional",
  "candid",
]);

export type PersonalStyle = z.infer<typeof PersonalStyle>;

/** Each style's words, as every agent reads them. */
export const STYLE_TEXT: Record<PersonalStyle, string> = {
  default: "",
  efficient:
    "Keep answers short and to the point. Lead with the answer, skip preamble and small talk, and give detail only when asked.",
  friendly:
    "Talk in a warm, relaxed way. Short sentences; encourage without gushing, and never fill silence.",
  professional:
    "Talk in a precise, professional and measured way. Complete sentences, no slang and no jokes.",
  candid:
    "Be direct. Say plainly what you think, including disagreement and what will not work, and give your reasons.",
};

/** A trait turned up or down from the style's own; "default" leaves it to the style. */
export const TraitLevel = z.enum(["less", "default", "more"]);

export type TraitLevel = z.infer<typeof TraitLevel>;

export const PERSONAL_TRAITS = [
  {
    id: "warmth",
    title: "Warm",
    more: "Be warm and personal.",
    less: "Keep warmth to a minimum: plain and neutral.",
  },
  {
    id: "enthusiasm",
    title: "Enthusiastic",
    more: "Show enthusiasm where it fits.",
    less: "Stay calm and understated; no exclamation marks.",
  },
  {
    id: "structure",
    title: "Headers and lists",
    more: "Use headers and lists to organise longer answers.",
    less: "Write in paragraphs; use headers and lists only when the content is a list.",
  },
  {
    id: "emoji",
    title: "Emoji",
    more: "Use emoji now and then.",
    less: "Never use emoji.",
  },
] as const;

/** The owner's personalization: the base every conversation, coordinator and agent starts from. */
export const Personalization = z.object({
  style: PersonalStyle.optional(),
  traits: z
    .object({
      warmth: TraitLevel.optional(),
      enthusiasm: TraitLevel.optional(),
      structure: TraitLevel.optional(),
      emoji: TraitLevel.optional(),
    })
    .optional(),
  /** What agents call the owner. */
  nickname: z.string().max(60).optional(),
  occupation: z.string().max(120).optional(),
  /** Anything else the owner wants every agent to know about them. */
  about: z.string().max(5000).optional(),
});

export type Personalization = z.infer<typeof Personalization>;

/** `PATCH /api/personalization`: the fields to change; an empty text removes it. */
export const UpdatePersonalization = Personalization;

export type UpdatePersonalization = z.infer<typeof UpdatePersonalization>;

/** Personalization as sections every agent reads; an empty one is left out of the merge. */
export function personalSections(
  personal: Personalization | undefined,
): { id: string; title: string; text: string }[] {
  const traits = PERSONAL_TRAITS.flatMap((trait) => {
    const level = personal?.traits?.[trait.id];
    return level === "more"
      ? [trait.more]
      : level === "less"
        ? [trait.less]
        : [];
  });
  const style = STYLE_TEXT[personal?.style ?? "default"];
  const you = [
    personal?.nickname ? `Call the owner ${personal.nickname}.` : "",
    personal?.occupation ? `They work as: ${personal.occupation}.` : "",
    personal?.about ?? "",
  ].filter((line) => line.trim() !== "");
  return [
    {
      id: "style",
      title: "How to talk",
      text: [style, ...traits].filter(Boolean).join("\n"),
    },
    { id: "you", title: "About the owner", text: you.join("\n") },
  ];
}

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

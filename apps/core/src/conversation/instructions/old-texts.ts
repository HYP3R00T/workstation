// Until 2026-12-25 Preferences had a page of traits and facts and a text of instructions, both for every agent. What was
// saved there goes to the coordinator's persona.md once, as sections (coordinators/coordinator-profile.ts, takeOldTexts); the
// owner's name stays a setting.
import type { InstructionSection } from "@workstation/protocol";
import type { WorkspaceState } from "../workspace/workspace.ts";

type Old = {
  instructions?: string | undefined;
  personalization?: {
    style?: string;
    traits?: Record<string, string>;
    nickname?: string;
    occupation?: string;
    about?: string;
  };
};

const STYLES: Record<string, string> = {
  efficient:
    "Keep answers short and to the point. Lead with the answer, skip preamble and small talk, and give detail only when asked.",
  friendly:
    "Talk in a warm, relaxed way. Short sentences; encourage without gushing, and never fill silence.",
  professional:
    "Talk in a precise, professional and measured way. Complete sentences, no slang and no jokes.",
  candid:
    "Be direct. Say plainly what you think, including disagreement and what will not work, and give your reasons.",
};

const TRAITS: Record<string, Record<string, string>> = {
  warmth: {
    more: "Be warm and personal.",
    less: "Keep warmth to a minimum: plain and neutral.",
  },
  enthusiasm: {
    more: "Show enthusiasm where it fits.",
    less: "Stay calm and understated; no exclamation marks.",
  },
  structure: {
    more: "Use headers and lists to organise longer answers.",
    less: "Write in paragraphs; use headers and lists only when the content is a list.",
  },
  emoji: { more: "Use emoji now and then.", less: "Never use emoji." },
};

/** What is still saved from then, as sections of the persona. */
export function oldTexts(state: WorkspaceState): InstructionSection[] {
  const { instructions = "", personalization = {} } = state as Old;
  const { style = "", traits = {}, occupation, about = "" } = personalization;
  const lines = (...parts: (string | undefined)[]) =>
    parts.filter(Boolean).join("\n").trim();
  return [
    {
      id: "how-to-talk",
      title: "How to talk",
      text: lines(
        STYLES[style],
        ...Object.entries(traits).map(
          ([trait, level]) => TRAITS[trait]?.[level],
        ),
      ),
    },
    {
      id: "about-the-owner",
      title: "About the owner",
      text: lines(occupation && `They work as: ${occupation}.`, about),
    },
    {
      id: "standing-instructions",
      title: "Standing instructions",
      text: instructions.trim(),
    },
  ].filter(({ text }) => text !== "");
}

export function withoutOldTexts(state: WorkspaceState): WorkspaceState {
  const { instructions: _, ...rest } = state as WorkspaceState & Old;
  const nickname = state.personalization?.nickname;
  return {
    ...rest,
    personalization: nickname === undefined ? undefined : { nickname },
  };
}

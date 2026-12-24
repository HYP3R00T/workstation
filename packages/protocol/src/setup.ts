// What a conversation is told and has: its instruction layers, the prompt taken apart, and its setup.

import { z } from "zod";
import { AgentState } from "./agent-defs.ts";
import { Instructions } from "./base.ts";
import { InstructionSection } from "./personalization.ts";
import { FolderFile, SkillState } from "./skills.ts";
import { ToolGroup, ToolState } from "./tools.ts";

/**
 * One part of a conversation's instructions, in the order the agent gets them. "workstation" (the base), "profile"
 * (who the agent is here, from its profile's file), "place" (the project, section and folders) and "state" (what
 * changes while it runs) are Core's own; the rest are the owner's, changed with
 * `PUT /api/instructions` (everyone), `PATCH /api/coordinator`, `PATCH /api/projects/:id`, `PATCH /api/sections/:id`
 * or `PATCH /api/conversations/:id`, each with `{ instructions }`.
 */
export const InstructionLayer = z.object({
  level: z.enum([
    "workstation",
    "personal",
    "everyone",
    "profile",
    "coordinator",
    "place",
    "project",
    "section",
    "conversation",
    "state",
  ]),
  /** The project's, section's or conversation's ID, for the levels that have one. */
  id: z.string().optional(),
  /** The project's, section's or profile's name. */
  name: z.string().optional(),
  text: z.string(),
});

export type InstructionLayer = z.infer<typeof InstructionLayer>;

/** What each part of a system prompt is called on screen: Durable's section keys and the instruction layers' levels. */
export const PROMPT_LABELS: Readonly<Record<string, string>> = {
  base: "Base",
  folder_files: "Folder files",
  skills: "Skills",
  agents: "Agents",
  tools_off: "Switched-off tools",
  instructions: "Instructions",
  workstation: "Workstation",
  personal: "Personalization",
  everyone: "For every conversation",
  profile: "Profile",
  coordinator: "Persona",
  place: "Place",
  project: "Project",
  section: "Section",
  conversation: "Conversation",
  state: "State",
  secrets: "Secrets",
};

/** A prompt part's label: its own, or its key in words. */
export function promptLabel(key: string): string {
  return (
    PROMPT_LABELS[key] ??
    key.replace(/[-_]/g, " ").replace(/\b\w/g, (char) => char.toUpperCase())
  );
}

/** `POST /api/prompt-preview`: what the coordinator or a project's Lead would be sent, with unsaved changes applied. */
export const PromptPreviewRequest = z.object({
  target: z.union([
    z.literal("coordinator"),
    z.object({ lead: z.string().min(1) }),
  ]),
  /** Changes not saved yet, applied to this preview only. */
  draft: z
    .object({
      /** The coordinator's persona: general instructions and sections. */
      instructions: z.string().max(100_000).optional(),
      sections: z.array(InstructionSection).max(20).optional(),
      /** The coordinator's operating.md, whole. */
      operating: z.string().max(100_000).optional(),
      /** The project's instructions for every conversation in it, and its Lead's lead.md. */
      projectInstructions: z.string().max(100_000).optional(),
      lead: z.string().max(50_000).optional(),
      /** Tool switches for the conversation itself, over what it has. */
      tools: z.record(z.string(), z.boolean()).optional(),
    })
    .optional(),
});

export type PromptPreviewRequest = z.infer<typeof PromptPreviewRequest>;

/** One part of an assembled prompt, in the order the model gets it. */
export const PromptSegment = z.object({
  /** An instruction layer's level, or a prompt section's key (`folder_files`, `skills`, `agents`, `tools_off`). */
  level: z.string(),
  label: z.string(),
  /** Where it comes from: a file's path, a page ("Personalization"), "code" or "live" (worked out each turn). */
  source: z.string(),
  /** The file to open, when it comes from one. */
  path: z.string().optional(),
  text: z.string(),
  /** Estimated at four characters a token. */
  tokens: z.number().int().nonnegative(),
});

export type PromptSegment = z.infer<typeof PromptSegment>;

export const PromptPreview = z.object({
  segments: z.array(PromptSegment),
  /** Every tool, on or off, with the switch that decided it. */
  tools: z.array(
    z.object({
      name: z.string(),
      label: z.string(),
      group: z.string(),
      enabled: z.boolean(),
      /** Which switch decided: the tool's own default ("tool"), the profile, defaults (machine), project or conversation. */
      source: z.string(),
      unavailable: z.string().optional(),
    }),
  ),
  /** How an owner's message reaches it, wrapped in its envelope. */
  message: z.string(),
  tokens: z.number().int().nonnegative(),
});

export type PromptPreview = z.infer<typeof PromptPreview>;

/** `PUT /api/instructions`: instructions every conversation gets, the coordinator's too; empty removes them. */
export const SetInstructions = z.object({ instructions: Instructions });

export type SetInstructions = z.infer<typeof SetInstructions>;

/** What one conversation runs with: `GET /api/conversations/:id/setup`. */
export const ConversationSetup = z.object({
  groups: z.array(
    ToolGroup.omit({ tools: true }).extend({ tools: z.array(ToolState) }),
  ),
  /** The folder its tools work in, when it is in a project. */
  folder: z.string().optional(),
  context: z.object({
    /** Tokens of its last request, as the provider counted them; absent before its first answer. */
    used: z.number().int().nonnegative().optional(),
    /** The model's context window. */
    limit: z.number().int().positive().optional(),
    /**
     * Where the tokens go, estimated at four characters a token: the system prompt, the tools offered, and the
     * conversation (what is left of `used`, or an estimate before the first answer).
     */
    parts: z.object({
      /** Workstation's and the tools' own sections, less the parts below. */
      system: z.number().int().nonnegative(),
      tools: z.number().int().nonnegative(),
      messages: z.number().int().nonnegative(),
      /** The skills list. */
      skills: z.number().int().nonnegative().optional(),
      /** The owner's instruction layers. */
      instructions: z.number().int().nonnegative().optional(),
      /** `AGENTS.md` and `CLAUDE.md` files from the folder up. */
      folderFiles: z.number().int().nonnegative().optional(),
    }),
  }),
  /** Files and folders the owner let it change besides the usual ones, each until a time in milliseconds since the epoch. */
  mayChange: z
    .array(z.object({ path: z.string(), until: z.number() }))
    .optional(),
  /** Every skill found for its folder, with its switch here. */
  skills: z.array(SkillState).optional(),
  /** Every agent found for its folder, with its switch here. */
  agents: z.array(AgentState).optional(),
  /** Instruction files from its folder up to the repository's root, read fresh for every request. */
  folderFiles: z.array(FolderFile).optional(),
  /** Workstation's instructions for it, whole, as the model gets them after the tools' own. */
  instructions: z.string(),
  /** The parts its instructions are made of, broadest first; each editable part says where to change it. */
  layers: z.array(InstructionLayer),
});

export type ConversationSetup = z.infer<typeof ConversationSetup>;

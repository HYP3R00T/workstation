// Projects and their sections.

import { z } from "zod";
import { Folders, Instructions, Name } from "../base.ts";
import { ModelRef } from "../models/models.ts";

/** The icons a project can wear. The web app draws each with the lucide icon of that name. */
export const PROJECT_ICONS = [
  "folder",
  "code",
  "terminal",
  "globe",
  "smartphone",
  "server",
  "database",
  "cpu",
  "book",
  "pen",
  "palette",
  "camera",
  "film",
  "music",
  "mic",
  "briefcase",
  "chart",
  "calculator",
  "flask",
  "graduation",
  "heart",
  "home",
  "plane",
  "rocket",
  "sparkles",
  "star",
  "bot",
  "gamepad",
  "cloud",
  "shield",
  "wrench",
  "package",
  "layers",
  "bug",
  "zap",
  "lightbulb",
] as const;

export const ProjectIconName = z.enum(PROJECT_ICONS);

export type ProjectIconName = z.infer<typeof ProjectIconName>;

/** A project's icon: one of those, or an emoji written `emoji:🚀`. */
export const ProjectIcon = z.union([
  ProjectIconName,
  z.custom<`emoji:${string}`>(
    (value) => typeof value === "string" && /^emoji:.{1,16}$/u.test(value),
  ),
]);

export type ProjectIcon = z.infer<typeof ProjectIcon>;

/** A project's colour: an accent ID from themes.ts, shaded to suit the theme, or "default" for the text colour. */
export const ProjectColor = z.enum([
  "default",
  "blue",
  "violet",
  "pink",
  "red",
  "orange",
  "amber",
  "green",
  "teal",
]);

export type ProjectColor = z.infer<typeof ProjectColor>;

/** A project: a name, an icon and the folders its conversations work in. */
/** A shell command saved with a name, such as "Tests": `pnpm test`. */
/** A site by name, `api.example.com`, or `*.example.com` for all below it. */
export const Site = z
  .string()
  .trim()
  .toLowerCase()
  .transform((text) => text.replace(/^https?:\/\//, "").replace(/[/:].*$/, ""))
  .pipe(
    z
      .string()
      .regex(
        /^(\*\.)?[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/,
        "Name sites such as github.com.",
      ),
  );

export const SavedCommand = z.object({
  name: z.string().trim().min(1).max(60),
  command: z.string().trim().min(1).max(2000),
});

export type SavedCommand = z.infer<typeof SavedCommand>;

/** A file of a project by its path there, `.env` or `config/*.local.json`, or a folder with all in it. */
const Pattern = z
  .string()
  .trim()
  .min(1)
  .max(300)
  .refine(
    (text) =>
      !text.startsWith("/") &&
      !text.startsWith("~") &&
      !text.split("/").includes("..") &&
      !/[\0\n]/.test(text),
    "Name files inside the project's folder, such as .env.",
  );

/** What a new worktree of a project gets before an agent works there. */
export const NewWorktree = z.object({
  /** Files that git ignores, copied from the project's folder. */
  copy: z.array(Pattern).max(50).optional(),
  /** A command that is run there once, such as `pnpm install`. */
  run: z.string().trim().max(2000).optional(),
});

export type NewWorktree = z.infer<typeof NewWorktree>;

export const Project = z.object({
  id: z.string(),
  name: z.string(),
  icon: ProjectIcon,
  color: ProjectColor,
  /** Absolute paths on Core's machine, at least one. The first is where its agents start. */
  folders: z.array(z.string()).min(1),
  /** Added to every conversation's instructions in this project. */
  instructions: z.string().optional(),
  /** Tools switched on or off for this project's conversations, by tool name, over the defaults. */
  tools: z.record(z.string(), z.boolean()).optional(),
  /** Skills switched on or off for this project's conversations, by skill name, over the defaults. */
  skills: z.record(z.string(), z.boolean()).optional(),
  /** Agents switched on or off for this project's conversations, by agent name, over the defaults. */
  agents: z.record(z.string(), z.boolean()).optional(),
  /** Hooks switched on or off in this project, by name, over the machine's. */
  hooks: z.record(z.string(), z.boolean()).optional(),
  /** The model and thinking level its new conversations start with, over the machine's. */
  model: ModelRef.optional(),
  thinkingLevel: z.string().optional(),
  /** Summarizing older messages when the context fills, over the machine's; a conversation's own choice wins. */
  autoCompaction: z.boolean().optional(),
  /** Compaction thresholds in tokens, each over the machine's; a conversation's own win. */
  compaction: z
    .object({
      reserveTokens: z.number().int().positive().optional(),
      keepRecentTokens: z.number().int().positive().optional(),
      backgroundTokens: z.number().int().nonnegative().optional(),
    })
    .optional(),
  /** Its coordinator conversation, made the first time it is opened. It only delegates. */
  coordinator: z.number().int().optional(),
  /** A worker's changes are reviewed by a second worker before the coordinator reports them. */
  review: z.boolean().optional(),
  /** Workers change code in one dev worktree beside the project's folder (branch dev), taking turns there. */
  isolation: z.boolean().optional(),
  /** What runs in its folders changes only those, and sees no other folder of the owner's. */
  sandbox: z.boolean().optional(),
  /** With `sandbox`: the only sites its work may reach, none when empty. Left out, the network is open. */
  network: z.array(Site).optional(),
  /** The other computer its agents may send its files to and run commands on, by id, without asking each time. */
  computer: z.string().optional(),
  /** With `isolation`: a worker that would wait for the dev worktree gets one of its own, merged into dev at the end. */
  parallel: z.boolean().optional(),
  /** With `isolation`: what each new worktree gets. Only the owner sets it. */
  newWorktree: NewWorktree.optional(),
  /** The agent its new conversations start as, by name; absent follows the machine's. `none` starts them as none. */
  startAs: z.string().optional(),
  /** Commands the owner saved for this project, run in the terminal with one click. */
  commands: z.array(SavedCommand).optional(),
  /** The coordinator's note of where the project stands: done, in progress, blocked. New workers read it. */
  status: z.object({ text: z.string(), at: z.number() }).optional(),
  /** The Lead's own operating instructions: lead.md beside the project's notes, read after its profile. */
  lead: z.string().optional(),
  /** The studio this project belongs to: its folder comes first, and the studio's conversations are here. */
  studio: z.string().optional(),
  createdAt: z.number(),
});

export type Project = z.infer<typeof Project>;

/**
 * A part of a project with its own memory: a conversation remembers its own section by default. Every project has at
 * least one; the first is "General".
 */
export const Section = z.object({
  id: z.string(),
  projectId: z.string(),
  name: z.string(),
  /** Added after the project's instructions in this section's conversations. */
  instructions: z.string().optional(),
  createdAt: z.number(),
});

export type Section = z.infer<typeof Section>;

/** `GET /api/project-logos`: the image found in each project's folder, as a `data:` address by the project's id. */
export const ProjectLogos = z.record(z.string(), z.string());

export type ProjectLogos = z.infer<typeof ProjectLogos>;

/** `POST /api/projects`. Folders must exist on Core's machine; `~` means the owner's home. */
export const CreateProject = z.object({
  name: Name,
  /** None: Core makes one under the Workstation folder, `projects/<name>/`. */
  folders: z.array(z.string().trim().min(1).max(4096)).max(20),
  icon: ProjectIcon.optional(),
  color: ProjectColor.optional(),
});

export type CreateProject = z.infer<typeof CreateProject>;

/** `PATCH /api/projects/:id`. */
export const UpdateProject = z.object({
  name: Name.optional(),
  folders: Folders.optional(),
  icon: ProjectIcon.optional(),
  color: ProjectColor.optional(),
  instructions: Instructions.optional(),
  /** `null` goes back to the machine's for each of these. */
  model: ModelRef.nullable().optional(),
  thinkingLevel: z.string().min(1).nullable().optional(),
  autoCompaction: z.boolean().nullable().optional(),
  startAs: z.string().min(1).max(64).nullable().optional(),
  compaction: z
    .object({
      reserveTokens: z.number().int().positive().nullable().optional(),
      keepRecentTokens: z.number().int().positive().nullable().optional(),
      backgroundTokens: z.number().int().nonnegative().nullable().optional(),
    })
    .optional(),
  review: z.boolean().optional(),
  isolation: z.boolean().optional(),
  parallel: z.boolean().optional(),
  /** The whole of it. */
  newWorktree: NewWorktree.optional(),
  sandbox: z.boolean().optional(),
  /** `null` opens the network. */
  network: z.array(Site).max(200).nullable().optional(),
  computer: z.string().max(64).nullable().optional(),
  /** The project's saved commands, the whole list; empty removes them. */
  commands: z.array(SavedCommand).max(50).optional(),
  /** The status note's new text; empty removes it. */
  status: z.string().max(4000).optional(),
  /** The Lead's own operating instructions (lead.md beside the project's notes); empty removes the file. */
  lead: z.string().max(50_000).optional(),
});

export type UpdateProject = z.infer<typeof UpdateProject>;

/** `POST /api/projects/:id/sections`. */
export const CreateSection = z.object({ name: Name });

export type CreateSection = z.infer<typeof CreateSection>;

/** `PATCH /api/sections/:id`. */
export const UpdateSection = z.object({
  name: Name.optional(),
  instructions: Instructions.optional(),
});

export type UpdateSection = z.infer<typeof UpdateSection>;

/** `GET /api/paths?conversation=<id>|project=<id>&query=`: what "@" in the message box offers, relative to the project's folder. */
export type ProjectPaths = {
  /** The project's folder name; undefined when the conversation has no folder, so nothing can be offered. */
  root: string | undefined;
  entries: { path: string; dir: boolean }[];
};

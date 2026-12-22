// Studios: the apps the owner adds to Workstation.
import { z } from "zod";
import { AbilityCard } from "./ability.ts";

/** A studio Core found in its studio folders: `GET /api/studios`. The design note is docs/designs/studios.md. */
export const StudioInfo = z.object({
  /** Its folder-safe name, from its manifest. */
  id: z.string(),
  name: z.string(),
  description: z.string(),
  card: AbilityCard.optional(),
  version: z.string(),
  /** Where its code is. */
  folder: z.string(),
  enabled: z.boolean(),
  /** Its project, made when it was first switched on. */
  projectId: z.string().optional(),
  /** It has screens. */
  hasWeb: z.boolean(),
  /** Bumped by every good build of its screens; the app reloads them when it changes. */
  webVersion: z.number().int().nonnegative().optional(),
  /** Why it is not running, or why its last change was not taken: a load error or a build error. */
  error: z.string().optional(),
  /** Its Core part is running. */
  running: z.boolean(),
  /** The programs it needs that are not installed here. */
  missing: z.array(z.string()).optional(),
});

export type StudioInfo = z.infer<typeof StudioInfo>;

export const StudioList = z.object({
  studios: z.array(StudioInfo),
  /** Folders Core looks in for studios besides its own, each holding studio folders. */
  folders: z.array(z.string()),
  /** Core's own studio folder, always looked in. */
  home: z.string(),
  /** Other folders whose studio.json cannot be read, and why. */
  unreadable: z.array(z.object({ folder: z.string(), error: z.string() })),
});

export type StudioList = z.infer<typeof StudioList>;

/** One error of a studio. */
export const StudioProblem = z.object({
  /** Building or loading its code, starting it, or while it ran. */
  kind: z.enum(["build", "start", "run"]),
  message: z.string(),
  /** Where in its code, as far as is known. */
  stack: z.string().optional(),
  /** When it last happened, and how often. */
  at: z.number(),
  times: z.number().int().positive(),
});

export type StudioProblem = z.infer<typeof StudioProblem>;

/** `GET /api/studios/:id/problems`: its newest errors since Core started, newest first. */
export const StudioProblems = z.object({ problems: z.array(StudioProblem) });

export type StudioProblems = z.infer<typeof StudioProblems>;

/** `PUT /api/studios/:id`. */
export const SetStudio = z.object({ enabled: z.boolean() });

export type SetStudio = z.infer<typeof SetStudio>;

/** `PUT /api/studio-folders`: the extra folders, the whole list. */
export const SetStudioFolders = z.object({
  folders: z.array(z.string().min(1)).max(20),
});

export type SetStudioFolders = z.infer<typeof SetStudioFolders>;

/** What a studio's stream sends: its screens were rebuilt, or the studio emitted an event for them. */
export const StudioStreamEvent = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("info"), studio: StudioInfo }),
  z.object({
    kind: z.literal("event"),
    type: z.string(),
    data: z.unknown(),
  }),
]);

export type StudioStreamEvent = z.infer<typeof StudioStreamEvent>;

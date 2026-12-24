// What this Workstation is: its version, its updates and the licences of what it uses.
import { z } from "zod";

/** `GET /api/about`: which Workstation Core runs. */
export const AboutInfo = z.object({
  version: z.string(),
  /** The commit it was made from, short. */
  commit: z.string().optional(),
  branch: z.string().optional(),
  /** The installed app's folder; without it Core runs from a folder of code. */
  app: z.string().optional(),
  node: z.string(),
  /** pi's version (pi-ai, pi-durable and pi-codemode move together). */
  pi: z.string(),
  /** The owner's folder Core uses now. */
  folder: z.string().optional(),
  /** The owner's folder the next start will use: differs from `folder` after Preferences › General moved it. */
  nextFolder: z.string().optional(),
  /** Why agents' programs are not kept from Core's keys; undefined when they are. */
  unfenced: z.string().optional(),
});

export type AboutInfo = z.infer<typeof AboutInfo>;

/** `POST /api/about/updates`: whether there is a newer release, or, before there are any, newer commits in the source. */
export const UpdateCheck = z.object({
  at: z.number(),
  status: z.enum(["current", "behind", "unknown"]),
  /** The branch it follows. */
  upstream: z.string().optional(),
  /** Its newest commit, short, when it is newer. */
  latest: z.string().optional(),
  /** How many commits that brings. */
  ahead: z.number().optional(),
  /** What one from the source is called; no release has it. */
  version: z.string().optional(),
  /** What the newer version brings, in Markdown. */
  notes: z.string().optional(),
  /** The newer version is a release; `latest` is its version then. */
  release: z
    .object({
      /** Its page on GitHub. */
      url: z.string(),
      at: z.string(),
    })
    .optional(),
  message: z.string().optional(),
  /** It was installed from its source, so updates can come from there too. */
  fromSource: z.boolean().optional(),
  /** An update is running now (Update now, or `workstation update`). */
  running: z.boolean().optional(),
  /** The version that runs is on trial: no update comes until the owner keeps it or goes back. */
  trial: z
    .object({
      commit: z.string(),
      subject: z.string(),
      startedAt: z.string(),
    })
    .optional(),
  /** How the last update ended. */
  last: z
    .object({ at: z.string(), ok: z.boolean(), detail: z.string() })
    .optional(),
});

export type UpdateCheck = z.infer<typeof UpdateCheck>;

/** `GET /api/trial/back`: what going back from the trial would do, in words for the owner. */
export type TrialWayBack = { to: string; text: string };

export type UpdateOutcome = NonNullable<UpdateCheck["last"]>;

/** `GET /api/licences`: one open-source package Workstation runs on. */
export const Licence = z.object({
  name: z.string(),
  versions: z.array(z.string()),
  licence: z.string(),
  author: z.string().optional(),
  homepage: z.string().optional(),
});

export type Licence = z.infer<typeof Licence>;

/** `GET /api/backups`. */
export const BackupState = z.object({
  folder: z.string(),
  /** Newest first. */
  backups: z.array(
    z.object({
      name: z.string(),
      at: z.number(),
      size: z.number(),
      daily: z.boolean(),
    }),
  ),
  /** One is being made or restored. */
  running: z.boolean(),
  /** How the last one ended. */
  last: z
    .object({
      at: z.number(),
      kind: z.enum(["backup", "restore"]),
      ok: z.boolean(),
      detail: z.string(),
    })
    .optional(),
});

export type BackupState = z.infer<typeof BackupState>;

/** `POST /api/backups/check` and `/restore`: one of the backups listed. */
export const BackupName = z.object({ name: z.string().min(1).max(200) });

/** `GET /api/login-start`: whether Core starts at login, and whether this Core can. `PUT` takes `on`. */
export type LoginStartState = { available: boolean; on: boolean };
export const SetLoginStart = z.object({ on: z.boolean() });

// What this Workstation is: its version, its updates and the licences of what it uses.
import { z } from "zod";

/** `GET /api/about`: which Workstation Core runs. */
export const AboutInfo = z.object({
  /** Only a release has one: code that is being worked on, or was built here, has its commit alone. */
  version: z.string().optional(),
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
  /** The owner's folder the next start will use: differs from `folder` after Preferences › System moved it. */
  nextFolder: z.string().optional(),
  /** Why agents run without the fence, and what to do. Not there while the fence holds. */
  unfenced: z
    .object({
      title: z.string(),
      text: z.string(),
      commands: z.array(z.string()).optional(),
    })
    .optional(),
});

export type AboutInfo = z.infer<typeof AboutInfo>;

/** `GET /api/report`: what a report of a problem says of this Workstation, for the owner to read and pass on. */
export const ProblemReport = z.object({
  text: z.string(),
  /** The form on GitHub, with the version and the system filled in. */
  form: z.string(),
});

export type ProblemReport = z.infer<typeof ProblemReport>;

/** `POST /api/about/updates`: whether there is a newer release. */
export const UpdateCheck = z.object({
  at: z.number(),
  status: z.enum(["current", "behind", "unknown"]),
  /** The version of the newer release. */
  latest: z.string().optional(),
  /** What it brings, in Markdown. */
  notes: z.string().optional(),
  release: z
    .object({
      /** Its page on GitHub. */
      url: z.string(),
      at: z.string(),
    })
    .optional(),
  message: z.string().optional(),
  /** An update is running now (Update now, or `workstation update`). */
  running: z.boolean().optional(),
  /** How the last update ended. */
  last: z
    .object({ at: z.string(), ok: z.boolean(), detail: z.string() })
    .optional(),
});

export type UpdateCheck = z.infer<typeof UpdateCheck>;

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

// What this Workstation is: its version, its updates and the licences of what it uses.
import { z } from "zod";

/** `GET /api/about`: which Workstation Core runs. */
export const AboutInfo = z.object({
  version: z.string(),
  /** The checkout's commit, short. */
  commit: z.string().optional(),
  branch: z.string().optional(),
  node: z.string(),
  /** pi's version (pi-ai, pi-durable and pi-codemode move together). */
  pi: z.string(),
  /** The owner's folder Core uses now. */
  folder: z.string().optional(),
  /** The owner's folder the next start will use: differs from `folder` after Preferences › General moved it. */
  nextFolder: z.string().optional(),
});

export type AboutInfo = z.infer<typeof AboutInfo>;

/** `POST /api/about/updates`: whether the checkout's branch has newer commits on its remote. Nothing is fetched. */
export const UpdateCheck = z.object({
  at: z.number(),
  status: z.enum(["current", "behind", "unknown"]),
  upstream: z.string().optional(),
  /** The remote's newest commit, short, when it is newer. */
  latest: z.string().optional(),
  message: z.string().optional(),
  /** An update is running now (Update now, or `mise run update`). */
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

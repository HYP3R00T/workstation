// The owner's secrets: names only, never values.
import { z } from "zod";

/** A secret as the web app sees it: its name and dates, never its value. `GET /api/secrets` lists them. */
export const SecretInfo = z.object({
  name: z.string(),
  createdAt: z.number(),
  updatedAt: z.number(),
  /** The project it belongs to: its conversations get it, over a machine-wide secret of the same name. */
  project: z.string().optional(),
});

export type SecretInfo = z.infer<typeof SecretInfo>;

/** `PUT /api/secrets/:name`: save a value under the name, replacing any it had. */
export const SetSecret = z.object({ value: z.string().min(1).max(100_000) });

export type SetSecret = z.infer<typeof SetSecret>;

/** `PATCH /api/secrets/:name`: rename it. */
export const RenameSecret = z.object({ name: z.string().min(1).max(64) });

export type RenameSecret = z.infer<typeof RenameSecret>;

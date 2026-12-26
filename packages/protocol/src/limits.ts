// What Core says of the limits on memory and processor. The design note is docs/designs/limits.md.
import { z } from "zod";

/** One project's or studio's own; what is left out follows the usual. */
export const OwnLimit = z.object({
  /** In megabytes. */
  memory: z.number().int().min(128).optional(),
  threads: z.number().int().min(1).optional(),
  /** Who chose it: an agent asks before it changes what the owner chose. */
  by: z.enum(["owner", "agent"]).optional(),
});

export type OwnLimit = z.infer<typeof OwnLimit>;

/** `PUT /api/limits/:kind/:id`, where the kind is `project` or `studio`; `null` goes back to the usual. */
export const SetOwnLimit = z.object({
  memory: OwnLimit.shape.memory.unwrap().nullable().optional(),
  threads: OwnLimit.shape.threads.unwrap().nullable().optional(),
});

export type SetOwnLimit = z.infer<typeof SetOwnLimit>;

const Use = OwnLimit.extend({
  /** Bytes in use now; absent where this system does not say. */
  used: z.number().optional(),
});

/** `GET /api/limits`. */
export const LimitsInfo = z.object({
  /** Whether any of it counts. */
  on: z.boolean(),
  /** Whether Linux ends what goes past a limit here; otherwise new work only waits. */
  held: z.boolean(),
  /** The computer's, in bytes and threads. */
  total: z.number(),
  cores: z.number(),
  /** What all agents and studios may use together while it is on, in megabytes and threads, without the app itself. */
  memory: z.number(),
  threads: z.number(),
  /** What they use now, in bytes. */
  used: z.number().optional(),
  projects: z.record(z.string(), Use),
  /** What a studio has when nobody chose, in megabytes. */
  studioMemory: z.number(),
  studios: z.record(z.string(), Use),
});

export type LimitsInfo = z.infer<typeof LimitsInfo>;

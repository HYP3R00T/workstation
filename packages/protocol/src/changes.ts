// What agents changed in files, and undoing it. A turn is named by its time: everything done from `from` until `to`.
import { z } from "zod";

export const FileChangeKind = z.enum(["added", "changed", "removed"]);
export type FileChangeKind = z.infer<typeof FileChangeKind>;

/** `GET /api/conversations/:id/changes`: the files each tool call changed, oldest first. */
export const ChangedFiles = z.object({
  calls: z.array(
    z.object({
      at: z.number(),
      tool: z.string(),
      files: z.array(z.object({ path: z.string(), kind: FileChangeKind })),
    }),
  ),
});
export type ChangedFiles = z.infer<typeof ChangedFiles>;

/**
 * How a changed file stands now: as the agent left it, as it was before, changed since by someone else, changed by
 * someone else in between, or changed while another agent was changing it too.
 */
export const ChangeState = z.enum([
  "done",
  "undone",
  "since",
  "between",
  "shared",
]);
export type ChangeState = z.infer<typeof ChangeState>;

export const TurnFile = z.object({
  /** Absolute. */
  path: z.string(),
  /** From its folder. */
  name: z.string(),
  kind: FileChangeKind,
  /** Lines; absent for a binary file. */
  added: z.number().int().optional(),
  removed: z.number().int().optional(),
  state: ChangeState,
});
export type TurnFile = z.infer<typeof TurnFile>;

/** `GET /api/conversations/:id/changes/turn?from=&to=`. */
export const TurnChanges = z.object({
  files: z.array(TurnFile),
  /** What it changed that cannot be undone, and why. */
  leftOut: z.array(z.string()),
});
export type TurnChanges = z.infer<typeof TurnChanges>;

export const TurnQuery = z.object({
  from: z.coerce.number().nonnegative(),
  to: z.coerce.number().positive().optional(),
});
export type TurnQuery = z.infer<typeof TurnQuery>;

/** `POST /api/conversations/:id/changes/undo`; without `paths`, every file nobody else touched. */
export const UndoChanges = TurnQuery.extend({
  paths: z.array(z.string()).max(5000).optional(),
  /** Do it again instead. */
  redo: z.boolean().optional(),
});
export type UndoChanges = z.infer<typeof UndoChanges>;

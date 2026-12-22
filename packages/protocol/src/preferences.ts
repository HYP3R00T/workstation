// Preferences and keyboard shortcuts as Core sends and takes them. Each setting is described in settings.ts.
import { z } from "zod";

/** A user key rule, as in VS Code's keybindings.json. A command starting with "-" removes earlier rules for it. */
export const KeyRule = z.object({
  key: z.string().min(1).max(64),
  command: z.string().min(1).max(200),
  when: z.string().max(500).optional(),
});

export type KeyRule = z.infer<typeof KeyRule>;

/**
 * `GET /api/preferences`, and the `preferences` event whenever they change: this machine's settings (place
 * `machine`). Only set values are listed. Client settings and key rules live in each client, not here.
 */
export const Preferences = z.object({
  /** Changes with every write; a write must name the revision it was based on. */
  revision: z.string(),
  values: z.record(z.string(), z.unknown()),
});

export type Preferences = z.infer<typeof Preferences>;

/** `PATCH /api/preferences`. A value of null resets that setting. A stale revision gets 409 and the current state. */
export const PreferencesPatch = z.object({
  revision: z.string(),
  set: z.record(z.string(), z.unknown()).optional(),
});

export type PreferencesPatch = z.infer<typeof PreferencesPatch>;

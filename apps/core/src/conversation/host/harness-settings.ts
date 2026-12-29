// The machine's message queue preferences as Durable harness settings, read at every use so a change applies from the
// next request. Durable's other settings (retries, stream, restarts, progress) keep its own values. The design note is
// docs/develop/core-and-protocol.md.
import type { HarnessSettings } from "../../models/engine/durable.ts";

/** What the host adds to Durable's harness settings. */
export type ExtraSettings = Partial<HarnessSettings>;

type Read = (key: string) => unknown;

const oneOf = <T extends string>(
  read: Read,
  key: string,
  values: readonly T[],
): T | undefined => {
  const value = read(key);
  return values.includes(value as T) ? (value as T) : undefined;
};

export function harnessSettingsFrom(read: Read): ExtraSettings {
  // What Durable does by itself is left out, so only a choice that differs is passed on.
  const queue = ["all"] as const;
  const chosen = {
    steeringMode: oneOf(read, "queue.steering", queue),
    followUpMode: oneOf(read, "queue.followUp", queue),
    afterFailedRun: oneOf(read, "queue.afterFailedRun", [
      "continue",
      "withdraw",
    ] as const),
  };
  return Object.fromEntries(
    Object.entries(chosen).filter((entry) => entry[1] !== undefined),
  );
}

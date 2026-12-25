// The machine's Connection preferences as Durable harness settings, read at every use so a change applies from the
// next request. The queue modes are ours: they change how chatting feels. Everything else Durable lets a host set
// (retries, stream, restarts, progress) comes from one JSON preference, "Engine overrides", passed on as written, so
// Core does not mirror Durable's settings one by one. The design note is docs/designs/core-and-protocol.md.
import type { HarnessSettings } from "../engine/durable.ts";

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

/** The overrides as an object, or nothing when they are empty, not JSON, or not an object. */
function overrides(read: Read): ExtraSettings {
  const text = read("engine.overrides");
  if (typeof text !== "string" || text.trim() === "") return {};
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === "object" &&
      parsed !== null &&
      !Array.isArray(parsed)
      ? (parsed as ExtraSettings)
      : {};
  } catch {
    return {};
  }
}

export function harnessSettingsFrom(read: Read): ExtraSettings {
  // What Durable does by itself is left out, so an engine override of it still counts.
  const queue = ["all"] as const;
  const chosen = {
    steeringMode: oneOf(read, "queue.steering", queue),
    followUpMode: oneOf(read, "queue.followUp", queue),
    afterFailedRun: oneOf(read, "queue.afterFailedRun", [
      "continue",
      "withdraw",
    ] as const),
  };
  return {
    ...overrides(read),
    ...Object.fromEntries(
      Object.entries(chosen).filter((entry) => entry[1] !== undefined),
    ),
  };
}

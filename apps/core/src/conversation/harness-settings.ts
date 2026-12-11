// The machine's Connection and reliability preferences as Durable harness settings, read at every use so a change
// applies from the next request. "default" (or anything unknown) leaves Durable's own value. The design note is
// docs/discovery/scopes-and-settings.md.
import type { HarnessSettings } from "@earendil-works/pi-durable";

type Read = (key: string) => unknown;

const number = (read: Read, key: string): number | undefined => {
  const value = Number(read(key));
  return Number.isFinite(value) && read(key) !== "default" ? value : undefined;
};
const oneOf = <T extends string>(
  read: Read,
  key: string,
  values: readonly T[],
): T | undefined => {
  const value = read(key);
  return values.includes(value as T) ? (value as T) : undefined;
};
/** Only the fields that are set, so Durable's defaults stay for the rest. */
const defined = <T extends object>(value: T): Partial<T> =>
  Object.fromEntries(
    Object.entries(value).filter((entry) => entry[1] !== undefined),
  ) as Partial<T>;

export type ExtraSettings = Pick<
  HarnessSettings,
  "stream" | "steeringMode" | "followUpMode" | "afterFailedRun" | "restartLimit"
> & {
  retry?: { baseDelayMs?: number; maxAgentDelayMs?: number };
  progress?: { persistWithinMs?: number };
};

export function harnessSettingsFrom(read: Read): ExtraSettings {
  const queue = ["one-at-a-time", "all"] as const;
  const restart = read("recovery.restartLimit");
  const stream = defined({
    transport: oneOf(read, "stream.transport", [
      "sse",
      "websocket",
      "websocket-cached",
      "auto",
    ] as const),
    timeoutMs: number(read, "stream.timeout"),
    maxRetries: number(read, "stream.providerRetries"),
    cacheRetention: oneOf(read, "stream.cacheRetention", [
      "none",
      "short",
      "long",
    ] as const),
  });
  const retry = defined({
    baseDelayMs: number(read, "agent.retryDelay"),
    maxAgentDelayMs: number(read, "agent.retryMaxDelay"),
  });
  const persistWithinMs = number(read, "recovery.persistWithin");
  return defined({
    stream: Object.keys(stream).length === 0 ? undefined : stream,
    retry: Object.keys(retry).length === 0 ? undefined : retry,
    progress: persistWithinMs === undefined ? undefined : { persistWithinMs },
    steeringMode: oneOf(read, "queue.steering", queue),
    followUpMode: oneOf(read, "queue.followUp", queue),
    afterFailedRun: oneOf(read, "queue.afterFailedRun", [
      "keep",
      "continue",
      "withdraw",
    ] as const),
    restartLimit:
      restart === "unlimited"
        ? Number.POSITIVE_INFINITY
        : number(read, "recovery.restartLimit"),
  }) as ExtraSettings;
}

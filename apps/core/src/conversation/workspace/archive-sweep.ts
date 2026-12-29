// Archived conversations older than Preferences' days are deleted: at once, then every hour.
import type { Logger } from "../../base/logging/logger.ts";
import type { ConversationHost } from "../host.ts";

const EVERY_MS = 60 * 60 * 1000;

/** Returns what stops it. */
export function sweepArchives(
  host: ConversationHost,
  days: () => number,
  log: Logger,
): () => void {
  const sweep = () =>
    void host.conversations
      .deleteExpiredArchives(days())
      .catch((error: unknown) =>
        log.warn("could not sweep archived conversations", {
          error: String(error),
        }),
      );
  sweep();
  const timer = setInterval(sweep, EVERY_MS);
  timer.unref();
  return () => clearInterval(timer);
}

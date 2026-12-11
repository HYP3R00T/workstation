import assert from "node:assert/strict";
import { test } from "node:test";
import { harnessSettingsFrom } from "./harness-settings.ts";

test("defaults leave Durable's own settings; chosen ones become harness settings", () => {
  assert.deepEqual(
    harnessSettingsFrom(() => "default"),
    {},
  );
  const values: Record<string, unknown> = {
    "stream.transport": "sse",
    "stream.timeout": "60000",
    "stream.cacheRetention": "long",
    "agent.retryDelay": "2000",
    "queue.steering": "all",
    "queue.afterFailedRun": "withdraw",
    "recovery.restartLimit": "unlimited",
    "recovery.persistWithin": "250",
  };
  assert.deepEqual(
    harnessSettingsFrom((key) => values[key] ?? "default"),
    {
      stream: { transport: "sse", timeoutMs: 60000, cacheRetention: "long" },
      retry: { baseDelayMs: 2000 },
      progress: { persistWithinMs: 250 },
      steeringMode: "all",
      afterFailedRun: "withdraw",
      restartLimit: Number.POSITIVE_INFINITY,
    },
  );
  // A value from an older or damaged preferences file is ignored.
  assert.deepEqual(
    harnessSettingsFrom((key) =>
      key === "stream.transport" ? "carrier pigeon" : undefined,
    ),
    {},
  );
});

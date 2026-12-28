import assert from "node:assert/strict";
import { test } from "vitest";
import { harnessSettingsFrom } from "./harness-settings.ts";

test("defaults leave Durable's own settings; chosen queue modes become harness settings", () => {
  assert.deepEqual(
    harnessSettingsFrom(() => "default"),
    {},
  );
  const values: Record<string, unknown> = {
    "queue.steering": "all",
    "queue.afterFailedRun": "withdraw",
  };
  assert.deepEqual(
    harnessSettingsFrom((key) => values[key] ?? "default"),
    { steeringMode: "all", afterFailedRun: "withdraw" },
  );
  // A value from an older or damaged preferences file is ignored.
  assert.deepEqual(
    harnessSettingsFrom((key) =>
      key === "queue.steering" ? "carrier pigeon" : undefined,
    ),
    {},
  );
});

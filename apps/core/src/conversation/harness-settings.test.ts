import assert from "node:assert/strict";
import { test } from "node:test";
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

test("engine overrides are passed on as written, under the queue modes", () => {
  const overrides = '{"retry":{"baseDelayMs":2000},"restartLimit":5}';
  assert.deepEqual(
    harnessSettingsFrom((key) =>
      key === "engine.overrides" ? overrides : undefined,
    ),
    { retry: { baseDelayMs: 2000 }, restartLimit: 5 },
  );
  assert.deepEqual(
    harnessSettingsFrom((key) =>
      key === "engine.overrides"
        ? '{"steeringMode":"one-at-a-time"}'
        : key === "queue.steering"
          ? "all"
          : undefined,
    ),
    { steeringMode: "all" },
  );
  for (const bad of ["not json", "[1]", '"text"', "null", ""])
    assert.deepEqual(
      harnessSettingsFrom((key) =>
        key === "engine.overrides" ? bad : undefined,
      ),
      {},
      bad,
    );
});

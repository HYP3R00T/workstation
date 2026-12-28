import assert from "node:assert/strict";
import { test } from "vitest";
import { inBackground } from "./in-background.ts";

test("work in the background that fails is logged, and work that does not is not", async () => {
  const said: unknown[] = [];
  const log = {
    warn: (message: string, fields?: Record<string, unknown>) =>
      said.push([message, fields]),
  };
  const error = new Error("full disk");
  inBackground(Promise.resolve(), log, "save this");
  inBackground(Promise.reject(error), log, "save that");
  await new Promise((done) => setImmediate(done));
  assert.deepEqual(said, [["could not save that", { error }]]);
});

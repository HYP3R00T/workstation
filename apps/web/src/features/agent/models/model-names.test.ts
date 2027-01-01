import assert from "node:assert/strict";
import { afterEach, test, vi } from "vitest";
import { modelsOf } from "./model-names.ts";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("a provider's models are asked for again while Core starts again", async () => {
  vi.useFakeTimers();
  const list = [{ id: "one", name: "One" }];
  const answers = [
    new Response("", { status: 502 }),
    Response.json({ models: list }),
  ];
  vi.stubGlobal("fetch", async () => answers.shift());
  const models = modelsOf("somewhere");
  await vi.advanceTimersByTimeAsync(1000);
  assert.deepEqual(await models, list);
  assert.equal(answers.length, 0);
});

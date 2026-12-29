import assert from "node:assert/strict";
import { afterEach, beforeEach, test, vi } from "vitest";
import {
  forgetAnswers,
  keptAnswer,
  readAhead,
  readAnswer,
  shareAnswer,
} from "./kept-answers.ts";

let answer = "1";
const asked = vi.fn(async () => new Response(answer));

beforeEach(() => {
  forgetAnswers();
  answer = '{"n":1}';
  asked.mockClear();
  vi.stubGlobal("fetch", asked);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("an answer is kept for a minute, and the same one stays the same object", async () => {
  vi.useFakeTimers();
  const first = await readAnswer("/a");
  assert.deepEqual(keptAnswer("/a")?.value, { n: 1 });
  assert.equal((await readAnswer("/a"))?.value, first?.value);
  answer = '{"n":2}';
  assert.deepEqual((await readAnswer("/a"))?.value, { n: 2 });
  vi.advanceTimersByTime(61_000);
  assert.equal(keptAnswer("/a"), undefined);
});

test("reading ahead asks once, and whoever opens the page joins it", async () => {
  readAhead(["/a"]);
  readAhead(["/a"]);
  await shareAnswer("/a");
  readAhead(["/a"]);
  assert.equal(asked.mock.calls.length, 1);
});

test("after a change nothing from before is shown, nor what was still on its way", async () => {
  await readAnswer("/a");
  const late = readAnswer("/b");
  forgetAnswers();
  await late;
  assert.equal(keptAnswer("/a"), undefined);
  assert.equal(keptAnswer("/b"), undefined);
});

test("no answer from Core is not kept", async () => {
  asked.mockResolvedValueOnce(new Response("no", { status: 500 }));
  assert.equal(await readAnswer("/a"), undefined);
  assert.equal(keptAnswer("/a"), undefined);
});

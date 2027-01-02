import assert from "node:assert/strict";
import { test } from "vitest";
import { speechNews } from "./speech-news.ts";

test("the end of the speech model's download is told with what is left to do", () => {
  const bytes = 1;
  assert.equal(speechNews({ on: false, bytes, getting: 0.9 }, true), undefined);
  assert.equal(speechNews({ on: true, bytes }, true)?.left, undefined);
  assert.equal(speechNews({ on: true, bytes }, false)?.left, "switch-on");
  const failed = speechNews({ on: false, bytes, problem: "No way" }, true);
  assert.deepEqual([failed?.text, failed?.left], ["No way", "settings"]);
  // Core ended in the middle of it.
  assert.match(
    speechNews({ on: false, bytes }, true)?.text ?? "",
    /broken off/,
  );
});

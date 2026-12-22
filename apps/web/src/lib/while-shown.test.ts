import assert from "node:assert/strict";
import { test } from "node:test";
import { whileShown } from "./while-shown.ts";

test("what a page holds open is let go when the page is left, and taken again on the way back", () => {
  const page = new EventTarget();
  Object.assign(globalThis, { window: page });
  let open = 0;
  let opened = 0;
  const stop = whileShown(() => {
    open += 1;
    opened += 1;
    return () => {
      open -= 1;
    };
  });
  // The first `pageshow` comes when the page has loaded, with everything open already.
  page.dispatchEvent(new Event("pageshow"));
  assert.deepEqual([open, opened], [1, 1]);
  page.dispatchEvent(new Event("pagehide"));
  assert.equal(open, 0);
  page.dispatchEvent(new Event("pageshow"));
  assert.deepEqual([open, opened], [1, 2]);
  stop();
  page.dispatchEvent(new Event("pageshow"));
  assert.deepEqual([open, opened], [0, 2]);
});

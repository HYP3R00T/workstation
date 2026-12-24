// Workers in a folder outside git take turns: the second waits until the first ends, and nobody else is held up.
import assert from "node:assert/strict";
import { test } from "node:test";
import { endTurn, takeTurn, turns } from "./folder-lock.ts";

test("the second worker in a folder waits for the first to end", async () => {
  await takeTurn("/a", "one");
  await takeTurn("/a", "one");
  let started = false;
  const second = takeTurn("/a", "two").then(() => {
    started = true;
  });
  await takeTurn("/b", "three");
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(started, false);
  assert.deepEqual(turns()["/a"], { holder: "one", waiting: 1 });
  endTurn("one");
  await second;
  assert.equal(started, true);
  assert.deepEqual(turns()["/a"], { holder: "two", waiting: 0 });
  endTurn("two");
  endTurn("three");
  endTurn("unknown");
  assert.deepEqual(turns(), {});
});

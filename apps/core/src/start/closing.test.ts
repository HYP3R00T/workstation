// The one list by which Core ends what it opened.
import assert from "node:assert/strict";
import { test } from "vitest";
import { silentLogger } from "../base/logging/logger.ts";
import { Closing } from "./closing.ts";

test("parts end the other way round, and one that fails does not stop the others", async () => {
  const closing = new Closing();
  const ended: string[] = [];
  const logged: string[] = [];
  closing.log = { ...silentLogger, error: (message) => logged.push(message) };
  const failure = new Error("no");
  closing.add("let go of the lock", () => ended.push("lock"));
  closing.add("close the store", async () => {
    await Promise.resolve();
    ended.push("store");
  });
  closing.add("stop the studios", () => Promise.reject(failure));
  closing.add("stop listening", () => {
    throw failure;
  });
  closing.add("stop the timer", () => ended.push("timer"));
  assert.deepEqual(await closing.end(), [failure, failure]);
  assert.deepEqual(ended, ["timer", "store", "lock"]);
  assert.deepEqual(logged, [
    "could not stop listening",
    "could not stop the studios",
  ]);
  // Asked again, nothing ends twice.
  await closing.end();
  assert.equal(ended.length, 3);
});

test("a part can end before those that opened after it", async () => {
  const closing = new Closing();
  const ended: string[] = [];
  const agentsEndNow = closing.add("end the agents", () =>
    ended.push("agents"),
  );
  closing.add("close the store", () => ended.push("store"));
  agentsEndNow();
  closing.add("stop listening", () => ended.push("address"));
  await closing.end();
  assert.deepEqual(ended, ["address", "agents", "store"]);
});

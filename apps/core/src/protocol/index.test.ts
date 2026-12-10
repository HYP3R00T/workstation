import assert from "node:assert/strict";
import { test } from "node:test";
import { Ping } from "./index.ts";

test("Ping accepts a ping message", () => {
  assert.deepEqual(Ping.parse({ type: "ping", from: "test" }), {
    type: "ping",
    from: "test",
  });
});

test("Ping rejects another message type", () => {
  assert.equal(Ping.safeParse({ type: "pong", from: "test" }).success, false);
});

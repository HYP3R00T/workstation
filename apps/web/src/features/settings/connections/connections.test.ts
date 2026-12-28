import assert from "node:assert/strict";
import { test } from "vitest";
import { isConnected } from "./connections.ts";

const one = {
  state: "ready",
  wasReady: true,
  removable: false,
  computer: true,
} as const;

test("only what is connected is listed", () => {
  assert.equal(isConnected(one), true);
  assert.equal(
    isConnected({ ...one, state: "sign-in", wasReady: false }),
    false,
  );
  assert.equal(
    isConnected({ ...one, state: "failed", wasReady: false }),
    false,
  );
});

test("one that is off here keeps its row, so it can be switched on again", () => {
  assert.equal(isConnected({ ...one, project: false }), true);
});

test("a lost sign-in stays in sight until it is switched off", () => {
  const lost = { ...one, state: "sign-in" } as const;
  assert.equal(isConnected(lost), true);
  assert.equal(isConnected({ ...lost, project: false }), false);
});

test("one that was added and does not start is not hidden", () => {
  assert.equal(
    isConnected({ ...one, state: "failed", wasReady: false, removable: true }),
    true,
  );
});

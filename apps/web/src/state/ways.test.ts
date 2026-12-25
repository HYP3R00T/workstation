import assert from "node:assert/strict";
import { test } from "vitest";
import { wayFor } from "./ways.ts";

const both = { inApp: true, desktop: true };
const inApp = { inApp: true, desktop: false };
const desktop = { inApp: false, desktop: true };
const none = { inApp: false, desktop: false };
const here = { here: true, onScreen: false };
const away = { here: false, onScreen: false };

test("both on: a toast while the owner is here, the computer's own while they are elsewhere", () => {
  assert.equal(wayFor(both, here), "toast");
  assert.equal(wayFor(both, away), "desktop");
});

test("one on: that one, wherever the owner is", () => {
  assert.equal(wayFor(inApp, here), "toast");
  assert.equal(wayFor(inApp, away), "toast");
  assert.equal(wayFor(desktop, here), "desktop");
  assert.equal(wayFor(desktop, away), "desktop");
});

test("none on: nothing", () => {
  assert.equal(wayFor(none, here), undefined);
  assert.equal(wayFor(none, away), undefined);
});

test("nothing about the conversation being looked at, and no toast over one that is open", () => {
  for (const ways of [both, inApp, desktop])
    assert.equal(wayFor(ways, { here: true, onScreen: true }), undefined);
  assert.equal(wayFor(inApp, { here: false, onScreen: true }), undefined);
  assert.equal(wayFor(both, { here: false, onScreen: true }), "desktop");
});

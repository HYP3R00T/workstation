import assert from "node:assert/strict";
import { test } from "node:test";
import { type FocusSurroundings, mayFocusComposer } from "./composer-focus.ts";

const box = {};
const page = (over: Partial<FocusSurroundings>): FocusSurroundings => ({
  active: null,
  box,
  selecting: false,
  dialogOpen: false,
  ...over,
});
const el = (tagName: string, isContentEditable = false) => ({
  tagName,
  isContentEditable,
});

test("focus on nothing or on a clicked sidebar button: take it", () => {
  assert.equal(mayFocusComposer(page({})), true);
  assert.equal(mayFocusComposer(page({ active: el("BUTTON") })), true);
});

test("someone typing in another field keeps it", () => {
  assert.equal(mayFocusComposer(page({ active: el("INPUT") })), false);
  assert.equal(mayFocusComposer(page({ active: el("TEXTAREA") })), false);
  assert.equal(mayFocusComposer(page({ active: el("DIV", true) })), false);
});

test("an open dialog or a text selection keeps focus where it is", () => {
  assert.equal(mayFocusComposer(page({ dialogOpen: true })), false);
  assert.equal(mayFocusComposer(page({ selecting: true })), false);
});

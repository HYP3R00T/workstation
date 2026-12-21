import assert from "node:assert/strict";
import { test } from "node:test";
import { type ComposerState, composerAction } from "./composer-state.ts";

const base: ComposerState = {
  busy: false,
  hasDraft: false,
  canContinue: false,
  whenBusy: "steer",
};

test("idle: Send, pressable only with a draft", () => {
  assert.deepEqual(composerAction(base), {
    primary: "send",
    disabled: true,
    stopBeside: false,
    enter: "none",
    alternate: "none",
  });
  const typed = composerAction({ ...base, hasDraft: true });
  assert.equal(typed.primary, "send");
  assert.equal(typed.disabled, false);
  assert.equal(typed.enter, "send");
});

test("running with an empty box: Stop", () => {
  const action = composerAction({ ...base, busy: true });
  assert.equal(action.primary, "stop");
  assert.equal(action.enter, "none");
});

test("running with text: steer by default, queue on the modifier, Stop kept beside", () => {
  const action = composerAction({ ...base, busy: true, hasDraft: true });
  assert.equal(action.primary, "steer");
  assert.equal(action.enter, "steer");
  assert.equal(action.alternate, "queue");
  assert.equal(action.stopBeside, true);
  const queued = composerAction({
    ...base,
    busy: true,
    hasDraft: true,
    whenBusy: "queue",
  });
  assert.equal(queued.primary, "queue");
  assert.equal(queued.alternate, "steer");
});

test("after a stopped or failed answer: Continue until something is typed", () => {
  assert.equal(
    composerAction({ ...base, canContinue: true }).primary,
    "continue",
  );
  assert.equal(
    composerAction({ ...base, canContinue: true, hasDraft: true }).primary,
    "send",
  );
  // A run under way wins over an old failure.
  assert.equal(
    composerAction({ ...base, canContinue: true, busy: true }).primary,
    "stop",
  );
});

import assert from "node:assert/strict";
import { test } from "vitest";
import { type Look, looked, timeLeft } from "./time-left.ts";

/** Looks a second apart, with this much more each time. */
const going = (count: number, each: number, from = 0): Look[] => {
  let looks: Look[] = [];
  for (let n = 0; n < count; n++)
    looks = looked(looks, { at: n * 1000, share: from + n * each });
  return looks;
};

test("the time left follows the speed, and is not guessed too early", () => {
  assert.equal(timeLeft([]), undefined);
  assert.equal(timeLeft(going(3, 0.01)), undefined);
  // 1% a second, 10% there.
  assert.equal(timeLeft(going(11, 0.01)), "about 2 min left");
  assert.equal(timeLeft(going(11, 0.01, 0.6)), "less than a minute left");
  assert.equal(timeLeft(going(11, 0.0001)), "about 3 hours left");
  assert.equal(timeLeft(going(11, 0)), undefined);
});

test("only the last half minute counts, and a new download starts anew", () => {
  const looks = going(100, 0.001);
  assert.equal(looks.length, 31);
  assert.deepEqual(looked(looks, { at: 200_000, share: 0 }), [
    { at: 200_000, share: 0 },
  ]);
});

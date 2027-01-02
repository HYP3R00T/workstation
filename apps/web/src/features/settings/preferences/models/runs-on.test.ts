import assert from "node:assert/strict";
import { test } from "vitest";
import { ranOn } from "./runs-on.ts";

const there = { on: true, bytes: 1 };

test("it says what the last run was on, and why it was not the graphics card", () => {
  const card = { name: "RTX", state: "used" } as const;
  assert.match(ranOn({ ...there, card }), /^Not run since .* RTX is there/);
  assert.match(
    ranOn({ ...there, card, last: { seconds: 0.12, card: "RTX" } }),
    /on the graphics card, RTX, in 0\.1 s/,
  );
  const last = { seconds: 0.5 };
  assert.match(
    ranOn({ ...there, card: null, last }),
    /processor in 0\.5 s\. No graphics card/,
  );
  assert.match(
    ranOn({
      ...there,
      card: { name: "RTX", state: "untried", problem: "It is gone." },
      last,
    }),
    /processor in 0\.5 s, as the graphics card failed: It is gone\.$/,
  );
});

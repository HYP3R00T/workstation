import assert from "node:assert/strict";
import { test } from "vitest";
import { speedAt } from "./scroll-around.ts";

test("scrolls faster the further the mouse is, either way, and not close to the click", () => {
  assert.equal(speedAt(10), 0);
  // Measured of Chromium: 1030 pixels a second at 100, 4690 at 200.
  assert.ok(Math.abs(speedAt(100) - 1030) < 50);
  assert.ok(Math.abs(speedAt(200) - 4690) < 150);
  assert.equal(speedAt(-100), -speedAt(100));
});

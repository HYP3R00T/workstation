import assert from "node:assert/strict";
import { test } from "vitest";
import { lookFrom } from "./home.ts";

test("the picture falls back to the sand, and none remembers the one before", () => {
  assert.equal(lookFrom({ scene: "moon" }).scene, "sand");
  assert.equal(lookFrom({ scene: "coast" }).last, "coast");
  assert.deepEqual(lookFrom({ scene: "none", last: "coast" }), {
    scene: "none",
    last: "coast",
  });
  assert.equal(lookFrom({ scene: "none" }).last, "sand");
});

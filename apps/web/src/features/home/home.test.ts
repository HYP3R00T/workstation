import assert from "node:assert/strict";
import { test } from "vitest";
import { lookFrom } from "./home.ts";
import { layoutWithout } from "./old-hidden.ts";

test("the picture falls back to the sand, and none remembers the one before", () => {
  assert.equal(lookFrom({ scene: "moon" }).scene, "sand");
  assert.equal(lookFrom({ scene: "coast" }).last, "coast");
  assert.deepEqual(lookFrom({ scene: "none", last: "coast" }), {
    scene: "none",
    last: "coast",
  });
  assert.equal(lookFrom({ scene: "none" }).last, "sand");
});

test("cards hidden in the browser are off Home's first layout in Core, and an untouched Home stays as it starts", () => {
  const off = (hidden: string[]) =>
    layoutWithout(JSON.stringify({ hidden }))?.map((item) => item.widget);
  assert.equal(layoutWithout(null), undefined);
  assert.equal(layoutWithout("{"), undefined);
  assert.equal(off(["app/results"]), undefined);
  assert.deepEqual(off(["results", "git", "app/studios", "pulls"]), [
    "own/working",
    "own/usage",
    "own/projects",
    "own/issues",
    "own/schedules",
  ]);
  assert.equal(off([])?.at(-1), "own/results");
});

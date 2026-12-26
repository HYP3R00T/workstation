import assert from "node:assert/strict";
import { test } from "vitest";
import { asPart, pick, pointingNow, setPointing } from "./selection.ts";

test("one press picks one part and ends pointing", () => {
  setPointing(true);
  pick("video", "clip", asPart({ label: "Title", detail: "path: h1" }));
  assert.equal(pointingNow(), false);
});

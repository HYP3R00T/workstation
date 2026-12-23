import assert from "node:assert/strict";
import { test } from "node:test";
import { wavOf } from "./wav.ts";

test("speech becomes a WAV of 16-bit samples, held within their range", async () => {
  const view = new DataView(
    await wavOf(new Float32Array([0, 1, -1, 3])).arrayBuffer(),
  );
  assert.equal(view.byteLength, 52);
  assert.equal(view.getUint32(24, true), 16_000);
  assert.equal(view.getUint32(40, true), 8);
  assert.deepEqual(
    [0, 1, 2, 3].map((n) => view.getInt16(44 + n * 2, true)),
    [0, 32767, -32767, 32767],
  );
});

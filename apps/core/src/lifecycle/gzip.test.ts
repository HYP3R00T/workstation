// What is compressed on several cores is one ordinary gzip file: the gzip program reads it back byte for byte, a file
// cut short is refused, and what cannot be written fails.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { gunzipSync } from "node:zlib";
import { afterAll, test } from "vitest";
import { gzipTo, PIECE } from "./gzip.ts";

const base = mkdtempSync(join(tmpdir(), "ws-gzip-"));
afterAll(() => rmSync(base, { recursive: true, force: true }));

const parts = function* (data: Buffer, size = 65_536) {
  for (let at = 0; at < data.length; at += size)
    yield data.subarray(at, at + size);
};
let count = 0;
const compress = async (data: Buffer, atOnce = 4) => {
  const file = join(base, `${count++}.gz`);
  await gzipTo(Readable.from(parts(data)), file, atOnce);
  return file;
};

test("any gzip reads it, in order, whatever the size", async () => {
  const mixed = Buffer.concat([
    Buffer.from("the same line again\n".repeat(150_000)),
    randomBytes(3 * PIECE + 17),
    Buffer.alloc(2 * PIECE),
  ]);
  for (const data of [
    Buffer.alloc(0),
    Buffer.from("a"),
    mixed.subarray(0, PIECE),
    mixed.subarray(0, PIECE + 1),
    mixed,
  ])
    for (const atOnce of [1, 4]) {
      const file = await compress(data, atOnce);
      const read = execFileSync("gzip", ["-dc", file], {
        maxBuffer: 64 * PIECE,
      });
      assert.ok(read.equals(data), `${data.length} bytes, ${atOnce} at once`);
      assert.ok(gunzipSync(readFileSync(file)).equals(data));
    }
});

test("cut short anywhere, it is damaged", async () => {
  const whole = readFileSync(await compress(randomBytes(2 * PIECE)));
  const cut = join(base, "cut.gz");
  // Also right after a piece, where nothing else shows it.
  const second = whole.indexOf(Buffer.from([0, 0, 0xff, 0xff])) + 4;
  assert.ok(second > PIECE && second < whole.length - 10);
  for (const size of [second, whole.length - 10, whole.length - 1]) {
    writeFileSync(cut, whole.subarray(0, size));
    assert.throws(() => execFileSync("gzip", ["-t", cut], { stdio: "ignore" }));
  }
});

test("what fails while it is read or written fails the whole", async () => {
  const broken = async function* () {
    yield Buffer.alloc(3 * PIECE);
    throw new Error("the source broke");
  };
  await assert.rejects(
    gzipTo(Readable.from(broken()), join(base, "broken.gz"), 4),
    /the source broke/,
  );
  const there = await compress(Buffer.from("kept"));
  await assert.rejects(
    gzipTo(Readable.from([Buffer.from("other")]), there, 4),
    /EEXIST/,
  );
  assert.equal(gunzipSync(readFileSync(there)).toString(), "kept");
});

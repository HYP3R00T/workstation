// Workstation's own widgets in the owner's folder, over several versions of Workstation.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, test } from "vitest";
import { ShippedWidgets } from "./shipped.ts";

let base: string;
let from: string;
let folder: string;
const ship = (name: string, text: string) =>
  writeFile(join(from, `${name}.astro`), text);
const mine = (name: string) => join(folder, `${name}.astro`);
const now = (name: string) =>
  readFile(mine(name), "utf8").catch(() => undefined);
const settle = () => ShippedWidgets.settle(folder, from);

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), "ws-shipped-"));
});
beforeEach(async () => {
  const at = await mkdtemp(join(base, "case-"));
  from = join(at, "from");
  folder = join(at, "widgets");
  await mkdir(from);
  await mkdir(folder);
  await ship("usage", "one");
  await settle();
});
afterAll(() => rm(base, { recursive: true, force: true }));

test("one nobody changed follows Workstation, and a new one is added", async () => {
  await ship("usage", "two");
  await ship("clock", "tick");
  const shipped = await settle();
  assert.equal(await now("usage"), "two");
  assert.equal(await now("clock"), "tick");
  assert.deepEqual(shipped.of("usage", "two"), {
    changed: false,
    newer: false,
  });
});

test("a changed one is kept, says when a newer one came, and has a way back", async () => {
  await writeFile(mine("usage"), "mine");
  assert.deepEqual((await settle()).of("usage", "mine"), {
    changed: true,
    newer: false,
  });
  await ship("usage", "two");
  const shipped = await settle();
  assert.equal(await now("usage"), "mine");
  assert.deepEqual(shipped.of("usage", "mine"), { changed: true, newer: true });
  await shipped.original("usage");
  assert.equal(await now("usage"), "two");
  assert.equal(await now("usage.changed"), "mine");
  // From here it follows Workstation again.
  await ship("usage", "three");
  await settle();
  assert.equal(await now("usage"), "three");
});

test("a deleted one stays away, and the owner's own of the same name is left alone", async () => {
  await rm(mine("usage"));
  await writeFile(mine("clock"), "my clock");
  await ship("usage", "two");
  await ship("clock", "tick");
  const shipped = await settle();
  assert.equal(await now("usage"), undefined);
  assert.equal(await now("clock"), "my clock");
  assert.deepEqual(shipped.of("clock", "my clock"), {
    changed: true,
    newer: true,
  });
});

test("one deleted while widgets were HTML files stays away, and those files are left", async () => {
  await rm(join(folder, ".shipped"));
  await rm(mine("usage"));
  await ship("clock", "tick");
  await writeFile(join(folder, "clock.html"), "old");
  await writeFile(
    join(folder, ".shipped"),
    JSON.stringify({ usage: "a", clock: "b" }),
  );
  await settle();
  assert.equal(await now("usage"), undefined);
  assert.equal(await now("clock"), "tick");
  assert.equal(await readFile(join(folder, "clock.html"), "utf8"), "old");
});

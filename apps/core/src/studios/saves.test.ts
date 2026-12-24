import assert from "node:assert/strict";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, test } from "vitest";
import { Saves } from "./saves.ts";

const MINUTE = 60_000;
let base: string;
let folder: string;
let saves: Saves;
const put = (name: string, text: string) => writeFile(join(folder, name), text);
const works = (at: number) =>
  saves.save(folder, { version: "1.0.0", worked: true }, at * MINUTE);
const ats = async () =>
  (await saves.list(folder)).map(({ at }) => at / MINUTE).reverse();

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), "ws-saves-"));
  folder = join(base, "mine");
  await mkdir(folder);
  saves = new Saves(join(base, "saves"), "mine");
});
afterAll(() => rm(base, { recursive: true, force: true }));

test("work in one go is one point, and how it was before the work stays", async () => {
  await put("a.ts", "0");
  await works(0);
  await works(5);
  assert.deepEqual(await ats(), [0]);
  // Shortly after, so the point before the work is one of two close ones.
  for (const at of [6, 7, 8, 9]) {
    await put("a.ts", String(at));
    await works(at);
  }
  assert.deepEqual(await ats(), [0, 9]);
  await put("b.ts", "new");
  await works(40);
  await put("b.ts", "newer");
  await works(41);
  assert.deepEqual(await ats(), [0, 9, 40, 41]);
  const [newest, last] = await saves.list(folder);
  assert.deepEqual(newest?.files, ["b.ts"]);
  assert.equal(newest?.now, true);
  assert.equal(last?.now, undefined);
});

test("going back keeps what was there, also after the folder has moved", async () => {
  await put("broken.ts", "half");
  folder = join(base, "moved");
  await rename(join(base, "mine"), folder);
  saves = new Saves(join(base, "saves"), "mine");
  const first = (await saves.list(folder)).at(-1);
  assert.deepEqual(await saves.back(folder, first?.id ?? 0, "1.0.0"), []);
  assert.deepEqual(await readdir(folder), ["a.ts"]);
  assert.equal(await readFile(join(folder, "a.ts"), "utf8"), "0");
  const [kept] = await saves.list(folder);
  assert.equal(kept?.worked, false);
  assert.deepEqual(await saves.back(folder, kept?.id ?? 0, "1.0.0"), []);
  assert.deepEqual((await readdir(folder)).sort(), [
    "a.ts",
    "b.ts",
    "broken.ts",
  ]);
  await assert.rejects(saves.back(folder, 999, "1.0.0"), /no such save point/);
});

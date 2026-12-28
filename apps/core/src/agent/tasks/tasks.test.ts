import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "vitest";
import { silentLogger } from "../../base/logging/logger.ts";
import { Tasks } from "./tasks.ts";

const DAY = 86_400_000;
let folder: string;
let path: string;
let now = 0;
const open = () => Tasks.open(path, silentLogger, () => now);

beforeEach(async () => {
  now = 100 * DAY;
  folder = await mkdtemp(join(tmpdir(), "ws-tasks-"));
  path = join(folder, "settings", "tasks.json");
});
afterEach(() => rm(folder, { recursive: true }));

test("a task is kept, parked, taken up again and finished", async () => {
  const tasks = await open();
  const { id } = await tasks.add({
    kind: "task",
    text: "Water",
    projectId: "garden",
    conversationId: 4,
  });
  now += DAY;
  assert.equal((await tasks.change(id, { kind: "idea" })).at, now);
  await tasks.change(id, { kind: "task" });
  await tasks.change(id, { done: true });
  const [kept] = (await open()).state().items;
  assert.deepEqual(kept, {
    id,
    kind: "task",
    text: "Water",
    projectId: "garden",
    conversationId: 4,
    at: now,
    done: now,
  });
  assert.equal((await tasks.change(id, { done: false })).done, undefined);
});

test("what was said twice is there once, and what is done goes after a week", async () => {
  const tasks = await open();
  const first = await tasks.add({ kind: "idea", text: "A new app" });
  const again = await tasks.add({ kind: "idea", text: "a new App" });
  assert.equal(again.id, first.id);
  await tasks.change(first.id, { done: true });
  now += 8 * DAY;
  assert.deepEqual(tasks.state().items, []);
  await assert.rejects(tasks.remove("nothing"), /no longer/);
});

test("a file that cannot be read is kept beside the new one", async () => {
  const tasks = await open();
  await tasks.add({ kind: "idea", text: "A new app" });
  await writeFile(path, "not a list");
  assert.deepEqual((await open()).state().items, []);
  assert.equal(await readFile(`${path}.unread`, "utf8"), "not a list");
});

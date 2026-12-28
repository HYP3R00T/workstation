// The history of texts, and the rows of answers, by themselves.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, test } from "vitest";
import { ZERO_USAGE } from "../../models/engine/mapping.ts";
import { Answers } from "./answers.ts";
import { copyHistory, TextHistory, textHash } from "./history.ts";

const base = mkdtempSync(join(tmpdir(), "ws-history-"));
afterAll(() => rmSync(base, { recursive: true, force: true }));

const git = (root: string, ...args: string[]) =>
  execFileSync("git", ["-C", root, ...args], { encoding: "utf8" });

test("a version is made only of what changed, and an old text is found by its hash", async () => {
  const root = join(base, "one");
  const files = new Map([
    ["a/x.md", "one"],
    ["b.json", "{}"],
  ]);
  assert.deepEqual(await new TextHistory(root).keep(files), [
    "a/x.md",
    "b.json",
  ]);
  // Another Core later knows what is there.
  const history = new TextHistory(root);
  assert.deepEqual(await history.keep(files), []);
  assert.deepEqual(await history.keep(new Map([["a/x.md", "two"]])), [
    "a/x.md",
    "b.json",
  ]);
  assert.equal(existsSync(join(root, "b.json")), false);
  assert.deepEqual(
    await history.keep(new Map(), (path) => path.startsWith("a/")),
    [],
  );
  assert.equal(git(root, "rev-list", "--count", "HEAD").trim(), "2");
  assert.equal(git(root, "cat-file", "-p", textHash("one")), "one");

  const copy = join(base, "copy");
  await copyHistory(root, copy);
  assert.equal(readFileSync(join(copy, "a/x.md"), "utf8"), "two");
  assert.equal(git(copy, "cat-file", "-p", textHash("one")), "one");
});

test("a past that grew too big makes room for a new one, and is kept once", async () => {
  const root = join(base, "big");
  await new TextHistory(root).keep(new Map([["x", "one"]]));
  await new TextHistory(root, 0).keep(new Map([["x", "two"]]));
  assert.equal(git(root, "rev-list", "--count", "HEAD").trim(), "1");
  assert.equal(readFileSync(join(`${root}-before`, "x"), "utf8"), "one");
});

test("the oldest answers go", () => {
  const answers = new Answers(new DatabaseSync(":memory:"), undefined, 3);
  for (let at = 1; at <= 5; at++)
    answers.add({
      ...{ at, conversation: 1, role: "plain", version: "1" },
      ...{ outcome: "answered", spent: ZERO_USAGE, models: {} },
      ...{ steps: 1, tools: {} },
    });
  assert.deepEqual(
    answers.list(10).map(({ at }) => at),
    [5, 4, 3],
  );
});

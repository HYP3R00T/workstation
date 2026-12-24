import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, test } from "vitest";
import { listProjectPaths } from "./project-paths.ts";

describe("paths offered after @", () => {
  let root: string;
  let outside: string;
  beforeAll(async () => {
    outside = await mkdtemp(join(tmpdir(), "ws-outside-"));
    root = await mkdtemp(join(tmpdir(), "ws-paths-"));
    await mkdir(join(root, "src", "components"), { recursive: true });
    await mkdir(join(root, "node_modules", "left-pad"), { recursive: true });
    await mkdir(join(root, ".git"));
    await writeFile(join(root, "README.md"), "");
    await writeFile(join(root, ".env"), "");
    await writeFile(join(root, "src", "main.ts"), "");
    await writeFile(join(root, "src", "components", "Chat.tsx"), "");
    await writeFile(join(outside, "secret.txt"), "");
    await symlink(outside, join(root, "escape"));
  });
  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  });

  test("an empty query lists the top level, folders first, without noise or hidden files", async () => {
    const paths = (await listProjectPaths(root, "")).map((e) => e.path);
    assert.deepEqual(paths, ["src/", "README.md"]);
  });

  test("a path prefix lists inside the folder, relative to the root", async () => {
    const paths = (await listProjectPaths(root, "src/")).map((e) => e.path);
    assert.deepEqual(paths, ["src/components/", "src/main.ts"]);
    const some = (await listProjectPaths(root, "src/co")).map((e) => e.path);
    assert.deepEqual(some, ["src/components/"]);
  });

  test("a bare name finds files further down", async () => {
    const paths = (await listProjectPaths(root, "chat")).map((e) => e.path);
    assert.deepEqual(paths, ["src/components/Chat.tsx"]);
  });

  test("nothing outside the folder is listed, links or dots included", async () => {
    assert.deepEqual(await listProjectPaths(root, "../"), []);
    assert.deepEqual(await listProjectPaths(root, "escape/"), []);
    assert.deepEqual(await listProjectPaths(root, "src/../../"), []);
    assert.deepEqual(await listProjectPaths(join(root, "missing"), ""), []);
  });
});

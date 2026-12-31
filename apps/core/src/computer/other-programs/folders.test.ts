import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "vitest";
import { usedFolders } from "./folders.ts";

let home = "";
beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), "ws-used-")));
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

const folder = (path: string) => {
  mkdirSync(join(home, path), { recursive: true });
  return join(home, path);
};
const repository = (path: string) => {
  folder(`${path}/.git`);
  return join(home, path);
};
const talk = (path: string, changedAt: number) => ({ folder: path, changedAt });
const names = async (
  talks: { folder: string; changedAt: number }[],
  taken: string[] = [],
) => (await usedFolders(talks, { home, taken })).map(({ name }) => name);

test("repositories come last used first, once each, whatever folder of them was used", async () => {
  const shop = repository("code/shop");
  const blog = repository("code/blog");
  const tree = folder("trees/blog-fix");
  writeFileSync(
    join(tree, ".git"),
    `gitdir: ${blog}/.git/worktrees/blog-fix\n`,
  );
  const found = await usedFolders(
    [talk(blog, 1), talk(folder("code/shop/src"), 5), talk(tree, 9)],
    { home, taken: [] },
  );
  assert.deepEqual(found, [
    { path: blog, name: "blog", lastAt: 9 },
    { path: shop, name: "shop", lastAt: 5 },
  ]);
});

test("a folder that is no repository needs three conversations", async () => {
  const notes = folder("notes");
  const once = folder("once");
  assert.deepEqual(
    await names([talk(notes, 1), talk(notes, 2), talk(once, 3)]),
    [],
  );
  assert.deepEqual(
    await names([talk(notes, 1), talk(notes, 2), talk(notes, 3)]),
    ["notes"],
  );
});

test("folders that cannot or need not be a project are left out", async () => {
  const shop = repository("code/shop");
  const all = [
    ...[1, 2, 3].map((at) => talk(home, at)),
    // The folder all projects are in.
    ...[1, 2, 3].map((at) => talk(join(home, "code"), at)),
    talk(shop, 4),
    talk(repository(".config/tool"), 5),
    talk(join(home, "gone"), 6),
  ];
  assert.deepEqual(await names(all, [shop]), []);
  assert.deepEqual(await names([talk(shop, 4)], [join(home, "code")]), []);
});

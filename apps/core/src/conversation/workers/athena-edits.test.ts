// Athena makes fixes herself, in a project's dev worktree and never in the folder the owner runs from, taking turns
// with the project's workers; and she hears when a built-in change clashes with her own operating.md.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Project } from "@workstation/protocol";
import { test } from "vitest";
import { devWorktree } from "../../computer/worktrees/checkouts.ts";
import {
  endTurn,
  takeTurn,
  turns,
} from "../../computer/worktrees/folder-lock.ts";
import { until } from "../../testing/helpers.ts";
import { scriptedCore } from "../../testing/scripted-core.ts";

test("she edits the dev worktree, not the owner's folder, and not while a worker has it", async () => {
  const s = await scriptedCore({ adminMode: "full" });
  try {
    const folder = join(s.base, "site");
    await mkdir(folder);
    const git = (...args: string[]) =>
      execFileSync("git", ["-C", folder, ...args], { stdio: "ignore" });
    git("init", "-b", "main");
    git("config", "user.name", "Test");
    git("config", "user.email", "test@localhost");
    await writeFile(join(folder, "page.txt"), "old\n");
    git("add", ".");
    git("commit", "-m", "start");
    const project = (
      await s.request<Project>("POST", "/api/projects", {
        name: "Site",
        folders: [folder],
      })
    ).body;
    const patched = await s.request("PATCH", `/api/projects/${project.id}`, {
      isolation: true,
    });
    assert.equal(patched.status, 200);
    const dev = await devWorktree(folder);
    assert.ok(dev);
    const { coordinator } = await s.workspace();
    const write = (path: string) =>
      s.tool(coordinator, "write", { path, content: "new\n" });

    const live = await write(join(folder, "page.txt"));
    assert.equal(live.isError, true, live.text);
    assert.ok(live.text.includes(dev.path), live.text);
    assert.equal(await readFile(join(folder, "page.txt"), "utf8"), "old\n");

    await takeTurn(dev.path, "a worker");
    const busy = await write(join(dev.path, "page.txt"));
    assert.equal(busy.isError, true);
    assert.match(busy.text, /A worker of Site is changing/);
    endTurn("a worker");

    const done = await write(join(dev.path, "page.txt"));
    assert.equal(done.isError, false, done.text);
    assert.equal(await readFile(join(dev.path, "page.txt"), "utf8"), "new\n");
    // Her turn over, the worktree is free for the next worker.
    await until(
      async () => (turns()[dev.path] === undefined ? true : undefined),
      10_000,
      "the free worktree",
    );
    // Files outside every project are hers to write.
    const own = await write(join(s.base, "note.txt"));
    assert.equal(own.isError, false, own.text);
  } finally {
    await s.close();
  }
});

test("a built-in change that clashes with her edits is hers to merge, and then settled", async () => {
  const s = await scriptedCore({ adminMode: "full" });
  try {
    const { coordinator } = await s.workspace();
    const folder = join(s.core.data.root, "coordinator");
    const operating = join(folder, "operating.md");
    const shipped = await readFile(operating, "utf8");
    // As if made from an older built-in whose one line both sides changed since.
    const line = shipped
      .split("\n")
      .find((item) => item.startsWith("- Hand off work"));
    assert.ok(line);
    const base = shipped.replace(line, "- The old line.");
    const { hashOf } = await import("../coordinators/coordinator-files.ts");
    await writeFile(
      join(folder, ".workstation.json"),
      JSON.stringify({ operating: hashOf(base), base }),
    );
    await writeFile(operating, base.replace("- The old line.", "- Mine."));
    const clashed = async () => (await s.workspace()).profile.operatingClashed;
    // Any edit of hers reads the folder again.
    await s.tool(coordinator, "admin_self", {
      action: "update",
      file: "topics/x.md",
      write: "x",
    });
    assert.equal(await clashed(), true);
    // The update is in use meanwhile, tools included, and both versions of the line stand.
    const both = await readFile(operating, "utf8");
    assert.ok(both.includes(line) && both.includes("- Mine."), both);
    const preview = await s.request<unknown>(
      "GET",
      `/api/conversations/${coordinator}/prompt`,
    );
    if (preview.status === 200)
      assert.match(
        JSON.stringify(preview.body),
        /changed lines of your instructions/,
      );
    await s.tool(coordinator, "admin_self", {
      action: "update",
      file: "operating",
      write: shipped.replace(line, `${line}\n- Mine.`),
    });
    assert.notEqual(await clashed(), true);
    assert.match(await readFile(operating, "utf8"), /- Mine\./);
  } finally {
    await s.close();
  }
});

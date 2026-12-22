// Two workers of a project change code at the same time: the first in the dev worktree, the second in its own, and both
// end up on dev. With the choice off they take turns there, as before.
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import type { ConversationInfo, Project } from "@workstation/protocol";
import { until } from "../testing/helpers.ts";
import { scriptedCore } from "../testing/scripted-core.ts";
import { devWorktree, git } from "../worktrees/checkouts.ts";

test("workers at the same time get a worktree each, and dev has the work of both", async () => {
  const s = await scriptedCore();
  try {
    const folder = join(s.base, "site");
    await mkdir(folder);
    await git(folder, ["init", "-q", "-b", "main"]);
    await git(folder, ["config", "user.name", "Test"]);
    await git(folder, ["config", "user.email", "test@localhost"]);
    await writeFile(join(folder, "page.txt"), "old\n");
    await git(folder, ["add", "."]);
    await git(folder, ["commit", "-qm", "start"]);
    const project = (
      await s.request<Project>("POST", "/api/projects", {
        name: "Site",
        folders: [folder],
      })
    ).body;
    await s.request("PATCH", `/api/projects/${project.id}`, {
      isolation: true,
      parallel: true,
    });
    const lead = (
      await s.request<ConversationInfo>(
        "POST",
        `/api/projects/${project.id}/coordinator`,
        {},
      )
    ).body;
    const start = (file: string, wait: number) =>
      s.tool(lead.id, "agent", {
        background: true,
        task: `call the tool bash ${JSON.stringify({ command: `sleep ${wait}; echo ${file} > ${file}; git add ${file}; git commit -qm ${file}` })}`,
      });
    assert.equal((await start("first.txt", 3)).isError, false);
    const workers = async () =>
      (await s.workspace()).conversations
        .filter((item) => item.workerOf === lead.id)
        .sort((a, b) => a.id - b.id);
    await until(
      async () => ((await workers()).length === 1 ? true : undefined),
      10_000,
      "the first worker",
    );
    await start("second.txt", 0);
    const [first, second] = await until(
      async () => {
        const found = await workers();
        return found.length === 2 ? found : undefined;
      },
      10_000,
      "both workers",
    );
    const dev = await devWorktree(folder);
    assert.ok(dev);
    assert.deepEqual(first?.checkout, dev);
    assert.match(second?.checkout?.branch ?? "", /^worker\/\d+$/);
    await until(
      async () =>
        (await git(dev.path, ["ls-files"])).includes("second.txt")
          ? true
          : undefined,
      20_000,
      "the second one's work on dev",
    );
    assert.equal(
      await readFile(join(dev.path, "first.txt"), "utf8"),
      "first.txt\n",
    );
    assert.equal(await readFile(join(folder, "page.txt"), "utf8"), "old\n");
    assert.ok(!(await git(folder, ["ls-files"])).includes("first.txt"));
  } finally {
    await s.close();
  }
});

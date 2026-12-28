// Two workers of a project change code at the same time: the first in the dev worktree, the second in its own, and both
// end up on dev. With the choice off they take turns there, as before.
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ConversationInfo, Project } from "@workstation/protocol";
import { test } from "vitest";
import { devWorktree, git } from "../../computer/worktrees/checkouts.ts";
import { until } from "../../testing/helpers.ts";
import { scriptedCore } from "../../testing/scripted-core.ts";

/** A project with a repository on `branch`, and two workers started one after the other. */
async function twoWorkers(
  { branch, parallel }: { branch: string; parallel: boolean },
  check: (
    folder: string,
    first: ConversationInfo,
    second: ConversationInfo,
  ) => Promise<void>,
): Promise<void> {
  const s = await scriptedCore();
  try {
    const folder = join(s.base, "site");
    await mkdir(folder);
    await git(folder, ["init", "-q", "-b", branch]);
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
      parallel,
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
    const began = await start("second.txt", 0);
    assert.equal(began.isError, false, began.text);
    const [first, second] = await until(
      async () => {
        const found = await workers();
        // One is listed a moment before it has its place.
        return found.length === 2 && found.every((item) => item.checkout)
          ? found
          : undefined;
      },
      10_000,
      "both workers, each with its place",
    );
    assert.ok(first && second);
    await check(folder, first, second);
  } finally {
    await s.close();
  }
}

const hasFile = (folder: string, file: string) =>
  until(
    async () =>
      (await git(folder, ["ls-files"])).includes(file) ? true : undefined,
    20_000,
    `${file} on dev`,
  );

test("workers at the same time get a worktree each, and dev has the work of both", () =>
  twoWorkers({ branch: "main", parallel: true }, async (folder, one, two) => {
    const dev = await devWorktree(folder);
    assert.ok(dev);
    assert.deepEqual(one.checkout, dev);
    assert.match(two.checkout?.branch ?? "", /^worker\/\d+$/);
    await hasFile(dev.path, "second.txt");
    assert.equal(
      await readFile(join(dev.path, "first.txt"), "utf8"),
      "first.txt\n",
    );
    assert.equal(await readFile(join(folder, "page.txt"), "utf8"), "old\n");
    assert.ok(!(await git(folder, ["ls-files"])).includes("first.txt"));
  }));

for (const parallel of [true, false])
  test(`with dev in the owner's folder ${parallel ? "both" : "each in turn"} work beside it, and it gets the work of both`, () =>
    twoWorkers({ branch: "dev", parallel }, async (folder, one, two) => {
      for (const worker of [one, two]) {
        assert.match(worker.checkout?.branch ?? "", /^worker\/\d+$/);
        assert.ok(worker.checkout?.path.startsWith(`${folder}-dev-`));
      }
      await hasFile(folder, "first.txt");
      await hasFile(folder, "second.txt");
      // Its files are there a moment before the merge has ended.
      await until(
        async () =>
          (await git(folder, ["status", "--porcelain"])) === "" || undefined,
        5_000,
        "nothing left uncommitted",
      );
    }));

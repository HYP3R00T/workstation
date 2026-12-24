// A whole merge of dev into main, inside the fence, of a repository in the home folder. There the fence leaves everything
// to read only that nobody asked to change; in a temporary folder, where other tests keep theirs, all of it is open.
import "../testing/throwaway-home.ts";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { openFence } from "../fence/fence.ts";
import { home, removeHome } from "../testing/throwaway-home.ts";

const state = await openFence();
after(removeHome);

const script = fileURLToPath(
  new URL("../../../../scripts/merge-dev.ts", import.meta.url),
);

test("a merge changes the repository it is for, and nothing else in the home folder", {
  skip: state.on ? false : state.why,
}, () => {
  const repo = join(home, "Projects/app");
  // Stands for GitHub, which is not on this disk: the fence leaves temporary folders open.
  const remote = join(dirname(home), "tmp/remote.git");
  const bin = join(dirname(home), "bin");
  mkdirSync(repo, { recursive: true });
  mkdirSync(bin);
  const env = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
    GIT_CONFIG_GLOBAL: "/dev/null",
    WORKSTATION_DATA: join(home, "Workstation"),
  };
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", ...args],
      { encoding: "utf8", env },
    ).trim();
  git("init", "-q", "-b", "main");
  git("commit", "-q", "--allow-empty", "-m", "one");
  execFileSync("git", ["clone", "-q", "--bare", repo, remote], { env });
  git("remote", "add", "origin", remote);
  git("fetch", "-q", "origin");
  git("branch", "-q", "--set-upstream-to=origin/main", "main");
  git("switch", "-q", "-c", "dev");
  git("commit", "-q", "--allow-empty", "-m", "two");

  // The checks also try a place beside the repository. gh merges by moving the remote's main.
  const outside = join(home, "Documents/left");
  const where = join(dirname(home), "tmp/where");
  const programs = {
    pnpm: `pwd > ${where}; touch ${outside} 2>/dev/null; exit 0`,
    gh: `case "$2" in
  list) echo https://example.test/pull/1 ;;
  merge) git push -q origin dev:main ;;
  view) git rev-parse dev ;;
esac`,
  };
  for (const [name, body] of Object.entries(programs)) {
    writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`);
    chmodSync(join(bin, name), 0o755);
  }

  const machine = join(home, ".workstation");
  const ran = spawnSync(
    process.execPath,
    [script, "--repo", repo, "--home", machine],
    { encoding: "utf8", env },
  );
  const outcome = JSON.parse(ran.stdout) as { ok: boolean; detail: string };
  assert.equal(outcome.ok, true, `${outcome.detail}\n${ran.stderr}`);
  assert.equal(git("rev-parse", "main"), git("rev-parse", "dev"));
  assert.equal(git("rev-parse", "origin/main"), git("rev-parse", "dev"));
  assert.equal(git("worktree", "list").split("\n").length, 1);
  assert.equal(existsSync(outside), false);
  // In /tmp the tests of the sandboxes cannot pass.
  assert.ok(readFileSync(where, "utf8").startsWith(join(home, ".cache/")));
});

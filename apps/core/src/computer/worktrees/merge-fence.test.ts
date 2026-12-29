// A whole merge of dev into main, inside the fence, of a repository in the home folder. There the fence leaves everything
// to read only that nobody asked to change; in a temporary folder, where other tests keep theirs, all of it is open.
import "../../testing/throwaway-home.ts";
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
import { fileURLToPath } from "node:url";
import { afterAll, test } from "vitest";
import { openFence } from "../../safety/fence/fence.ts";
import { home, removeHome } from "../../testing/throwaway-home.ts";

const state = await openFence();
afterAll(removeHome);

const script = fileURLToPath(
  new URL("../../cli/merge-dev.ts", import.meta.url),
);

test("a merge changes the repository it is for, and nothing else in the home folder", {
  skip: !state.on,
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
  // For the commit of the version, which the program makes.
  git("config", "user.name", "t");
  git("config", "user.email", "t@t");
  writeFileSync(join(repo, "package.json"), '{ "version": "0.2.0-dev.1" }\n');
  writeFileSync(join(repo, "pnpm-workspace.yaml"), "packages: []\n");
  writeFileSync(join(repo, "CHANGELOG.md"), "# Changelog\n");
  mkdirSync(join(repo, ".changeset"));
  writeFileSync(
    join(repo, ".changeset/pre.json"),
    '{ "mode": "pre", "tag": "dev" }\n',
  );
  git("add", ".");
  git("commit", "-q", "-m", "one");
  git("tag", "v0.2.0-dev.1");
  execFileSync("git", ["clone", "-q", "--bare", repo, remote], { env });
  git("remote", "add", "origin", remote);
  git("fetch", "-q", "origin");
  git("branch", "-q", "--set-upstream-to=origin/main", "main");
  git("switch", "-q", "-c", "dev");
  git("commit", "-q", "--allow-empty", "-m", "two");
  // It has checks on GitHub.
  mkdirSync(join(repo, ".github/workflows"), { recursive: true });
  writeFileSync(join(repo, ".github/workflows/ci.yml"), "on: pull_request\n");
  writeFileSync(join(repo, ".changeset/new.md"), "A note.\n");
  git("add", ".");
  git("commit", "-q", "-m", "three");

  // The checks also try a place beside the repository. gh merges by moving the remote's main.
  const outside = join(home, "Documents/left");
  const where = join(dirname(home), "tmp/where");
  const asked = join(dirname(home), "tmp/asked");
  const steps = join(dirname(home), "tmp/steps");
  const programs = {
    // Changesets takes in the note, once it is installed.
    pnpm: `if test "$1 $2 $3" = "install --filter workstation"; then touch installed; exit 0; fi
if test "$1 $2 $3" = "exec changeset version"; then
  rm installed && mkdir .changeset/pre && mv .changeset/new.md .changeset/pre/
  echo '{ "version": "0.2.0-dev.2" }' > package.json; exit $?
fi
if test "$1" = version; then echo "{ \\"version\\": \\"$2\\" }" > package.json; exit 0; fi
pwd > ${where}; echo "$*" >> ${steps}; touch ${outside} 2>/dev/null; exit 0`,
    gh: `case "$2" in
  list) echo https://example.test/pull/1 ;;
  merge) git push -q origin dev:main ;;
  view) git rev-parse dev ;;
  # GitHub begins them a moment after the push.
  checks)
    if test ! -e ${asked}; then touch ${asked}; echo "no checks reported on the 'dev' branch" >&2; exit 1; fi
    echo done >> ${asked} ;;
esac`,
  };
  for (const [name, body] of Object.entries(programs)) {
    writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`);
    chmodSync(join(bin, name), 0o755);
  }

  const machine = join(home, ".workstation");
  const merge = (...args: string[]) =>
    spawnSync(
      process.execPath,
      [script, "--repo", repo, "--home", machine, ...args],
      { encoding: "utf8", env },
    );
  const lines = (name: string) =>
    readFileSync(join(machine, "core", name), "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as Record<string, unknown>);

  // The owner said yes to what was there before the last commit.
  const main = git("rev-parse", "main");
  merge("--work", "w0", "--commit", git("rev-parse", "dev~1"), "--update");
  assert.match(String(lines("merges.jsonl").at(-1)?.detail), /not at .* any/);
  assert.equal(git("rev-parse", "main"), main);
  assert.equal(existsSync(join(machine, "core/updates.jsonl")), false);

  const ran = merge();
  const outcome = JSON.parse(ran.stdout) as { ok: boolean; detail: string };
  assert.equal(outcome.ok, true, `${outcome.detail}\n${ran.stderr}`);
  assert.equal(git("rev-parse", "main"), git("rev-parse", "dev"));
  // What is merged says the version that it is released as, in the folder of dev too.
  const version = () => readFileSync(join(repo, "package.json"), "utf8");
  assert.equal(git("log", "-1", "--format=%s"), "chore: version 0.2.0-dev.2");
  assert.match(version(), /0\.2\.0-dev\.2/);
  assert.equal(git("rev-parse", "origin/main"), git("rev-parse", "dev"));
  assert.equal(git("worktree", "list").split("\n").length, 1);
  assert.equal(existsSync(outside), false);
  // In /tmp the tests of the sandboxes cannot pass.
  assert.ok(readFileSync(where, "utf8").startsWith(join(home, ".cache/")));
  assert.equal(readFileSync(asked, "utf8"), "done\n", "it waited for them");
  // The tests are among those.
  assert.doesNotMatch(readFileSync(steps, "utf8"), /vitest/);

  // With a yes to the update too, the program for that comes next, and tells how it went for the same piece of work.
  mkdirSync(join(machine, "app"), { recursive: true });
  writeFileSync(
    join(machine, "app/app.json"),
    JSON.stringify({ source: repo, branch: "main" }),
  );
  git("commit", "-q", "--allow-empty", "-m", "four");
  merge("--work", "w1", "--commit", git("rev-parse", "dev"), "--update");
  const merged = lines("merges.jsonl").at(-1);
  assert.deepEqual([merged?.ok, merged?.next], [true, "update"]);
  // There are no new notes, so the number still stands.
  assert.match(version(), /0\.2\.0-dev\.2/);
  const [began, ended] = lines("updates.jsonl");
  assert.deepEqual([began?.event, began?.work], ["started", "w1"]);
  // This repository is no Workstation, so there is nothing to build.
  assert.deepEqual([ended?.work, ended?.ok], ["w1", false]);

  // A stable version on dev is merged only with the owner's yes to it, and as it was then.
  git("fetch", "-q", "origin");
  git("tag", "v0.2.0-dev.2", "origin/main");
  writeFileSync(join(repo, "package.json"), '{ "version": "0.2.0" }\n');
  git("commit", "-q", "-am", "chore: version 0.2.0");
  const released = () => git("show", "origin/main:package.json");
  merge();
  assert.match(
    String(lines("merges.jsonl").at(-1)?.detail),
    /0\.2\.0 is made and not out yet/,
  );
  assert.match(released(), /dev\.2/);
  merge("--commit", git("rev-parse", "dev"), "--stable");
  assert.equal(lines("merges.jsonl").at(-1)?.ok, true);
  assert.match(released(), /"0\.2\.0"/);
});

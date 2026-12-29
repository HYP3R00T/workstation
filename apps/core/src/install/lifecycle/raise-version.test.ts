// The version of a merge, with Changesets and pnpm themselves: a dev version, the next one, a stable one made of it, and the one after that.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterAll, test } from "vitest";
import {
  checkVersion,
  notesAt,
  raiseVersion,
  stableAt,
} from "./raise-version.ts";

const folder = mkdtempSync(join(tmpdir(), "ws-version-"));
afterAll(() => rmSync(folder, { recursive: true, force: true }));
const own = resolve(import.meta.dirname, "../../../../..");
const run = (program: string, args: string[], cwd: string): string => {
  // Nothing is installed in the folder, so it is the one from here.
  if (args[0] === "exec")
    return run(
      process.execPath,
      [join(own, "node_modules/@changesets/cli/bin.js"), ...args.slice(2)],
      cwd,
    );
  return execFileSync(program, args, {
    ...{ cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null" },
  }).trim();
};
const git = (...args: string[]) => run("git", args, folder);
const write = (file: string, text: string) => {
  mkdirSync(dirname(join(folder, file)), { recursive: true });
  writeFileSync(join(folder, file), text);
};
const read = (file: string) => readFileSync(join(folder, file), "utf8");
const commit = (subject: string) => {
  git("add", "--all");
  git("commit", "--quiet", "--message", subject);
};
const note = (name: string, bump: string, text: string) => {
  write(
    `.changeset/${name}.md`,
    `---\n"workstation": ${bump}\n---\n\n${text}\n`,
  );
  commit(name);
};

// Workstation's own settings for versions, on packages that are one line each.
const pack = (name: string) =>
  `${JSON.stringify({ name, version: "0.2.0-dev.15", private: true })}\n`;
write("package.json", pack("workstation"));
write("apps/core/package.json", pack("@workstation/core"));
write("apps/android/package.json", pack("@workstation/android"));
write("apps/android/pnpm-workspace.yaml", "packages:\n  - .\n");
write(
  "pnpm-workspace.yaml",
  'packages:\n  - .\n  - apps/*\n  - "!apps/android"\n',
);
write("CHANGELOG.md", "# Changelog\n\n## 0.2.0-dev.15\n\nOn GitHub.\n");
for (const file of ["config.json", "pre.json"])
  write(
    `.changeset/${file}`,
    readFileSync(join(own, ".changeset", file), "utf8"),
  );
write(".changeset/pre/old.md", '---\n"workstation": minor\n---\n\nOld.\n');
write("code.ts", "1\n");
git("init", "--quiet", "--initial-branch", "main");
git("config", "user.name", "t");
git("config", "user.email", "t@example.invalid");
commit("one");
git("tag", "v0.2.0-dev.15");

test("notes become dev versions, then a stable one, and go on after it", () => {
  // Nothing to say: no version, and a merge is fine.
  assert.equal(raiseVersion(folder, "dev", run), "0.2.0-dev.15");
  assert.equal(checkVersion(folder, run), "0.2.0-dev.15");

  write("code.ts", "2\n");
  note("first", "patch", "First.");
  assert.throws(() => checkVersion(folder, run), /no version has yet/);
  assert.equal(raiseVersion(folder, "dev", run), "0.2.0-dev.16");
  assert.equal(checkVersion(folder, run), "0.2.0-dev.16");
  assert.equal(git("status", "--porcelain"), "");
  for (const one of ["core", "android"])
    assert.match(read(`apps/${one}/package.json`), /"0\.2\.0-dev\.16"/);
  assert.match(notesAt(folder, "HEAD", run), /First\.$/);

  // That one never came out, so the next one tells of it too.
  note("second", "patch", "Second.");
  assert.equal(raiseVersion(folder, "dev", run), "0.2.0-dev.17");
  assert.match(
    notesAt(folder, "HEAD", run),
    /^###[\s\S]*Second\.\n\n## 0\.2\.0-dev\.16\n[\s\S]*First\.$/,
  );
  assert.throws(() => stableAt(folder, "HEAD", run), /No stable version/);
  // What nobody could try is not made stable.
  assert.throws(() => raiseVersion(folder, "stable", run), /differ[\s\S]*code/);
  git("tag", "v0.2.0-dev.17");

  // One that stops halfway is taken back with one command, and made again.
  const halfway = (program: string, args: string[], cwd: string) => {
    if (args.includes("enter")) throw new Error("Stopped.");
    return run(program, args, cwd);
  };
  assert.throws(() => raiseVersion(folder, "stable", halfway), /Stopped/);
  assert.throws(() => raiseVersion(folder, "dev", run), /stopped halfway/);
  git("restore", ".changeset", "CHANGELOG.md", "*package.json");
  assert.equal(git("status", "--porcelain"), "");

  assert.equal(raiseVersion(folder, "stable", run), "0.2.0");
  assert.match(
    read("CHANGELOG.md"),
    /^# Changelog\n\n## 0\.2\.0\n[\s\S]*Old\.[\s\S]*Second\.[\s\S]*\n## 0\.2\.0-dev\.17\n/,
  );
  write(
    "CHANGELOG.md",
    read("CHANGELOG.md").replace(
      /(## 0\.2\.0\n)[\s\S]*?(\n## )/,
      "$1\nAll of it.\n$2",
    ),
  );
  commit("chore: version 0.2.0");
  assert.deepEqual(stableAt(folder, "HEAD", run), {
    ...{ version: "0.2.0", notes: "All of it." },
  });
  assert.equal(checkVersion(folder, run), "0.2.0");
  assert.throws(() => raiseVersion(folder, "dev", run), /not out yet/);
  write("code.ts", "3\n");
  commit("late");
  assert.throws(() => checkVersion(folder, run), /differ[\s\S]*code/);
  git("reset", "--quiet", "--hard", "HEAD~1");
  git("tag", "v0.2.0");

  note("third", "patch", "Third.");
  assert.equal(raiseVersion(folder, "dev", run), "0.2.1-dev.0");
  assert.equal(checkVersion(folder, run), "0.2.1-dev.0");
  assert.match(notesAt(folder, "HEAD", run), /Third\.$/);
  // The number counts on when something new comes.
  note("fourth", "minor", "Fourth.");
  assert.equal(raiseVersion(folder, "dev", run), "0.3.0-dev.1");
  assert.equal(checkVersion(folder, run), "0.3.0-dev.1");
});

test("notes in a version that is out already are found", () => {
  git("tag", "v0.3.0-dev.1", "HEAD~1");
  assert.throws(() => checkVersion(folder, run), /out already/);
});

test("no note makes 1.0.0, and a try leaves nothing behind", () => {
  note("big", "major", "Big.");
  for (const to of ["dev", "stable"] as const)
    assert.throws(() => raiseVersion(folder, to, run), /makes 1\.0\.0/);
  assert.equal(git("status", "--porcelain"), "");
});

test("outside dev mode there is no version and no merge", () => {
  git("reset", "--quiet", "--hard", "HEAD~1");
  for (const pre of [
    undefined,
    { mode: "exit", tag: "dev" },
    { mode: "pre", tag: "beta" },
  ]) {
    if (pre === undefined) rmSync(join(folder, ".changeset/pre.json"));
    else write(".changeset/pre.json", JSON.stringify(pre));
    commit("pre");
    assert.throws(() => checkVersion(folder, run), /pre\.json/);
    assert.throws(() => raiseVersion(folder, "dev", run), /pre\.json/);
  }
});

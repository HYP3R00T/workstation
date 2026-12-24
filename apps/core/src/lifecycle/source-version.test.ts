// What a version built from the source is called, and what is said to be new in it.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { sourceNotes, sourceVersion } from "./source-version.ts";

test("a version from the source is counted from the last stable one, and says what it brings", async () => {
  const repo = mkdtempSync(join(tmpdir(), "ws-source-version-"));
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", ...args],
      { encoding: "utf8" },
    ).trim();
  const commit = (subject: string) => {
    git("commit", "-q", "--allow-empty", "-m", subject);
    return git("rev-parse", "HEAD");
  };
  try {
    git("init", "-q", "-b", "main");
    const first = commit("feat: begin");
    // Neither a tag nor the commit that 0.1.0 was.
    assert.equal(await sourceVersion(repo, first), undefined);
    git("tag", "v0.2.0");
    assert.equal(await sourceVersion(repo, first), "0.2.0");
    const second = commit("fix: a");
    git("tag", "v0.2.1-beta.1");
    assert.equal(await sourceVersion(repo, second), "0.2.1-dev.1");
    commit("docs: b");
    const last = commit("feat(web): c");
    assert.equal(await sourceVersion(repo, last), "0.3.0-dev.3");
    assert.equal(
      await sourceNotes(repo, second, last),
      `### Added\n\n- **web:** c (${last.slice(0, 7)})\n`,
    );
    assert.equal(await sourceNotes(repo, "0".repeat(40), last), undefined);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

// What an update brings, as its card tells the owner: each change, and in plain words what it newly allows.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "vitest";
import { finished, HOLDS } from "./finished.ts";

test("an update says what it newly allows, and which change of what holds agents does not say", async () => {
  const repo = await mkdtemp(join(tmpdir(), "ws-finished-"));
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      ["-c", "user.name=T", "-c", "user.email=t@example.invalid", ...args],
      { cwd: repo, encoding: "utf8" },
    ).trim();
  const commit = async (file: string, message: string) => {
    await mkdir(dirname(join(repo, file)), { recursive: true });
    await writeFile(join(repo, file), message);
    git("add", "--", file);
    git("commit", "--quiet", "-m", message);
    return git("rev-parse", "HEAD");
  };
  try {
    git("init", "--quiet", "-b", "dev");
    const now = await commit("a", "feat: first\n\nAllows: Not part of it.");
    await commit("b", "docs: words");
    await commit(
      "apps/core/src/safety/fence/sound.ts",
      "feat: sound\n\nWhy.\n\nAllows: A studio can play sound. That includes recording\n from the microphone.\nCo-Authored-By: T <t@example.invalid>",
    );
    await commit(
      "apps/core/src/safety/auth/auth.ts",
      "fix: keys\n\nAllows: nothing new\n\nCo-Authored-By: T <t@example.invalid>",
    );
    await commit("apps/core/src/safety/fence/fence.ts", "fix: open the fence");
    const next = await finished(repo, "dev", now);
    assert.deepEqual(next.subjects, [
      "fix: open the fence",
      "fix: keys",
      "feat: sound",
      "docs: words",
    ]);
    assert.deepEqual(next.allows, [
      "A studio can play sound. That includes recording from the microphone.",
    ]);
    assert.deepEqual(next.silent, ["fix: open the fence"]);
    assert.deepEqual((await finished(repo, "dev", next.commit)).silent, []);
  } finally {
    await rm(repo, { recursive: true, force: true });
  }
  // They are named by hand: one that moved would be watched no longer.
  for (const path of HOLDS)
    assert.ok(
      existsSync(join(import.meta.dirname, "../../../../..", path)),
      path,
    );
});

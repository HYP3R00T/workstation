import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

test("Workstation Dev, which signs every browser in, does not start on the owner's data", () => {
  const user = mkdtempSync(join(tmpdir(), "ws-main-"));
  try {
    const { WORKSTATION_HOME: _, ...env } = process.env;
    const { status, stderr } = spawnSync(
      process.execPath,
      [join(import.meta.dirname, "main.ts"), "--dev", "--port", "0"],
      { env: { ...env, HOME: user }, encoding: "utf8", timeout: 30_000 },
    );
    assert.equal(status, 1);
    assert.match(stderr, /--dev needs data of its own/);
    assert.equal(existsSync(join(user, ".workstation")), false);
  } finally {
    rmSync(user, { recursive: true, force: true });
  }
});

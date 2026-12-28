import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, test } from "vitest";
import { type RunningCore, startCore } from "../../core.ts";
import { signIn } from "../../testing/helpers.ts";
import { createLogger } from "./logger.ts";
import { redact } from "./redact.ts";

const lines = async (dir: string) =>
  (await readFile(join(dir, "core.log"), "utf8"))
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as Record<string, unknown>);

describe("Logging", () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "workstation-log-test-"));
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  test("redact removes tokens and keys but keeps IDs and paths", () => {
    const text = [
      "Authorization: Bearer abc.def-123",
      "key sk-ant-api03-AAAAAAAAAAAAAAAAAAAAAAAA",
      "https://x.invalid/cb?code=SECRETCODE123&state=1",
      '{"access_token": "ya29.zzzzzzzzzzzzzz"}',
      "raw 0123456789abcdefABCDEF0123456789abcdef",
      "session 2b1f6a3e-8c1d-4f7a-9e2b-5d6c7b8a9f01",
      "/home/someone/.workstation/core/preferences.json",
    ].join("\n");
    const out = redact(text);
    for (const secret of [
      "abc.def-123",
      "sk-ant-api03",
      "SECRETCODE123",
      "ya29",
      "0123456789abcdefABCDEF",
    ]) {
      assert.ok(!out.includes(secret), `${secret} leaked: ${out}`);
    }
    assert.match(out, /2b1f6a3e-8c1d-4f7a-9e2b-5d6c7b8a9f01/);
    assert.match(
      out,
      /\/home\/someone\/\.workstation\/core\/preferences\.json/,
    );
  });

  test("writes JSON lines owner-only, hides secret fields, and follows the level", async () => {
    const log = createLogger({ dir, console: false });
    log.debug("not written at info");
    log.info("signed in", { token: "t0p-s3cret", nested: { apiKey: "k" } });
    log.error("failed", {
      error: new Error("bad key sk-AAAAAAAAAAAAAAAAAAAAAAAA"),
    });
    log.setLevel("debug");
    log.debug("written at debug");
    log.close();
    const entries = await lines(dir);
    assert.deepEqual(
      entries.map((entry) => entry.msg),
      ["signed in", "failed", "written at debug"],
    );
    assert.equal(entries[0]?.level, "info");
    assert.equal(entries[0]?.token, "[hidden]");
    assert.deepEqual(entries[0]?.nested, { apiKey: "[hidden]" });
    assert.doesNotMatch(JSON.stringify(entries[1]), /sk-A/);
    assert.equal((await stat(join(dir, "core.log"))).mode & 0o777, 0o600);
  });

  test("rotates past the size limit and keeps a few old files", async () => {
    const rotating = join(dir, "rotating");
    for (let run = 0; run < 5; run++) {
      const log = createLogger({
        dir: rotating,
        console: false,
        maxBytes: 2000,
        keep: 2,
      });
      for (let n = 0; n < 200; n++) log.info(`line ${n} of run ${run}`);
      log.close();
    }
    const files = (await readdir(rotating)).sort();
    assert.deepEqual(files, ["core.1.log", "core.2.log", "core.log"]);
    for (const file of files) {
      assert.ok((await stat(join(rotating, file))).size < 40_000);
    }
  });

  describe("in Core", () => {
    let home: string;
    let core: RunningCore;
    beforeAll(async () => {
      home = await mkdtemp(join(tmpdir(), "workstation-log-core-test-"));
      core = await startCore({
        scripted: true,
        home,
        port: 0,
        logToConsole: false,
      });
    });
    afterAll(async () => {
      await core.close();
      await rm(home, { recursive: true, force: true });
    });

    test("logs sign-in and requests without the login code, and the level preference applies", async () => {
      const cookie = await signIn(core.url, core.home.token);
      const get = await fetch(`${core.url}/api/preferences`, {
        headers: { cookie },
      });
      const { revision } = (await get.json()) as { revision: string };
      await fetch(`${core.url}/api/preferences`, {
        method: "PATCH",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ revision, set: { "logging.level": "debug" } }),
      });
      await fetch(`${core.url}/api/session?code=SHOULD-NOT-APPEAR`, {
        headers: { cookie },
      });
      await new Promise((resolve) => setTimeout(resolve, 50));
      const text = await readFile(join(core.home.logs, "core.log"), "utf8");
      assert.match(text, /"msg":"signed in browser session/);
      assert.match(text, /"msg":"GET \/api\/session 200"/);
      assert.doesNotMatch(text, /SHOULD-NOT-APPEAR/);
      assert.ok(
        !text.includes((await readFile(core.home.token, "utf8")).trim()),
      );
    });
  });
});

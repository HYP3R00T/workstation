// The desktop app of Workstation Dev: which links it may have opened outside the fence, and what it is told of Core.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { promisify } from "node:util";
import { linkIn } from "../dev/window.ts";

const home = mkdtempSync(join(tmpdir(), "ws-dev-window-"));
after(() => rmSync(home, { recursive: true, force: true }));

test("only web and mail addresses are opened", () => {
  assert.equal(linkIn("https://a.example/x?y=1"), "https://a.example/x?y=1");
  assert.equal(linkIn("mailto:a@b.example"), "mailto:a@b.example");
  for (const line of ["file:///etc/passwd", "javascript:1", "--help", "", "/x"])
    assert.equal(linkIn(line), undefined, line);
});

const ask = async (command: string) => {
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [join(import.meta.dirname, "../dev/command.ts"), command, "--json"],
    { env: { ...process.env, WORKSTATION_HOME: home } },
  );
  return JSON.parse(stdout);
};

test("the window gets Dev's live page and a sign-in, and hears when Dev has ended", async () => {
  const core = createServer((req, res) => {
    const isOwner = req.headers.authorization === "Bearer the-token";
    res.statusCode = req.url === "/" || isOwner ? 200 : 401;
    res.end(JSON.stringify({ url: `http://x${req.url}` }));
  });
  await new Promise<void>((done) => core.listen(0, "127.0.0.1", done));
  const url = `http://127.0.0.1:${(core.address() as AddressInfo).port}`;
  const page = "http://dev.localhost:5174";
  mkdirSync(join(home, "core"));
  writeFileSync(join(home, "core/token"), "the-token\n");
  writeFileSync(join(home, "core/running.json"), JSON.stringify({ url, page }));
  const now = await ask("status");
  assert.equal(now.core.running, true);
  assert.equal(now.core.url, page);
  assert.deepEqual(await ask("login"), {
    ok: true,
    url: "http://x/api/login-links?for=desktop",
  });
  assert.deepEqual(await ask("start"), { ok: true });
  await new Promise((done) => core.close(done));
  assert.equal((await ask("status")).core.running, false);
  assert.match((await ask("start")).error, /mise run dev:desktop/);
});

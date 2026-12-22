import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pageAt, screenshot } from "../../../../scripts/preview-screenshot.ts";

const state = { pid: process.pid, port: 7531, tree: "", startedAt: "" };

test("screenshots refuse a missing preview and the live Core port", async () => {
  const options = { out: "unexpected.png" };
  await assert.rejects(
    screenshot("unused", undefined, options),
    /No managed preview/,
  );
  await assert.rejects(
    screenshot("unused", { ...state, port: 7431 }, options),
    /live Core port/,
  );
});

test("screenshot routes are / or app hash routes, not URLs or server endpoints", () => {
  const origin = "http://127.0.0.1:7531";
  assert.equal(pageAt(origin, "/").href, `${origin}/`);
  assert.equal(pageAt(origin, "/#/gallery").href, `${origin}/#/gallery`);
  for (const route of [
    "http://127.0.0.1:7431/",
    "//127.0.0.1:7431/",
    "/\\example.com/",
    "/login",
    "/api/workspace",
  ])
    assert.throws(() => pageAt(origin, route), /hash route/);
});

test("sign-in sends the preview's own token and refuses a login link on another origin", async (t) => {
  const home = await mkdtemp(join(tmpdir(), "ws-preview-auth-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  await mkdir(join(home, "core"));
  await writeFile(join(home, "core", "token"), "preview token\n");
  const seen: (string | undefined)[] = [];
  const server = createServer((req, res) => {
    seen.push(req.headers.authorization);
    res.end(JSON.stringify({ url: "http://127.0.0.1:7431/login?code=x" }));
  });
  t.after(() => server.close());
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const port = (server.address() as AddressInfo).port;
  await assert.rejects(
    screenshot(home, { ...state, port }, { out: join(home, "x.png") }),
    /Could not sign in/,
  );
  assert.deepEqual(seen, ["Bearer preview token"]);
});

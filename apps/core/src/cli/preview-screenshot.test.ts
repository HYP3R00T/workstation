import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pageAt, screenshot } from "../../../../scripts/preview-screenshot.ts";

const refused = /No verified managed preview/;

test("screenshots refuse live Core and an unrelated listener before any request", async (t) => {
  const home = await mkdtemp(join(tmpdir(), "ws-preview-guard-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  let requests = 0;
  const server = createServer((_req, res) => {
    requests++;
    res.writeHead(500).end();
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const { port } = server.address() as AddressInfo;
  const state = {
    pid: process.pid,
    port,
    tree: process.cwd(),
    startedAt: new Date().toISOString(),
  };
  const options = { out: join(home, "unexpected.png") };
  await assert.rejects(screenshot(home, undefined, options), refused);
  await writeFile(
    join(home, "core.json"),
    JSON.stringify({
      pid: state.pid,
      url: "http://127.0.0.1:7431",
    }),
  );
  await assert.rejects(
    screenshot(home, { ...state, port: 7431 }, options),
    refused,
  );
  await writeFile(
    join(home, "core.json"),
    JSON.stringify({
      pid: state.pid,
      url: `http://127.0.0.1:${port}`,
    }),
  );
  await assert.rejects(screenshot(home, state, options), refused);
  assert.equal(requests, 0);
});

test("screenshot routes are app hash routes, not URLs or server endpoints", () => {
  const origin = "http://127.0.0.1:7531";
  assert.equal(pageAt(origin, "/#/gallery").href, `${origin}/#/gallery`);
  for (const route of [
    "http://127.0.0.1:7431/",
    "https://example.com/",
    "//127.0.0.1:7431/",
    "/\\example.com/",
    "/login",
    "/api/workspace",
  ])
    assert.throws(() => pageAt(origin, route), /hash route/);
});

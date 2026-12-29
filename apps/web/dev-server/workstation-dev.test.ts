// Workstation Dev's page signs a browser in by itself, by its own name only, and leaves everything else alone.
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer as createVite, type ViteDevServer } from "vite";
import { afterAll, beforeAll, test } from "vitest";
import { workstationDev } from "./workstation-dev.ts";

const HOST = "dev.localhost:5174";
let folder: string;
let core: Server;
let vite: ViteDevServer;
let page: Server;
let links = 0;

const listen = async (server: Server) => {
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return (server.address() as AddressInfo).port;
};

/** Opens a path as a browser does, by the name `host`. */
const open = (path: string, headers: Record<string, string> = {}) =>
  new Promise<{ status?: number; location?: string; body: string }>(
    (done, fail) => {
      request(
        {
          host: "127.0.0.1",
          port: (page.address() as AddressInfo).port,
          path,
          headers: { host: HOST, accept: "text/html", ...headers },
        },
        async (answer) => {
          let body = "";
          for await (const part of answer) body += part;
          done({
            status: answer.statusCode,
            location: answer.headers.location,
            body,
          });
        },
      )
        .once("error", fail)
        .end();
    },
  );

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "workstation-dev-page-"));
  await writeFile(join(folder, "token"), "the-token\n");
  await writeFile(
    join(folder, "index.html"),
    '<head><link rel="icon" href="/favicon.svg" /><title>Workstation</title></head>',
  );
  // Core knows a sign-in's cookie by the address it is sent to, as the real one does.
  core = createServer((req, res) => {
    if (req.url === "/api/session")
      res.statusCode =
        req.headers.host === HOST && req.headers.cookie === "in=1" ? 200 : 401;
    else if (req.headers.authorization !== "Bearer the-token")
      res.statusCode = 401;
    else {
      links += 1;
      res.write(JSON.stringify({ url: `http://${HOST}/login?code=${links}` }));
    }
    res.end();
  });
  const port = await listen(core);
  vite = await createVite({
    ...{ root: folder, configFile: false, logLevel: "silent" },
    ...{ cacheDir: join(folder, "cache"), appType: "spa" },
    server: { middlewareMode: true, ws: false },
    plugins: [
      workstationDev({
        core: `http://127.0.0.1:${port}`,
        host: HOST,
        token: join(folder, "token"),
      }),
    ],
  });
  page = createServer(vite.middlewares);
  await listen(page);
});

afterAll(async () => {
  page.close();
  core.close();
  await vite.close();
  await rm(folder, { recursive: true, force: true });
});

test("a browser without a sign-in is sent to a login link, and one with it gets the page", async () => {
  const first = await open("/");
  assert.equal(first.status, 302);
  assert.match(first.location ?? "", /^http:\/\/dev\.localhost:5174\/login\?/);
  const { status, body } = await open("/", { cookie: "in=1" });
  assert.equal(status, 200);
  assert.match(body, /<title>Workstation Dev<\/title>/);
  assert.match(body, /<meta name="workstation-dev" content="[^"]+"/);
  assert.match(body, /href="data:image\/svg/);
});

test("another name for this computer leads to its own one, and signs nobody in", async () => {
  const before = links;
  const { location } = await open("/x", { host: "127.0.0.1:5174" });
  assert.equal(location, `http://${HOST}/x`);
  assert.equal(links, before);
});

test("files, calls and a sign-in that failed get no login link", async () => {
  const before = links;
  await open("/api/session");
  await open("/a.js", { "sec-fetch-dest": "script" });
  await open("/?login=expired");
  assert.equal(links, before);
});

test("a link on another site opens the page once more from here, where the sign-in counts", async () => {
  const before = links;
  const { status, body } = await open("/", { "sec-fetch-site": "cross-site" });
  assert.equal(status, 200);
  assert.match(body, /location\.replace\("\/\?open" \+ location\.hash\)/);
  assert.equal(links, before);
  const { location } = await open("/?open", {
    "sec-fetch-site": "same-origin",
  });
  assert.equal(location, "/");
});

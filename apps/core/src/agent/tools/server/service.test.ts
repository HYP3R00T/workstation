// Servers at an address that want a sign-in, those a studio brings, and a project's in place of the owner's.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, test } from "vitest";
import { silentLogger } from "../../../base/logging/logger.ts";
import type { Plugin, Plugins } from "../../../base/shared/plugins.ts";
import type { StudioRoots } from "../../../base/shared/studio-roots.ts";
import { Yeses } from "../../../base/storage/yeses.ts";
import { until } from "../../../testing/helpers.ts";
import { createToolCatalog } from "../catalog.ts";
import { parseServer, reach, secretsOf } from "./file.ts";
import { McpServers } from "./service.ts";
import { SERVICES, serviceFile } from "./services.ts";

const NOTES = join(import.meta.dirname, "fixtures/notes.mjs");
const program = JSON.stringify({ command: process.execPath, args: [NOTES] });

const open = async (studios?: StudioRoots, plugins?: Plugins) => {
  const base = await mkdtemp(join(tmpdir(), "servers-"));
  const owner = join(base, "own");
  await mkdir(join(owner, "mcp"), { recursive: true });
  const catalog = createToolCatalog();
  const files = {
    servers: join(base, "servers.json"),
    signIns: join(base, "sign-ins.json"),
  };
  const servers = await McpServers.open({
    owner,
    userHome: base,
    studios,
    plugins,
    yeses: await Yeses.open(join(base, "yeses.json")),
    catalog,
    files,
    folderOf: () => undefined,
    secrets: () => ({}),
    log: silentLogger,
  });
  afterAll(() => servers.close());
  const allow = async (key: string, on = true) =>
    servers.allow(key, on, servers.get(key).hash);
  const names = (projectId?: string) =>
    catalog
      .enabled({ projectId }, true)
      .map(({ name }) => name)
      .filter((name) => name.startsWith("mcp__"));
  return { base, owner, servers, catalog, files, allow, names };
};

test("a plugin's server waits for the yes like any other, and goes with the plugin", async () => {
  const folder = await mkdtemp(join(tmpdir(), "plugin-"));
  await writeFile(
    join(folder, ".mcp.json"),
    JSON.stringify({ mcpServers: { notes: JSON.parse(program) } }),
  );
  let there: Plugin[] = [{ id: "shop-notes@shop", folder }];
  const { servers, catalog, allow, names } = await open(
    undefined,
    async () => there,
  );
  await servers.read([]);
  const key = "mcp:plugin:shop-notes@shop/shop-notes-notes";
  assert.equal(servers.get(key).state, "off");
  assert.deepEqual(names(), []);
  await allow(key);
  assert.equal(names().length, 4);
  assert.equal(
    catalog.groups.find(({ id }) => id === key)?.plugin,
    "shop-notes@shop",
  );
  there = [];
  await servers.read([]);
  assert.deepEqual(names(), []);
});

test("a project's server takes the place of the owner's, and a studio's goes with the studio", async () => {
  const studios: StudioRoots = { list: [] };
  const { base, owner, servers, catalog, allow, names } = await open(studios);
  const garden = join(base, "garden");
  const studio = join(base, "studio/mcp");
  await mkdir(join(garden, ".agents/mcp"), { recursive: true });
  await mkdir(studio, { recursive: true });
  await writeFile(join(owner, "mcp/notes.json"), program);
  await writeFile(join(garden, ".agents/mcp/notes.json"), program);
  await writeFile(join(studio, "more.json"), program);
  const projects = [{ id: "g", name: "Garden", folders: [garden] }];
  const has = (projectId: string | undefined, from: string) =>
    catalog
      .resolve({ projectId }, true)
      .some((group) => group.id === `mcp:${from}/notes`);
  await servers.read(projects);
  await allow("mcp:own/notes");
  assert.equal(names("g").length, 4);
  // The project's waits, so the owner's goes on.
  assert.ok(has("g", "own") && has("g", "project:g"));
  await allow("mcp:project:g/notes");
  assert.ok(!has("g", "own") && has(undefined, "own"));
  assert.equal(names("g").length, 4);
  assert.ok(!has(undefined, "project:g"));

  studios.list = [{ id: "s", name: "Sam", folder: base, mcp: studio }];
  await servers.read(projects);
  await allow("mcp:studio:s/more");
  assert.equal(names().length, 8);
  studios.list = [];
  await servers.read(projects);
  assert.equal(names().length, 4);
});

test("the file says what it reaches, and an unnamed version is pointed out", () => {
  const says = (entry: object) => {
    const file = parseServer("x", JSON.stringify(entry));
    assert.ok(!("problem" in file));
    return reach(file);
  };
  assert.match(says({ command: "npx", args: ["-y", "@a/b"] }), /No version/);
  assert.doesNotMatch(
    says({ command: "npx", args: ["-y", "@a/b@1.2.3"] }),
    /No version/,
  );
  assert.match(says({ url: "https://a.example/mcp" }), /network, at a.example/);
  assert.ok("problem" in parseServer("x", '{"type":"sse","url":"http://a"}'));
});

/** A server behind OAuth, all in one: the resource, its metadata, and the pages of its sign-in. */
async function guardedServer(onlyCalls = false): Promise<{
  url: string;
  server: Server;
  asked: string[];
}> {
  const asked: string[] = [];
  const server = createServer(async (request, response) => {
    const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const { pathname, searchParams } = new URL(request.url ?? "/", at);
    let body = "";
    for await (const chunk of request) body += chunk;
    asked.push(`${request.method} ${pathname}`);
    const send = (value: object, status = 200, headers = {}) => {
      response.writeHead(status, {
        "content-type": "application/json",
        ...headers,
      });
      response.end(JSON.stringify(value));
    };
    if (pathname.startsWith("/.well-known/oauth-protected-resource"))
      return send({ resource: `${at}/mcp`, authorization_servers: [at] });
    if (pathname.startsWith("/.well-known/"))
      return send({
        issuer: at,
        authorization_endpoint: `${at}/authorize`,
        token_endpoint: `${at}/token`,
        registration_endpoint: `${at}/register`,
        response_types_supported: ["code"],
        code_challenge_methods_supported: ["S256"],
      });
    if (pathname === "/register")
      return send({ ...JSON.parse(body), client_id: "us" }, 201);
    if (pathname === "/authorize") {
      const back = new URL(searchParams.get("redirect_uri") ?? "");
      back.searchParams.set("code", "c0de");
      back.searchParams.set("state", searchParams.get("state") ?? "");
      response.writeHead(302, { location: back.href });
      return response.end();
    }
    if (pathname === "/token")
      return send({ access_token: "t0ken", token_type: "Bearer" });
    if (
      request.headers.authorization !== "Bearer t0ken" &&
      !(onlyCalls && !body.includes("tools/call"))
    )
      return send({}, 401, {
        "www-authenticate": `Bearer resource_metadata="${at}/.well-known/oauth-protected-resource/mcp"`,
      });
    if (request.method !== "POST") return send({}, 405);
    const { id, method, params } = JSON.parse(body);
    if (id === undefined) {
      response.writeHead(202);
      return response.end();
    }
    return send({
      jsonrpc: "2.0",
      id,
      result:
        method === "initialize"
          ? {
              protocolVersion: params.protocolVersion,
              capabilities: { tools: {} },
              serverInfo: { name: "guarded", version: "1" },
            }
          : { tools: [{ name: "look", inputSchema: { type: "object" } }] },
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  afterAll(() => server.close());
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}/mcp`, server, asked };
}

test("a server that wants a sign-in is there once the person finished it, and forgets it with the yes", async () => {
  const { url, asked } = await guardedServer();
  const { owner, servers, files, allow, names } = await open();
  await writeFile(join(owner, "mcp/guarded.json"), JSON.stringify({ url }));
  await servers.read();
  const { signIn } = await allow("mcp:own/guarded");
  assert.match(signIn ?? "", /\/authorize\?/);
  assert.deepEqual(names(), []);
  // The person's browser: it follows the page back to Workstation.
  assert.equal((await fetch(signIn as string)).status, 200);
  await until(() => (names().length === 1 ? true : undefined));
  assert.deepEqual(names(), ["mcp__guarded__look"]);
  assert.match(await readFile(files.signIns, "utf8"), /t0ken/);
  assert.equal((await stat(files.signIns)).mode & 0o077, 0);

  await allow("mcp:own/guarded", false);
  assert.deepEqual(names(), []);
  assert.doesNotMatch(await readFile(files.signIns, "utf8"), /t0ken/);
  assert.ok(asked.includes("POST /token"));
});

test("a server that connects without a sign-in and refuses only the calls still gets one", async () => {
  const { url } = await guardedServer(true);
  const { owner, servers, allow, names } = await open();
  await writeFile(
    join(owner, "mcp/mail.json"),
    JSON.stringify({ url, oauth: { clientId: "app", scope: "read" } }),
  );
  await servers.read();
  const { signIn } = await allow("mcp:own/mail");
  const page = new URL(signIn ?? "");
  assert.equal(page.searchParams.get("client_id"), "app");
  assert.equal(page.searchParams.get("scope"), "read");
  assert.deepEqual(names(), []);
  assert.equal((await fetch(page)).status, 200);
  await until(() => (names().length === 1 ? true : undefined));
  // Signed in, the yes needs no other sign-in.
  assert.deepEqual(await allow("mcp:own/mail"), {});
});

test("each ready service is a server file that asks for no more than it names", () => {
  for (const service of SERVICES)
    for (const changes of [false, true]) {
      const file = parseServer(
        service.id,
        serviceFile(service, { changes, clientId: "app" }),
      );
      assert.ok(!("problem" in file) && file.kind === "http", service.id);
      const { oauth, headers } = file.config;
      assert.deepEqual(
        secretsOf(file),
        [service.app?.secret ?? service.token?.secret].filter(Boolean),
      );
      // What cannot be limited by its address or its token names its rights.
      if (service.always !== true && headers === undefined)
        assert.ok(oauth?.scope, service.id);
      if (!changes)
        assert.doesNotMatch(oauth?.scope ?? "", /write|modify|send|\.file/);
    }
});

// Private add-ons and repositories with several, from a small git server on this computer that wants a sign-in.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  AddOnChoice,
  AddOnList,
  AddOnLook,
  StudioInfo,
} from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../../testing/scripted-core.ts";

let s: ScriptedCore;
let base: string;
let server: Server;
let site: string;
const seen: string[] = [];
const usualConfig = process.env.GIT_CONFIG_GLOBAL;

const git = (folder: string, ...args: string[]) =>
  execFileSync(
    "git",
    [
      ...["-c", "user.name=t", "-c", "user.email=t@example.com"],
      ...["-c", "commit.gpgsign=false", ...args],
    ],
    { cwd: folder, stdio: "pipe" },
  ).toString();

const save = async (folder: string, files: Record<string, string>) => {
  for (const [path, text] of Object.entries(files)) {
    await mkdir(join(folder, path, ".."), { recursive: true });
    await writeFile(join(folder, path), text);
  }
  git(folder, "add", "-A");
  git(folder, "commit", "-qm", "x", "--no-verify");
};
const manifest = (id: string, version = "1.0.0") =>
  JSON.stringify({ id, name: `The ${id}`, api: 1, version });

/** git's own server side, for those who say they are `me` with the right password. */
const serve = () =>
  createServer((req, res) => {
    const said = req.headers.authorization ?? "";
    seen.push(said);
    if (said !== `Basic ${Buffer.from("me:right-key").toString("base64")}`) {
      res.writeHead(401, { "www-authenticate": 'Basic realm="x"' }).end();
      return;
    }
    const { pathname, search } = new URL(req.url ?? "/", "http://x");
    const child = spawn("git", ["http-backend"], {
      env: {
        PATH: process.env.PATH,
        GIT_PROJECT_ROOT: base,
        GIT_HTTP_EXPORT_ALL: "1",
        PATH_INFO: pathname,
        QUERY_STRING: search.slice(1),
        REQUEST_METHOD: req.method,
        CONTENT_TYPE: req.headers["content-type"] ?? "",
        HTTP_CONTENT_ENCODING: req.headers["content-encoding"] ?? "",
        HTTP_GIT_PROTOCOL: String(req.headers["git-protocol"] ?? ""),
      },
    });
    req.pipe(child.stdin);
    const out: Buffer[] = [];
    child.stdout.on("data", (part) => out.push(part));
    child.on("close", () => {
      const all = Buffer.concat(out);
      const end = all.indexOf("\r\n\r\n");
      for (const line of all.subarray(0, end).toString().split("\r\n")) {
        const [name = "", value = ""] = line.split(": ");
        if (name === "Status") res.statusCode = Number.parseInt(value, 10);
        else res.setHeader(name, value);
      }
      res.end(all.subarray(end + 4));
    });
  });

const look = (body: object) =>
  s.request<AddOnLook & { choices?: AddOnChoice[]; error?: string }>(
    "POST",
    "/api/add-ons/look",
    body,
  );

/** What git on this computer answers when asked for a sign-in. */
const signedInAs = (password: string) =>
  writeFile(
    join(base, "config"),
    `[credential]\n\thelper = "!f() { test $1 = get && echo username=me && echo password=${password}; }; f"\n`,
  );

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), "workstation-private-"));
  process.env.GIT_CONFIG_GLOBAL = join(base, "config");
  await writeFile(join(base, "config"), "");
  server = serve();
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  site = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  s = await scriptedCore({ studios: { watch: false, localLinks: true } });
});
afterAll(async () => {
  await s.close();
  server.close();
  if (usualConfig === undefined) delete process.env.GIT_CONFIG_GLOBAL;
  else process.env.GIT_CONFIG_GLOBAL = usualConfig;
  await rm(base, { recursive: true, force: true });
});

test("a private repository is read with the person's git sign-in only after they said so, also for updates", async () => {
  const folder = join(base, "me", "private.git");
  await mkdir(folder, { recursive: true });
  git(folder, "init", "-q", "-b", "main");
  await save(folder, { "studio.json": manifest("private") });
  const link = `${site}/me/private`;

  await signedInAs("right-key");
  const without = await look({ link });
  assert.equal(without.status, 404);
  assert.match(without.body.error ?? "", /or it is private/);
  assert.deepEqual([...new Set(seen)], [""], "no sign-in was sent");

  await signedInAs("wrong-key");
  const wrong = await look({ link, signIn: true });
  assert.equal(wrong.status, 404);
  assert.match(wrong.body.error ?? "", /your sign-in cannot read it/);
  await writeFile(join(base, "config"), "");
  assert.match(
    (await look({ link, signIn: true })).body.error ?? "",
    /git has no sign-in for 127\.0\.0\.1/,
  );

  await signedInAs("right-key");
  const { body } = await look({ link, signIn: true });
  assert.equal(body.id, "private");
  assert.ok(!JSON.stringify(body).includes("right-key"));
  const installed = await s.request<StudioInfo>("POST", "/api/add-ons", {
    mark: body.mark,
  });
  assert.equal(installed.status, 200);
  // What is kept says that the sign-in may be used, and not what it is.
  const kept = await readFile(s.core.data.studioConfig, "utf8");
  assert.match(kept, /"signIn": true/);
  assert.ok(!kept.includes("right-key"));

  await save(folder, { "studio.json": manifest("private", "1.1.0") });
  const update = await s.request<{ look?: AddOnLook }>(
    "POST",
    "/api/studios/private/update/look",
  );
  assert.equal(update.body.look?.version, "1.1.0");
});

test("a repository with several add-ons lets the person choose, and a list of repositories is kept", async () => {
  const folder = join(base, "several");
  await mkdir(folder);
  git(folder, "init", "-q", "-b", "main");
  await save(folder, {
    "one/studio.json": manifest("one"),
    "two/studio.json": "{ not json",
  });
  const link = `file://${folder}`;
  const { status, body } = await look({ link });
  assert.equal(status, 200);
  assert.deepEqual(body.choices, [
    { folder: "one", name: "The one", description: "" },
    { folder: "two", name: "two", description: "" },
  ]);
  assert.equal((await look({ link, folder: "one" })).body.id, "one");
  assert.equal((await look({ link, folder: "../x" })).status, 400);

  const list = (repositories: string[]) =>
    s.request<AddOnList>("PUT", "/api/add-ons", { repositories });
  assert.deepEqual(
    (await list(["a/b", "https://github.com/A/b.git", "c/d"])).body,
    { repositories: ["a/b", "c/d"] },
  );
  assert.equal((await list(["file.txt"])).status, 400);
  assert.deepEqual(
    (await s.request<AddOnList>("GET", "/api/add-ons")).body.repositories,
    ["a/b", "c/d"],
  );
});

// A website as a studio: its page is packed with what it uses, its fetches reach the studio's routes, and its Core part can
// ask the person's models.
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type {
  Preferences,
  StudioInfo,
  StudioProblems,
} from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import { silentLogger } from "../../../base/logging/logger.ts";
import { type RunningCore, startCore } from "../../../core.ts";
import { client, signIn } from "../../../testing/helpers.ts";
import { buildPage } from "./build.ts";

const SITE = fileURLToPath(new URL("../fixtures/site", import.meta.url));

let base: string;
let core: RunningCore;
let cookie: string;
const request = client(() => ({ url: core.url, cookie }));
const site = <T>(method: string, path: string, body?: unknown) =>
  request<T>(method, `/api/studios/site/api${path}`, body);

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), "ws-page-"));
  const home = join(base, "data");
  await cp(SITE, join(home, "studios", "site"), { recursive: true });
  core = await startCore({
    scripted: true,
    home,
    port: 0,
    log: silentLogger,
    picker: null,
    userHome: join(base, "home"),
    studios: { watch: false },
  });
  cookie = await signIn(core.url, core.home.token);
  const { body } = await request<StudioInfo>("PUT", "/api/studios/site", {
    enabled: true,
  });
  assert.equal(body.error, undefined);
  assert.equal(body.webVersion, 1);
});

afterAll(async () => {
  await core.close();
  await rm(base, { recursive: true, force: true });
});

test("the page comes whole, without the app's styles, and what cannot load is named", async () => {
  const { code, css } = (
    await request<{ code: string; css: string }>("GET", "/api/studios/site/web")
  ).body;
  assert.equal(css, "");
  assert.match(code, /data:image\/svg\+xml;base64/);
  assert.match(code, /Georgia/, "a style sheet's own import");
  assert.match(code, /servings each/, "a plain script");
  assert.doesNotMatch(code, /from "\.\/api\.js"/);
  const { problems } = (
    await request<StudioProblems>("GET", "/api/studios/site/problems")
  ).body;
  assert.equal(problems.length, 1);
  assert.match(JSON.stringify(problems), /fonts\.example\.com/);
});

test("a page takes nothing from outside its own folder", async () => {
  const folder = join(base, "outside");
  await mkdir(join(folder, "site"), { recursive: true });
  await writeFile(join(folder, "private.css"), ".private { color: red }");
  await writeFile(
    join(folder, "site", "index.html"),
    '<link rel="stylesheet" href="../private.css"><style>@import "../private.css";</style><a href="more.html">More</a><p onclick="go()">Go</p>',
  );
  const { code, notes } = await buildPage("outside", folder, "site/index.html");
  assert.doesNotMatch(code, /color: red/);
  assert.equal(notes.filter((note) => /not there/.test(note)).length, 1);
  assert.ok(notes.some((note) => /onclick/.test(note)));
  assert.ok(notes.some((note) => /one page/.test(note)));
});

test("a route takes named parts of its path, and every method", async () => {
  const made = await site<{ id: number }>("POST", "/api/recipes", {
    title: "Dal",
  });
  assert.equal(made.status, 201);
  const changed = await site("PATCH", `/api/recipes/${made.body.id}`, {
    cooked: true,
  });
  assert.equal(changed.status, 204);
  assert.deepEqual((await site("GET", "/api/recipes")).body, [
    { id: made.body.id, title: "Dal", cooked: 1 },
  ]);
  assert.equal((await site("PATCH", "/api/recipes")).status, 404);
});

test("a studio asks the person's models, and says so when there is none", async () => {
  const none = await site("POST", "/api/ask", "reply with: Soup");
  assert.equal(none.status, 500);
  assert.match(JSON.stringify(none.body), /Needs an account/);
  const { revision } = (await request<Preferences>("GET", "/api/preferences"))
    .body;
  await request("PATCH", "/api/preferences", {
    revision,
    set: { "models.background": "stub/stub-1" },
  });
  // The stub model answers what the text tells it to.
  const said = await site("POST", "/api/ask", "reply with: Soup");
  assert.deepEqual(said.body, { said: "Soup" });
  const decided = await site(
    "POST",
    "/api/decide",
    'reply with: {"quick": "yes"}',
  );
  assert.deepEqual(decided.body, { quick: { type: "bool", answer: true } });
  const odd = await site("POST", "/api/decide", 'reply with: {"quick": "?"}');
  assert.equal(odd.status, 500);
});

// Studio folders that come, change and go while Core runs, in every folder it looks in, without a restart.
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { StudioInfo, StudioList } from "@workstation/protocol";
import { STUDIO_API } from "@workstation/studio-api";
import { afterAll, beforeAll, test } from "vitest";
import { silentLogger } from "../../../base/logging/logger.ts";
import { type RunningCore, startCore } from "../../../core.ts";
import {
  client,
  EventStream,
  signIn,
  until,
} from "../../../testing/helpers.ts";
import { apiMisfit } from "../manifest.ts";

const FIXTURE = fileURLToPath(new URL("../fixtures/hello", import.meta.url));

let base: string;
let core: RunningCore;
let cookie: string;
const request = client(() => ({ url: core.url, cookie }));
const list = async () =>
  (await request<StudioList>("GET", "/api/studios")).body;
const hello = async () =>
  (await list()).studios.find((item) => item.id === "hello");

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), "ws-find-studios-"));
  await mkdir(join(base, "mine"));
  core = await startCore({
    scripted: true,
    home: join(base, "data"),
    port: 0,
    log: silentLogger,
    picker: null,
    userHome: join(base, "home"),
  });
  cookie = await signIn(core.url, core.home.token);
});

afterAll(async () => {
  await core.close();
  await rm(base, { recursive: true, force: true });
});

test("a folder put in Core's own studio folder is found, and open pages are told", async () => {
  const stream = await EventStream.open(core.url, cookie);
  await cp(FIXTURE, join(core.data.studioCode, "hello"), { recursive: true });
  const { list: told } = await stream.next("studios", (event) =>
    event.list.studios.some((item) => item.id === "hello"),
  );
  assert.equal(told.studios[0]?.enabled, false);
  await stream.close();
  const on = await request<StudioInfo>("PUT", "/api/studios/hello", {
    enabled: true,
  });
  assert.equal(on.body.running, true, on.body.error);
});

test("what a studio's Core part emits comes on the page's one stream", async () => {
  const stream = await EventStream.open(core.url, cookie);
  await request("POST", "/api/studios/hello/api/count");
  const { event } = await stream.next(
    "studio",
    ({ id, event }) => id === "hello" && event.kind === "event",
  );
  assert.deepEqual(event, {
    kind: "event",
    type: "counted",
    data: { count: 1 },
  });
  await stream.close();
});

test("a changed studio.json is taken, and one that cannot be read leaves the studio running", async () => {
  const file = join(core.data.studioCode, "hello", "studio.json");
  const manifest = {
    id: "hello",
    name: "Renamed",
    api: 1,
    core: "core/index.ts",
  };
  await writeFile(file, JSON.stringify(manifest));
  await until(
    async () => {
      const now = await hello();
      return now?.name === "Renamed" && now.running;
    },
    10_000,
    "the new name",
  );
  await writeFile(file, '{ "id": "hello", ');
  const broken = await until(
    async () => {
      const now = await hello();
      // It may still be starting again after the change before.
      return now?.error !== undefined && now.running ? now : undefined;
    },
    10_000,
    "the error, and the studio running",
  );
  assert.match(broken.error ?? "", /studio\.json cannot be read/);
  await writeFile(file, JSON.stringify(manifest));
  await until(
    async () => (await hello())?.error === undefined,
    10_000,
    "the error to go",
  );
});

test("one written for another studio API says which side to update, and a running one keeps running", async () => {
  const file = join(core.data.studioCode, "hello", "studio.json");
  const text = await readFile(file, "utf8");
  for (const [api, wanted] of [
    [2, /needs studio API 2, and this Workstation has 1\. Update Workstation/],
    [0.5, /studio\.json cannot be read: api/],
  ] as const) {
    await writeFile(file, JSON.stringify({ ...JSON.parse(text), api }));
    const now = await until(
      async () => {
        const found = await hello();
        return wanted.test(found?.error ?? "") ? found : undefined;
      },
      10_000,
      `the message for ${api}`,
    );
    assert.equal(now.running, true);
  }
  await request("PUT", "/api/studios/hello", { enabled: false });
  await writeFile(file, JSON.stringify({ ...JSON.parse(text), api: 2 }));
  await until(async () => (await hello())?.error === undefined, 10_000, "it");
  const on = await request<StudioInfo>("PUT", "/api/studios/hello", {
    enabled: true,
  });
  assert.equal(on.body.running, false);
  assert.match(on.body.error ?? "", /Update Workstation/);
  await writeFile(file, text);
  await until(async () => (await hello())?.running, 10_000, "it to run");
});

test("an older studio is told to update", () => {
  const studio = { id: "old", name: "Old", api: STUDIO_API - 1 };
  assert.match(apiMisfit(studio) ?? "", /Update the studio/);
  assert.equal(apiMisfit({ ...studio, api: STUDIO_API }), undefined);
});

test("a removed folder stops its studio, and it starts again when the folder is back", async () => {
  const folder = join(core.data.studioCode, "hello");
  await rm(folder, { recursive: true });
  await until(async () => (await hello()) === undefined, 10_000, "its end");
  assert.equal(
    (await request("GET", "/api/studios/hello/api/count")).status,
    404,
  );
  await cp(FIXTURE, folder, { recursive: true });
  await until(async () => (await hello())?.running, 10_000, "its return");
});

test("the owner's extra folders are looked in too, and a folder with a broken studio.json is named", async () => {
  await request("PUT", "/api/studio-folders", {
    folders: [join(base, "mine")],
  });
  const other = join(base, "mine", "other");
  await mkdir(other);
  await writeFile(join(other, "studio.json"), '{ "id": "Not OK", "name": "" }');
  const { unreadable } = await until(
    async () => {
      const now = await list();
      return now.unreadable.length > 0 ? now : undefined;
    },
    10_000,
    "the broken one",
  );
  assert.equal(unreadable[0]?.folder, other);
  assert.match(unreadable[0]?.error ?? "", /id: lower-case letters/);
  await writeFile(
    join(other, "studio.json"),
    '{ "id": "other", "name": "Other", "api": 1 }',
  );
  await until(
    async () => (await list()).studios.some((item) => item.id === "other"),
    10_000,
    "the other one",
  );
});

test("a program it needs that is not installed is named, until it is there", async () => {
  const file = join(core.data.studioCode, "hello", "studio.json");
  const manifest = JSON.parse(await readFile(file, "utf8"));
  const needs = (programs: string[]) =>
    writeFile(file, JSON.stringify({ ...manifest, programs }));
  await needs(["node", "no-such-program"]);
  const missing = await until(async () => (await hello())?.missing);
  assert.deepEqual(missing, ["no-such-program"]);
  assert.equal((await hello())?.running, true);
  await needs(["node"]);
  await until(async () =>
    (await hello())?.missing === undefined ? true : undefined,
  );
});

test("a studio in the folder used before is still found", async () => {
  const older = join(core.home.studios, "before");
  await mkdir(older, { recursive: true });
  await writeFile(
    join(older, "studio.json"),
    '{ "id": "before", "name": "Before", "api": 1 }',
  );
  await until(async () =>
    (await list()).studios.some((item) => item.id === "before"),
  );
});

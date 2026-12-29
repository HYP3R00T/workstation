// Studios the owner takes off the list and adds again, the same one kept in another folder, and where its project works.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { StudioInfo, StudioList } from "@workstation/protocol";
import { afterAll, beforeAll, expect, test } from "vitest";
import type { ScriptedCore } from "../../../testing/scripted-core.ts";

const { home, removeHome } = await import("../../../testing/throwaway-home.ts");
const { scriptedCore } = await import("../../../testing/scripted-core.ts");

let s: ScriptedCore;
let first: string;
/** A repository with the same studio in it, beside other things. */
let engine: string;
const list = async () =>
  (await s.request<StudioList>("GET", "/api/studios")).body;
const find = async () =>
  (await list()).studios.find((item) => item.id === "diary");
const put = (id: string, body: object) =>
  s.request<StudioInfo & { error?: string }>("PUT", `/api/studios/${id}`, body);
const folders = async (...paths: string[]) => {
  const { status } = await s.request("PUT", "/api/studio-folders", {
    folders: paths,
  });
  assert.equal(status, 200);
};
const project = async () =>
  (await s.workspace()).projects.find((item) => item.studio === "diary");

async function write(folder: string, about: object = {}) {
  await mkdir(folder, { recursive: true });
  await writeFile(
    join(folder, "studio.json"),
    JSON.stringify({
      id: "diary",
      name: "Diary",
      api: 1,
      core: "core.ts",
      ...about,
    }),
  );
  await writeFile(
    join(folder, "core.ts"),
    `export default (ctx) => {
      ctx.db.migrate(["create table days (title text)"]);
      ctx.routes.post("/add", () => ctx.db.run("insert into days values ('one')").id);
      ctx.routes.get("/days", () => ({ days: ctx.db.all("select title from days").length }));
    }`,
  );
}

beforeAll(async () => {
  s = await scriptedCore({ studios: { watch: false }, userHome: home });
  first = join(s.core.data.studioCode, "diary");
  engine = await mkdtemp(join(homedir(), "engine-"));
  await write(first);
  await folders();
  await put("diary", { enabled: true });
  await s.request("POST", "/api/studios/diary/api/add");
});
afterAll(async () => {
  await s.close();
  await rm(engine, { recursive: true, force: true });
  removeHome();
});

test("Core's own folder is listed first, with how many studios it has", async () => {
  const [own] = (await list()).places;
  assert.deepEqual(own, {
    folder: s.core.data.studioCode,
    studios: 1,
    exists: true,
  });
});

test("a removed studio is off and gone from the list, and nothing of it is deleted", async () => {
  const before = await project();
  const { body } = await s.request("DELETE", "/api/studios/diary");
  assert.deepEqual(body, { aside: [] });
  const now = await list();
  assert.deepEqual(now.studios, []);
  assert.match(await readFile(join(first, "studio.json"), "utf8"), /Diary/);
  assert.deepEqual(await project(), before);
});

test("its folder added again, it is off, and has its data again once it is on", async () => {
  await folders();
  assert.equal(await find(), undefined);
  await folders(first);
  assert.equal((await find())?.enabled, false);
  // Core's own folder round it is looked in already.
  assert.deepEqual((await list()).folders, []);
  await put("diary", { enabled: true });
  const { body } = await s.request("GET", "/api/studios/diary/api/days");
  assert.deepEqual(body, { days: 1 });
});

test("the same studio in another folder is named, and takes over once the first is removed", async () => {
  const other = join(engine, "studio");
  await write(other, { folders: [{ path: engine, write: true }] });
  await folders(other);
  assert.deepEqual((await list()).doubles, [
    { folder: other, name: "Diary", used: first },
  ]);
  await s.request("DELETE", "/api/studios/diary");
  const studio = await find();
  assert.equal(studio?.folder, other);
  assert.equal(studio?.enabled, false);
  // The folder round it, which it asks to change itself.
  assert.deepEqual(studio?.move, { from: [first], to: engine });
});

test("its project moves only to the place the person was shown", async () => {
  const agreed = (await find())?.asks?.mark;
  await put("diary", { enabled: true, agreed });
  assert.deepEqual((await project())?.folders, [first]);
  const wrong = await put("diary", { enabled: true, moveTo: homedir() });
  assert.equal(wrong.status, 409);
  const { body } = await put("diary", { enabled: true, moveTo: engine });
  assert.equal(body.move, undefined);
  assert.equal(body.running, true, body.error);
  assert.deepEqual((await project())?.folders, [engine]);
  const { body: days } = await s.request("GET", "/api/studios/diary/api/days");
  assert.deepEqual(days, { days: 1 });
});

test("folders the owner chose for the project are left alone", async () => {
  const chosen = join(engine, "chosen");
  await mkdir(chosen);
  const { id } = (await project()) ?? { id: "" };
  await s.request("PATCH", `/api/projects/${id}`, { folders: [chosen] });
  assert.equal((await find())?.move, undefined);
  await s.request("PATCH", `/api/projects/${id}`, { folders: [engine] });
});

test("one that is a listed folder itself takes that folder off, and comes back with it", async () => {
  const other = join(engine, "studio");
  await s.request("DELETE", "/api/studios/diary");
  assert.deepEqual((await list()).folders, []);
  await folders(other);
  assert.deepEqual((await list()).folders, [other]);
  assert.equal((await find())?.folder, other);
  // So does the folder round it.
  await s.request("DELETE", "/api/studios/diary");
  await folders(engine);
  assert.equal((await find())?.folder, other);
  // Removed from a folder that stays listed, it does not come back by itself.
  await s.request("DELETE", "/api/studios/diary");
  await folders(engine);
  assert.equal(await find(), undefined);
  await folders(engine, other);
  assert.equal((await find())?.folder, other);
  assert.deepEqual((await list()).folders, [engine]);
  await folders(other);
});

test("a folder that is gone does not keep the others from changing", async () => {
  const gone = join(engine, "gone");
  await mkdir(gone);
  const other = join(engine, "studio");
  await folders(other, gone);
  await rm(gone, { recursive: true });
  await folders(other, gone, engine);
  const { places } = await list();
  expect(places.find((place) => place.folder === gone)?.exists).toBe(false);
  await folders(other);
});

test("an agent makes no new studio with the id of a removed one", async () => {
  await s.request("DELETE", "/api/studios/diary");
  await rm(first, { recursive: true });
  const { id } = (await s.workspace()).conversations[0] ?? { id: 0 };
  const said = await s.tool(id, "studios", { action: "create", name: "Diary" });
  assert.equal(said.isError, true);
  assert.match(said.text, /The person removed a studio diary/);
});

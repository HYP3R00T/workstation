// Two studios: one offers its cards, the other uses them once the person agreed, and only as far as that.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { StudioInfo } from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import type { ScriptedCore } from "../../../testing/scripted-core.ts";

const { home, removeHome } = await import("../../../testing/throwaway-home.ts");
const { until } = await import("../../../testing/helpers.ts");
const { scriptedCore } = await import("../../../testing/scripted-core.ts");

let s: ScriptedCore;
const studio = async (id: string, about: object, core: string) => {
  const folder = join(home, "studios", id);
  await mkdir(folder, { recursive: true });
  await writeFile(
    join(folder, "studio.json"),
    JSON.stringify({ id, name: id, api: 1, core: "core.ts", ...about }),
  );
  await writeFile(join(folder, "core.ts"), core);
};
const BOARD = {
  offers: [
    { name: "cards", description: "Every card. Takes nothing." },
    { name: "add", description: "Adds one: { title }.", change: true },
  ],
};
const DAYS = {
  uses: [{ studio: "board", offer: "cards", why: "to show their dates" }],
};
const days = (about: object) =>
  studio(
    "days",
    about,
    `export default (ctx) => {
      const heard = [];
      ctx.studios.onChange((id) => heard.push(id));
      ctx.routes.get("/heard", () => ({ heard }));
      ctx.routes.post("/call", async ({ body }) => ({
        said: await ctx.studios.call(body.studio ?? "board", body.offer, body.args),
      }));
    }`,
  );
const put = async (id: string, body: object) =>
  (await s.request<StudioInfo>("PUT", `/api/studios/${id}`, body)).body;
const agree = async () => {
  const { body } = await s.request<StudioInfo>(
    "POST",
    "/api/studios/days/reload",
  );
  const on = await put("days", { enabled: true, agreed: body.asks?.mark });
  assert.equal(on.running, true, on.error);
};
const call = async (offer: string, more: object = {}) => {
  const { body } = await s.request<{ said?: unknown; error?: string }>(
    "POST",
    "/api/studios/days/api/call",
    { offer, ...more },
  );
  return body.error ?? body.said;
};
const heard = async () =>
  (await s.request<{ heard: string[] }>("GET", "/api/studios/days/api/heard"))
    .body.heard.length;

beforeAll(async () => {
  await studio(
    "board",
    BOARD,
    `export default (ctx) => {
      ctx.db.migrate(["create table cards (title text)"]);
      ctx.offers.add("cards", () => ctx.db.all("select title from cards"));
      ctx.offers.add("add", ({ title }) => ctx.db.run("insert into cards values (?)", title).id);
    }`,
  );
  await days(DAYS);
  s = await scriptedCore({ studios: { watch: false }, userHome: home });
  await s.request("PUT", "/api/studio-folders", {
    folders: [join(home, "studios")],
  });
  await put("board", { enabled: true });
});
afterAll(async () => {
  await s.close();
  removeHome();
});

test("one uses what another offers after the person agreed, and no more than that", async () => {
  const waits = await put("days", { enabled: true });
  assert.equal(waits.running, false);
  assert.deepEqual(waits.asks?.words, [
    "Use cards of the studio board (to show their dates)",
  ]);
  await agree();
  assert.deepEqual(await call("cards"), []);
  assert.match(String(await call("add", { args: {} })), /Name add of/);
  assert.match(String(await call("cards", { studio: "days" })), /Name cards/);
});

test("changing the other needs a yes to that, is heard of, and is undone there", async () => {
  await days({ uses: [...DAYS.uses, { studio: "board", offer: "add" }] });
  await agree();
  assert.match(String(await call("add", { args: {} })), /"change": true/);
  await days({
    uses: [...DAYS.uses, { studio: "board", offer: "add", change: true }],
  });
  await agree();
  const before = await heard();
  assert.equal(await call("add", { args: { title: "Water the plants" } }), 1);
  assert.deepEqual(await call("cards"), [{ title: "Water the plants" }]);
  await until(
    async () => (await heard()) > before || undefined,
    3_000,
    "news of the change",
  );
  const undone = await s.request<{ text: string }>(
    "POST",
    "/api/studios/board/undo",
    {},
  );
  assert.equal(undone.body.text, "Undone: add, for days");
  assert.deepEqual(await call("cards"), []);
});

test("it is told why the other does not answer", async () => {
  await put("board", { enabled: false });
  assert.match(String(await call("cards")), /board is switched off/);
});

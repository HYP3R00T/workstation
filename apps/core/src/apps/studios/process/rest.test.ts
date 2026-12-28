// A studio that nothing needs has no process, and nobody can tell: whatever comes for it starts it again.
import assert from "node:assert/strict";
import { mkdir, readdir, readlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { StudioInfo } from "@workstation/protocol";
import { afterAll, beforeAll, test, vi } from "vitest";
import { until } from "../../../testing/helpers.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../../testing/scripted-core.ts";
import { Rest, restingAfter } from "./rest.ts";

let s: ScriptedCore;
const CODE = `
export default async function activate(ctx) {
  const note = (what) => ctx.db.run("insert into notes (what) values (?)", what);
  ctx.db.run("create table if not exists notes (what text)");
  note("start");
  let known = ctx.settings.get("word");
  ctx.settings.onChange(() => { note("word " + known + " to " + ctx.settings.get("word")); known = ctx.settings.get("word"); });
  ctx.every("look", 1, () => note("every"));
  const notes = () => ctx.db.all("select what from notes").map((row) => row.what);
  ctx.routes.get("/notes", notes);
  let own;
  ctx.routes.post("/timer", () => { own = setInterval(() => {}, 1000); });
  ctx.routes.post("/still", () => clearInterval(own));
  ctx.tools.register({ name: "tell", description: "Tells.", parameters: { type: "object", properties: {} }, action: { title: "Tell" }, run: () => "told" });
}
`;

const at = "/api/studios/calm";
/** Whether its process runs: one that works in its data folder. */
const runs = async (): Promise<boolean> => {
  for (const pid of await readdir("/proc"))
    if (
      /^\d+$/.test(pid) &&
      (await readlink(`/proc/${pid}/cwd`).catch(() => "")) ===
        join(s.core.data.studioData, "calm")
    )
      return true;
  return false;
};
const asleep = () =>
  until(async () => ((await runs()) ? undefined : true), 10_000, "its rest");
const notes = async () =>
  (await s.request<string[]>("GET", `${at}/api/notes`)).body;
const info = async () => (await s.request<StudioInfo>("GET", at)).body;

beforeAll(async () => {
  s = await scriptedCore({
    studios: {
      watch: false,
      rest: { unused: 600, used: 1_200, undo: 0, every: 4_000 },
    },
  });
  const folder = join(s.core.data.studioCode, "calm");
  await mkdir(folder, { recursive: true });
  await writeFile(
    join(folder, "studio.json"),
    JSON.stringify({
      ...{ id: "calm", name: "Calm", description: "Rests", api: 1 },
      core: "index.js",
      settings: [{ key: "word", label: "Word", type: "text", default: "one" }],
    }),
  );
  await writeFile(join(folder, "index.js"), CODE);
  await s.request("PUT", "/api/studio-folders", { folders: [] });
  const on = await s.request<StudioInfo>("PUT", at, { enabled: true });
  assert.equal(on.body.error, undefined);
});
afterAll(() => s.close());

test("it rests when nothing needs it, and a call starts it again", async () => {
  await asleep();
  const now = await info();
  assert.equal(now.running, true);
  assert.equal(now.resting, true);
  assert.equal(now.actions?.[0]?.name, "tell");
  const told = await s.request<{ text: string }>("POST", `${at}/actions/tell`, {
    args: {},
  });
  assert.equal(told.body.text, "told");
  assert.equal((await info()).resting, undefined);
  assert.equal(await runs(), true);
});

test("calls that come together start it once", async () => {
  await asleep();
  const count = (noted: string[], what: string) =>
    noted.filter((item) => item === what).length;
  const before = await notes();
  await asleep();
  const all = await Promise.all([notes(), notes(), notes()]);
  for (const one of all) {
    const starts = count(one, "start") - count(before, "start");
    // On a busy computer its own rhythm may have started it in between as well, and says so.
    const woke = count(one, "every") - count(before, "every");
    assert.ok(starts >= 1 && starts <= 1 + woke, `${starts} starts, ${woke}`);
  }
});

test("a change of its settings reaches it, with what they were", async () => {
  await asleep();
  await s.request("PUT", `${at}/settings`, { settings: { word: "two" } });
  const heard = await until(
    async () => (await notes()).find((what) => what.startsWith("word")),
    5_000,
    "the change",
  );
  assert.equal(heard, "word one to two");
});

test("what it does now and then starts it when it is due", async () => {
  const count = async () =>
    (await notes()).filter((what) => what === "every").length;
  const before = await count();
  await asleep();
  await until(async () => (await runs()) || undefined, 10_000, "its time");
  await asleep();
  assert.ok((await count()) > before);
});

test("one with a timer of its own does not rest", async () => {
  await s.request("POST", `${at}/api/timer`);
  await new Promise((done) => setTimeout(done, 3_000));
  assert.equal(await runs(), true);
  await s.request("POST", `${at}/api/still`);
  await asleep();
});

test("a screen that opens starts it", async () => {
  await s.request("POST", `${at}/open`);
  assert.equal(await runs(), true);
});

test("while memory is short one rests after a minute, unless a screen of it shows or it never rests", () => {
  vi.useFakeTimers();
  try {
    let minutes = 30;
    const rest = new Rest(
      () => {},
      restingAfter(() => minutes),
    );
    vi.setSystemTime(Date.now() + 2 * 3_600_000);
    rest.begin();
    rest.need();
    rest.show();
    vi.advanceTimersByTime(59_000);
    assert.equal(rest.due(0, true), false);
    vi.advanceTimersByTime(4 * 60_000);
    assert.equal(rest.due(0, true), false);
    vi.advanceTimersByTime(2 * 60_000);
    assert.equal(rest.due(), false);
    assert.equal(rest.due(0, true), true);
    assert.equal(rest.due(Date.now(), true), false);
    minutes = 0;
    assert.equal(rest.due(0, true), false);
    rest.end();
  } finally {
    vi.useRealTimers();
  }
});

test("how long it waits is the owner's choice, and a change counts at once", () => {
  vi.useFakeTimers();
  try {
    let minutes = 30;
    let rests = 0;
    const rest = new Rest(
      () => {
        rests += 1;
        rest.later();
      },
      restingAfter(() => minutes),
    );
    rest.begin();
    rest.need();
    vi.advanceTimersByTime(29 * 60_000);
    assert.equal(rests, 0);
    minutes = 10;
    vi.advanceTimersByTime(60_000);
    assert.equal(rests, 1);
    // Never.
    minutes = 0;
    rest.begin();
    vi.advanceTimersByTime(24 * 3_600_000);
    assert.equal(rests, 1);
    rest.end();
  } finally {
    vi.useRealTimers();
  }
});

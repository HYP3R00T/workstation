import assert from "node:assert/strict";
import type { StudioInfo, StudioList } from "@workstation/protocol";
import { test, vi } from "vitest";
import {
  reloadStudio,
  retryStudio,
  screensToCome,
  showStudios,
  studioSaid,
} from "./runtime.ts";

// The frame and Core, stood in for: what is counted is how often each is asked.
const fake = vi.hoisted(() => ({
  runs: [] as string[],
  reads: 0,
  fail: false,
  reload: {} as object,
}));
type Start = () => { studio: { id: string; webVersion: number } };
vi.mock("./frame.ts", () => ({
  FRAME: { src: "", sandbox: "" },
  lookNow: () => ({}),
  connect: (_frame: unknown, start: Start, hear: (said: object) => void) => {
    const { studio } = start();
    fake.runs.push(`${studio.id} ${studio.webVersion}`);
    setTimeout(
      () =>
        hear(
          fake.fail
            ? { say: "failed", problem: "broken" }
            : {
                ...{ say: "added", screens: [{ id: "main", title: "Main" }] },
                ...{ cards: [], widgets: [] },
              },
        ),
      5,
    );
    return { end() {} };
  },
}));
vi.mock("@/lib/api.ts", () => ({
  read: async () => undefined,
  request: async (method: string, path: string) => {
    if (path.endsWith("/reload")) return fake.reload;
    if (method === "GET") fake.reads++;
    await new Promise((done) => setTimeout(done, 5));
    return { ok: true, value: { code: "", css: "", media: "" } };
  },
}));
vi.stubGlobal("document", {
  createElement: () => ({ setAttribute() {}, remove() {} }),
  body: { append() {} },
});

const studio = (webVersion: number, enabled = true) =>
  ({
    ...{ id: "plain", name: "Plain", parts: ["screens"] },
    ...{ enabled, hasWeb: true, webVersion },
  }) as unknown as StudioInfo;
const list = (info: StudioInfo) => ({ studios: [info] }) as StudioList;
const settled = () => new Promise((done) => setTimeout(done, 60));
test("each build of a studio runs once, however often the page hears of it", async () => {
  // As on a fresh page: the list read twice, the same from Core's events, and one studio's own news.
  void showStudios(list(studio(1)));
  void showStudios(list(studio(1)));
  await new Promise((done) => setTimeout(done, 2));
  studioSaid("plain", { kind: "info", studio: studio(1) } as never);
  void showStudios(list(studio(1)));
  await settled();
  assert.deepEqual(fake.runs, ["plain 1"]);
  assert.equal(fake.reads, 1);
  await showStudios(list(studio(1)));
  assert.deepEqual(fake.runs, ["plain 1"]);
});

test("a newer build runs, also while the last one is loading", async () => {
  fake.runs.length = 0;
  void showStudios(list(studio(2)));
  void showStudios(list(studio(3)));
  await settled();
  assert.deepEqual(fake.runs.toSorted(), ["plain 2", "plain 3"]);
  fake.runs.length = 0;
  await showStudios(list(studio(3)));
  assert.deepEqual(fake.runs, []);
});

test("screens that could not be loaded run again when asked", async () => {
  fake.runs.length = 0;
  fake.fail = true;
  await showStudios(list(studio(4)));
  fake.fail = false;
  await retryStudio("plain");
  assert.deepEqual(fake.runs, ["plain 4", "plain 4"]);
});

test("a reload runs the new build, and says why when there is none", async () => {
  await showStudios(list(studio(5)));
  fake.runs.length = 0;
  fake.reload = { ok: true, value: studio(6) };
  assert.equal(await reloadStudio("plain"), undefined);
  assert.deepEqual(fake.runs, ["plain 6"]);
  // A build that failed keeps the screens there were.
  fake.reload = { ok: true, value: { ...studio(6), error: "no listen.ts" } };
  assert.equal(await reloadStudio("plain"), "no listen.ts");
  fake.reload = { ok: false, problem: "Core is away" };
  assert.equal(await reloadStudio("plain"), "Core is away");
  assert.deepEqual(fake.runs, ["plain 6"]);
});

test("a studio's screens are said to come until they are here, or never will be", () => {
  const here = { version: 3 } as Parameters<typeof screensToCome>[1];
  assert.equal(screensToCome(studio(3), undefined), true, "being loaded");
  const building = { ...studio(3), webVersion: undefined } as never;
  const none = { version: undefined } as Parameters<typeof screensToCome>[1];
  assert.equal(screensToCome(building, none), true, "being built");
  assert.equal(screensToCome(studio(3), here), false, "here");
  assert.equal(screensToCome(studio(3, false), undefined), false, "off");
  const broken = { ...studio(3), error: "no" };
  assert.equal(screensToCome(broken, undefined), false, "broken");
});

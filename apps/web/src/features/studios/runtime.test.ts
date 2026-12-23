import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import type { StudioInfo, StudioList } from "@workstation/protocol";

// The frame and Core, stood in for: what is counted is how often each is asked.
type Fake = { runs: string[]; reads: number; fail: boolean };
const fake: Fake = { runs: [], reads: 0, fail: false };
Object.assign(globalThis, { fake });
const stand = (code: string) =>
  `data:text/javascript,${encodeURIComponent(code)}`;
const STANDS: Record<string, string> = {
  "./frame.ts": stand(`
    export const FRAME = { src: "", sandbox: "" };
    export const lookNow = () => ({});
    export const connect = (frame, start, hear) => {
      const { studio } = start();
      fake.runs.push(studio.id + " " + studio.webVersion);
      setTimeout(() => hear(fake.fail
        ? { say: "failed", problem: "broken" }
        : { say: "added", screens: [{ id: "main", title: "Main" }], cards: [], widgets: [] }), 5);
      return { end() {} };
    };`),
  "@/lib/api.ts": stand(`
    export const read = async () => undefined;
    export const request = async (method) => {
      if (method === "GET") fake.reads++;
      await new Promise((done) => setTimeout(done, 5));
      return { ok: true, value: { code: "", css: "", media: "" } };
    };`),
};
const hooks = registerHooks({
  resolve: (specifier, context, next) =>
    STANDS[specifier] === undefined
      ? next(specifier, context)
      : { url: STANDS[specifier], shortCircuit: true },
});
Object.assign(globalThis, {
  document: {
    createElement: () => ({ setAttribute() {}, remove() {} }),
    body: { append() {} },
  },
});
const { retryStudio, screensToCome, showStudios, studioSaid } = await import(
  "./runtime.ts"
);
hooks.deregister();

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

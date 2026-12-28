// The models an add-on brings, in a running Core: nothing goes to them before the owner picks them, each has only its
// own key, and what they answer is checked.
import assert from "node:assert/strict";
import { cp } from "node:fs/promises";
import { join } from "node:path";
import type { MediaInfo, StudioInfo } from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import { mediaTools } from "../../../agent/builtins/media/lend.ts";
import type { Media } from "../../../models/media/media.ts";
import { fenceState } from "../../../safety/fence/fence.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../../testing/scripted-core.ts";

let s: ScriptedCore;
let media: Media;
const info = async () => (await s.request<MediaInfo>("GET", "/api/media")).body;
const pick = (job: string, engine: string) =>
  s.request<MediaInfo>("PUT", "/api/media/using", { job, engine });
const speak = async (text: string) =>
  Buffer.from((await media.speak(text, { by: undefined })).data).toString();

beforeAll(async () => {
  s = await scriptedCore({ studios: { watch: false } });
  assert.ok(mediaTools.media);
  media = mediaTools.media;
  await cp(
    join(import.meta.dirname, "../fixtures/voices"),
    join(s.core.data.studioCode, "voices"),
    { recursive: true },
  );
  await s.request("PUT", "/api/studio-folders", { folders: [] });
});
afterAll(() => s.close());

test("an add-on's models are there once it is on, and used once they are picked", async () => {
  assert.deepEqual((await info()).engines, []);
  const on = await s.request<StudioInfo>("PUT", "/api/studios/voices", {
    enabled: true,
  });
  assert.equal(on.body.error, undefined);
  const { engines, using } = await info();
  assert.deepEqual(
    engines.map(({ id, studio, hears, speaks, films }) => [
      id,
      studio,
      hears,
      speaks,
      films,
    ]),
    [
      // A price below nothing is no price.
      ["voices/both", "Voices", { price: 0 }, {}, undefined],
      ["voices/film", "Voices", undefined, undefined, {}],
    ],
  );
  assert.deepEqual(using, {});
  await assert.rejects(speak("Hello"), /Needs an engine/);
  assert.equal((await pick("speaks", "voices/both")).status, 200);
  assert.equal((await pick("films", "voices/both")).status, 404);
  assert.equal(await speak("Hello"), "undefined: Hello");
});

test("it has its own key and no other, and cannot change what was spent", async () => {
  await s.request("PUT", "/api/media/engines/other", {
    name: "Other",
    kind: "elevenlabs",
    key: "an-other-key",
    hears: {},
  });
  await pick("hears", "voices/both");
  const sound = { data: Buffer.from("abc"), type: "audio/wav" };
  const heard = await media.hear(sound, { by: undefined });
  assert.equal(heard.text, "audio/wav, 3 bytes, key none");
  const kept = join(s.core.home.root, "core", "media.json");
  if (fenceState().on) assert.equal(await speak(kept), "out of reach");
  const said = await media.speak("Hello", { by: undefined });
  assert.equal(said.cost, 0);
  await assert.rejects(speak("nonsense"), /something else than it should/);
});

test("a video goes to it and back whole", async () => {
  await pick("films", "voices/film");
  const from = { data: Buffer.from([0, 255, 7]), type: "image/png" };
  const film = { prompt: "A tree", seconds: 8, from };
  const quote = await media.quote(film, undefined);
  assert.deepEqual(quote, {
    engine: "voices/film",
    name: "Moving",
    price: 0.08,
  });
  const job = await media.startFilm(quote.engine, film, "k1");
  const asked = JSON.parse(job) as {
    film: { prompt: string; seconds: number };
    key: string;
  };
  assert.deepEqual(
    [asked.film.prompt, asked.film.seconds, asked.key],
    ["A tree", 8, "k1"],
  );
  const now = await media.lookFilm(quote.engine, job);
  assert.ok(now.state === "done");
  assert.equal(now.film.type, "video/webm");
  assert.equal(Buffer.from(now.film.data).toString(), job);
  assert.equal(await media.stopFilm(quote.engine, job), true);
});

test("they go when it is switched off, and nothing takes their place by itself", async () => {
  await s.request("PUT", "/api/studios/voices", { enabled: false });
  const { engines, using } = await info();
  assert.deepEqual(
    engines.map(({ id }) => id),
    ["other"],
  );
  assert.equal(using.films, undefined);
  await assert.rejects(speak("Hello"), /Needs an engine/);
  await assert.rejects(media.lookFilm("voices/film", "x"), /is off now/);
});

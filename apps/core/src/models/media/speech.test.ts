// The built-in speech to text: getting its model, its process with a stand-in for the model, and its place among the
// engines.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, test } from "vitest";
import { until } from "../../testing/helpers.ts";
import { speechSamples } from "./engine.ts";
import { Media } from "./media.ts";
import { Speech } from "./speech.ts";

const MODEL = Buffer.from("a model");
/**
 * Answers with how many samples it got and its process; 1 sample ends it, 2 never get an answer. Its graphics card, if it
 * is given one, is as slow as its id says, and falls over 7 samples.
 */
const program = (
  card: number | undefined,
) => `const [path, card] = process.argv.slice(2);
if (path === "")
  process.send({ cards: ${JSON.stringify(
    card === undefined
      ? []
      : [
          { id: "900", name: "Part of the processor", own: false },
          { id: `${card}`, name: "A card", own: true },
        ],
  )} });
process.on("message", (ask) => {
  if ("stop" in ask) return;
  if ("noise" in ask)
    return setTimeout(() => process.send({ n: ask.n, text: "" }), Number(card ?? 60));
  if (card && ask.samples.byteLength === 14) process.exit(1);
  if (card) return process.send({ n: ask.n, text: "card", card: "A card" });
  const count = ask.samples.byteLength / 2;
  if (count === 1) process.exit(1);
  if (count === 3) return process.send({ n: ask.n, problem: "too odd" });
  if (count !== 2) process.send({ n: ask.n, text: count + " by " + process.pid });
});
process.on("disconnect", () => process.exit());`;

let base = "";
let url = "";
const server = createServer((_, response) => response.end(MODEL));
beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), "ws-speech-"));
  await writeFile(join(base, "program.mjs"), program(undefined));
  await writeFile(join(base, "quick.mjs"), program(1));
  await writeFile(join(base, "slow.mjs"), program(200));
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/model`;
});
afterAll(async () => {
  server.close();
  await rm(base, { recursive: true, force: true });
});

/** A WAV with this many samples. */
function wav(count: number, { rate = 16_000, channels = 1 } = {}) {
  const data = Buffer.alloc(44 + count * 2);
  data.write("RIFF", 0);
  data.writeUInt32LE(36 + count * 2, 4);
  data.write("WAVEfmt ", 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(channels, 22);
  data.writeUInt32LE(rate, 24);
  data.writeUInt32LE(rate * 2 * channels, 28);
  data.writeUInt16LE(2 * channels, 32);
  data.writeUInt16LE(16, 34);
  data.write("data", 36);
  data.writeUInt32LE(count * 2, 40);
  return { data, type: "audio/wav" };
}

const made = (
  name: string,
  options: { restMs?: number; platform?: string; program?: string } = {},
) =>
  new Speech(join(base, name), {
    model: {
      name: "model.gguf",
      url,
      bytes: MODEL.length,
      hash: { sha256: createHash("sha256").update(MODEL).digest("hex") },
    },
    program: join(base, "program.mjs"),
    platform: "linux-x64",
    ...options,
  });
async function ready(name: string, options = {}) {
  const speech = made(name, options);
  await speech.set(true);
  await until(async () => speech.state()?.on);
  return speech;
}
const mediaWith = (speech: Speech) =>
  Media.open({
    path: join(base, `${Math.random()}.json`),
    refusal: async () => "a limit was reached",
    spent: () => {},
    speech,
  });
const hear = async (media: Media, count: number, signal?: AbortSignal) =>
  (await media.hear(wav(count), { by: undefined, signal })).text;

test("it hears once its model is there, and is gone with it", async () => {
  const speech = made("got");
  const media = await mediaWith(speech);
  assert.deepEqual(media.info().builtIn, { on: false, bytes: MODEL.length });
  assert.equal(media.info().using.hears, undefined);
  await assert.rejects(hear(media, 10), /Needs the speech model/);
  await media.setBuiltIn(true);
  await until(async () => media.info().builtIn?.on);
  assert.equal(media.info().using.hears, "built-in");
  // It is free, so a spending limit does not hold it back.
  assert.match(await hear(media, 10), /^10 by \d+$/);
  await media.setBuiltIn(false);
  assert.equal(media.info().using.hears, undefined);
  assert.equal(media.info().builtIn?.on, false);
});

test("the owner's own engine goes before it, and its id is taken", async () => {
  const media = await mediaWith(await ready("beside"));
  const mine = {
    name: "Mine",
    kind: "program",
    hears: { command: "echo hi" },
  } as const;
  await assert.rejects(media.save("built-in", mine), /Workstation's own/);
  await media.save("mine", mine);
  assert.equal(media.info().using.hears, "mine");
  await media.use("hears", "built-in");
  assert.equal(media.info().using.hears, "built-in");
});

test("one process hears everything, rests after a while, and comes back after a fall", async () => {
  const speech = await ready("process", { restMs: 50 });
  const media = await mediaWith(speech);
  const pidOf = (text: string) => Number(text.split(" by ")[1]);
  const [one, two] = await Promise.all([hear(media, 10), hear(media, 20)]);
  assert.equal(pidOf(one), pidOf(two));
  await until(async () => {
    try {
      process.kill(pidOf(one), 0);
      return undefined;
    } catch {
      return true;
    }
  });
  await assert.rejects(hear(media, 3), /too odd/);
  await assert.rejects(hear(media, 1), /stopped by itself/);
  assert.notEqual(pidOf(await hear(media, 10)), pidOf(one));
  speech.close();
});

test("whoever no longer waits is let go, and another language is refused", async () => {
  const speech = await ready("stop");
  const media = await mediaWith(speech);
  const stop = new AbortController();
  const heard = hear(media, 2, stop.signal);
  setTimeout(() => stop.abort(), 50);
  await assert.rejects(heard, { name: "AbortError" });
  await assert.rejects(
    media.hear(wav(10), { by: undefined, language: "hi" }),
    /only English/,
  );
  speech.close();
});

test("a graphics card takes over once it was quicker, and the processor when it falls", async () => {
  const speech = await ready("card", { program: join(base, "quick.mjs") });
  const media = await mediaWith(speech);
  const card = () => media.info().builtIn?.card;
  await until(async () => card());
  assert.deepEqual(card(), { name: "A card", state: "untried" });
  for (let fall = 1; fall <= 3; fall++) {
    // The processor hears this one, and the card is tried behind it.
    assert.match(await hear(media, 10), /^10 by/);
    await until(async () => card()?.state === "used");
    assert.equal(await hear(media, 10), "card");
    assert.equal(media.info().builtIn?.last?.card, "A card");
    assert.match(await hear(media, 7), /^7 by/);
    assert.equal(media.info().builtIn?.last?.card, undefined);
    assert.match(card()?.problem ?? "", /stopped by itself/);
  }
  assert.equal(card()?.state, "failed");
  assert.match(await hear(media, 10), /^10 by/);
  // The test gives it another chance, and waits for it.
  await media.testBuiltIn(AbortSignal.timeout(5000));
  assert.equal(media.info().builtIn?.last?.card, "A card");
  assert.equal(card()?.problem, undefined);
  speech.close();
});

test("a slower graphics card is not used, and none is no trouble", async () => {
  const speech = await ready("slow", { program: join(base, "slow.mjs") });
  const media = await mediaWith(speech);
  await hear(media, 10);
  await until(async () => media.info().builtIn?.card?.state === "slower");
  assert.match(await hear(media, 10), /^10 by/);
  speech.close();
  const without = await ready("without");
  await until(async () => without.state()?.card === null);
});

test("where the library does not run, it is not offered", async () => {
  const media = await mediaWith(made("none", { platform: "linux-riscv64" }));
  assert.equal(media.info().builtIn, undefined);
  await assert.rejects(media.setBuiltIn(true), /does not run/);
});

test("only 16 kHz with one channel is taken as it is", () => {
  assert.equal(speechSamples(wav(5))?.byteLength, 10);
  assert.equal(speechSamples(wav(5, { rate: 48_000 })), undefined);
  assert.equal(speechSamples(wav(6, { channels: 2 })), undefined);
  assert.equal(
    speechSamples({ data: Buffer.from("ID3"), type: "audio/mpeg" }),
    undefined,
  );
});

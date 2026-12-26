// Speech to text through each kind of engine, each a stand-in, with what it costs and what holds it back.
import assert from "node:assert/strict";
import { mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, test } from "vitest";
import { elevenLabsHears, elevenLabsSpeaks, turnsOf } from "./elevenlabs.ts";
import {
  inParts,
  joined,
  type Sound,
  soundType,
  typeOf,
  wavSeconds,
} from "./engine.ts";
import { type By, Media } from "./media.ts";

/** A second of silence as a WAV. */
const silence = (seconds = 1): Sound => {
  const data = Buffer.alloc(44 + seconds * 32_000);
  data.write("RIFF", 0);
  data.writeUInt32LE(36 + seconds * 32_000, 4);
  data.write("WAVEfmt ", 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(16_000, 24);
  data.writeUInt32LE(32_000, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write("data", 36);
  data.writeUInt32LE(seconds * 32_000, 40);
  return { data, type: "audio/wav" };
};

type Got = { url: string; headers: IncomingMessage["headers"]; body: string };
/** A service that answers everything the same, and what it got. */
async function service(answer: object | Uint8Array, status = 200) {
  const got: Got[] = [];
  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    got.push({
      url: request.url ?? "",
      headers: request.headers,
      body: Buffer.concat(chunks).toString("latin1"),
    });
    response.writeHead(status, { "content-type": "application/json" });
    response.end(
      answer instanceof Uint8Array ? answer : JSON.stringify(answer),
    );
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  afterAll(() => server.close());
  const { port } = server.address() as AddressInfo;
  return { address: `http://127.0.0.1:${port}`, got };
}

async function open(refusal?: string) {
  const path = join(await mkdtemp(join(tmpdir(), "media-")), "media.json");
  const costs: number[] = [];
  const asked: By[] = [];
  const media = await Media.open({
    path,
    refusal: async (_, by) => {
      asked.push(by);
      return refusal;
    },
    spent: (dollars) => void costs.push(dollars),
  });
  return { media, path, costs, asked };
}

test("a program hears the sound as a plain WAV, and what it prints is the text", async () => {
  const { media, asked } = await open("no more");
  assert.match(media.missing("hears") ?? "", /Preferences, Models & providers/);
  await assert.rejects(
    media.hear(silence(), { by: undefined }),
    /Models & providers/,
  );
  await media.save("mine", {
    name: "Mine",
    kind: "program",
    hears: { command: 'head -c 4 "$SOUND"; echo " in $LANGUAGE"' },
  });
  assert.equal(media.missing("hears"), undefined);
  const said = await media.hear(silence(), { language: "hi", by: undefined });
  assert.equal(said.text, "RIFF in hi");
  // Free, so no limit is asked.
  assert.deepEqual([said.cost, said.by, asked.length], [0, "Mine", 0]);
  await media.save("mine", {
    name: "Mine",
    kind: "program",
    hears: { command: "echo broken >&2; exit 3" },
  });
  await assert.rejects(
    media.hear(silence(), { by: undefined }),
    /Mine: It ended with code 3: broken/,
  );
});

test("an address gets the sound and its own key, and what it costs counts", async () => {
  const { media, path, costs, asked } = await open();
  const { address, got } = await service({ text: " Hello there. " });
  await media.save("there", {
    name: "There",
    kind: "server",
    address,
    key: "k3y",
    hears: { model: "big", price: 3.6 },
  });
  const said = await media.hear(silence(10), { by: undefined });
  assert.equal(said.text, "Hello there.");
  assert.equal(got[0]?.url, "/v1/audio/transcriptions");
  assert.equal(got[0]?.headers.authorization, "Bearer k3y");
  assert.match(got[0]?.body ?? "", /name="model"\r\n\r\nbig/);
  assert.match(got[0]?.body ?? "", /filename="sound.wav"/);
  assert.deepEqual(
    costs.map((cost) => cost.toFixed(4)),
    ["0.0100"],
  );
  // On this computer, a server is free even where a price is written.
  assert.equal(asked.length, 0);

  // The key is in the file that only the owner reads, and in no answer.
  assert.match(await readFile(path, "utf8"), /k3y/);
  assert.equal((await stat(path)).mode & 0o077, 0);
  assert.doesNotMatch(JSON.stringify(media.info()), /k3y/);
  assert.equal(media.info().engines[0]?.key, true);

  // Saved without a key it keeps the one it has, but another address does not get it.
  const there = { name: "There", kind: "server" as const, hears: {} };
  await media.save("there", { ...there, address });
  assert.equal(media.info().engines[0]?.key, true);
  await media.save("there", { ...there, address: "https://a.example" });
  assert.equal(media.info().engines[0]?.key, false);
});

test("a paid engine waits for the spending limit, also without a price", async () => {
  const { media, asked } = await open("Today's limit is reached.");
  await media.save("far", {
    name: "Far",
    kind: "server",
    address: "https://a.example/v1",
    hears: {},
  });
  await assert.rejects(
    media.hear(silence(), { by: { conversation: 7 } }),
    /limit is reached/,
  );
  assert.deepEqual(asked, [{ conversation: 7 }]);
});

test("what a service refuses is said without the key", async () => {
  const { media } = await open();
  const { address } = await service({ detail: "bad key k3y" }, 401);
  await media.save("there", {
    name: "There",
    kind: "server",
    address,
    key: "k3y",
    hears: {},
  });
  await assert.rejects(
    media.hear(silence(), { by: undefined }),
    (error: Error) =>
      /answered 401/.test(error.message) &&
      /bad key \[key\]/.test(error.message),
  );
});

test("ElevenLabs' words become turns with a speaker and a time", async () => {
  const word = (text: string, start: number, speaker_id: string) => ({
    text,
    start,
    end: start + 0.4,
    speaker_id,
  });
  const words = [
    word("Hi", 0, "speaker_1"),
    word(" ", 0.4, "speaker_1"),
    word("there.", 0.5, "speaker_1"),
    word(" ", 1, "speaker_0"),
    word("Namaste.", 2, "speaker_0"),
  ];
  assert.deepEqual(
    turnsOf(words).map(({ start, speaker, text }) => [start, speaker, text]),
    [
      [0, "Speaker 1", "Hi there."],
      [2, "Speaker 2", "Namaste."],
    ],
  );
  const { address, got } = await service({ text: "Hi there.", words });
  const heard = await elevenLabsHears(
    "k3y",
    "scribe_v3",
    address,
  )(silence(), { signal: AbortSignal.timeout(5000) });
  assert.equal(heard.seconds, 2.4);
  assert.equal(got[0]?.headers["xi-api-key"], "k3y");
  assert.match(got[0]?.body ?? "", /name="model_id"\r\n\r\nscribe_v3/);
});

test("the one picked is used, and the first where none is", async () => {
  const { media, path } = await open();
  for (const id of ["a", "b"])
    await media.save(id, {
      name: id,
      kind: "program",
      hears: { command: `echo ${id}` },
    });
  assert.equal(media.info().using.hears, "a");
  await media.use("hears", "b");
  assert.equal((await media.hear(silence(), { by: undefined })).text, "b");
  const again = await Media.open({
    path,
    refusal: async () => undefined,
    spent: () => {},
  });
  assert.equal(again.info().using.hears, "b");
  await again.remove("b");
  assert.equal(again.info().using.hears, "a");
  await assert.rejects(again.use("hears", "b"), /cannot do that/);
  await assert.rejects(
    again.save("c", { name: "c", kind: "elevenlabs", hears: {} }),
    /needs a key/,
  );
});

test("sound is known by its ending, and a WAV says how long it is", () => {
  assert.equal(typeOf("calls/a.M4A"), "audio/mp4");
  assert.equal(typeOf("notes.md"), undefined);
  assert.equal(wavSeconds(silence(3)), 3);
  assert.equal(
    wavSeconds({ data: Buffer.from("RIFF"), type: "audio/wav" }),
    undefined,
  );
});

test("a program speaks: it reads the text and writes the sound", async () => {
  const { media, path } = await open();
  await media.save("mine", {
    name: "Mine",
    kind: "program",
    speaks: { command: 'cp "$VOICE" "$OUT"; cat > /dev/null' },
  });
  assert.equal(media.info().using.hears, undefined);
  const voice = `${path}.wav`;
  await writeFile(voice, silence(2).data);
  const sound = await media.speak("Hello", { voice, by: undefined });
  assert.deepEqual([sound.type, wavSeconds(sound)], ["audio/wav", 2]);
  await assert.rejects(
    media.speak("Hello", { voice: "/dev/null", by: undefined }),
    /wrote no sound/,
  );
});

test("a long text goes to an address in parts, and comes back as one sound", async () => {
  const { media, costs } = await open();
  const { address, got } = await service(silence(1).data);
  await media.save("there", {
    name: "There",
    kind: "server",
    address,
    speaks: { voice: "ana", price: 10 },
  });
  const text = "One sentence of forty letters or about. ".repeat(250).trim();
  const sound = await media.speak(text, { by: undefined });
  assert.equal(got.length, 3);
  assert.equal(got[0]?.url, "/v1/audio/speech");
  const bodies = got.map(({ body }) => JSON.parse(body));
  assert.ok(bodies.every(({ input }) => /^One .*about\.$/.test(input)));
  assert.equal(bodies[0].voice, "ana");
  assert.equal(wavSeconds(sound), 3);
  assert.equal(costs[0]?.toFixed(3), "0.100");
});

test("ElevenLabs speaks with the voice named", async () => {
  const { address, got } = await service(Buffer.from("ID3 sound"));
  const sound = await elevenLabsSpeaks(
    "k3y",
    "eleven_v4",
    address,
  )("Hello", { voice: "v/1", signal: AbortSignal.timeout(5000) });
  assert.equal(sound.type, "audio/mpeg");
  assert.equal(
    got[0]?.url,
    "/v1/text-to-speech/v%2F1?output_format=mp3_44100_128",
  );
  assert.deepEqual(JSON.parse(got[0]?.body ?? ""), {
    text: "Hello",
    model_id: "eleven_v4",
  });
});

test("texts are cut at a sentence, and sounds of one format are joined", () => {
  assert.deepEqual(inParts("One two. Three four. Five", 21), [
    "One two. Three four.",
    "Five",
  ]);
  assert.deepEqual(inParts("a".repeat(5), 2), ["aa", "aa", "a"]);
  assert.equal(wavSeconds(joined([silence(1), silence(2)])), 3);
  assert.throws(
    () =>
      joined([silence(1), { data: Buffer.from("ID3"), type: "audio/mpeg" }]),
    /not of one format/,
  );
  assert.equal(soundType(Buffer.from("hello, not sound")), undefined);
});

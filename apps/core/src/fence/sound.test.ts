// What a program in the fence gets from the sound server, against one made for the test that writes down what reaches it.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { connect, createServer, type Socket } from "node:net";
import { join } from "node:path";
import { afterAll, beforeAll, test } from "vitest";
import { openSound, SOUND } from "./sound.ts";
import type { Sound } from "./sound-filter.ts";

const COMMANDS = 0xffffffff;
const packet = (channel: number, content: Buffer, flags = 0) => {
  const head = Buffer.alloc(20);
  head.writeUInt32BE(content.length, 0);
  head.writeUInt32BE(channel, 4);
  head.writeUInt32BE(flags, 16);
  return Buffer.concat([head, content]);
};
const numbers = (...values: number[]) =>
  Buffer.concat(
    values.map((value) => {
      const bytes = Buffer.alloc(5, "L");
      bytes.writeUInt32BE(value, 1);
      return bytes;
    }),
  );
const command = (...values: number[]) => packet(COMMANDS, numbers(...values));

/** By their numbers in PulseAudio's native-common.h. */
const [PLAY, RECORD, AUTH, SOURCES, LOAD_MODULE] = [3, 5, 8, 24, 51] as const;
const ANSWER = 7;
const REFUSED = command(0, ANSWER, 1);

let folder: string;
const server = createServer();

beforeAll(async () => {
  folder = await mkdtemp("/tmp/ws-sound-");
  await mkdir(join(folder, "pulse"));
  server.listen(join(folder, SOUND));
  await openSound(folder, folder);
});
afterAll(async () => {
  server.close();
  await rm(folder, { recursive: true });
});

/** A program with a line to the server: what each of them has got so far. */
async function line(sound: Sound = "play") {
  const program = connect(join(folder, sound));
  const there = await new Promise<Socket>((done) =>
    server.once("connection", done),
  );
  const got = { server: Buffer.alloc(0), program: Buffer.alloc(0) };
  let ended = false;
  there.on("data", (bytes: Buffer) => {
    got.server = Buffer.concat([got.server, bytes]);
  });
  program.on("data", (bytes: Buffer) => {
    got.program = Buffer.concat([got.program, bytes]);
  });
  program.on("close", () => {
    ended = true;
  });
  return {
    program,
    there,
    got,
    until: async (what: () => boolean) => {
      for (let tries = 0; !what(); tries++) {
        assert.ok(tries < 500, "it did not come");
        await new Promise((done) => setTimeout(done, 10));
      }
    },
    ended: () => ended,
  };
}

test("what plays goes through, in whatever pieces it comes", async () => {
  const { program, there, got, until } = await line();
  const sound = packet(0, Buffer.alloc(100_000, 1));
  const all = Buffer.concat([command(PLAY, ANSWER), sound, sound]);
  for (const [from, to] of [
    [0, 7],
    [7, 33],
    [33, 60_000],
    [60_000, all.length],
  ]) {
    program.write(all.subarray(from, to));
    await new Promise((done) => setTimeout(done, 5));
  }
  await until(() => got.server.length >= all.length);
  assert.ok(got.server.equals(all));
  there.write(command(2, ANSWER));
  await until(() => got.program.length > 0);
  assert.ok(got.program.equals(command(2, ANSWER)));
  program.destroy();
});

for (const [name, number] of Object.entries({
  "recording, also what others play": RECORD,
  "a look at the microphones": SOURCES,
  "a module, which would run in the server": LOAD_MODULE,
  "a command made later": 200,
}))
  test(`refused, and the server hears nothing: ${name}`, async () => {
    const { program, got, until } = await line();
    program.write(command(number, ANSWER));
    await until(() => got.program.length > 0);
    assert.ok(got.program.equals(REFUSED));
    program.write(command(PLAY, 8));
    await until(() => got.server.length > 0);
    assert.ok(got.server.equals(command(PLAY, 8)));
    program.destroy();
  });

test("one that may record does, and still loads no module", async () => {
  const { program, got, until } = await line("record");
  program.write(command(RECORD, ANSWER));
  await until(() => got.server.length > 0);
  assert.ok(got.server.equals(command(RECORD, ANSWER)));
  program.write(command(LOAD_MODULE, ANSWER));
  await until(() => got.program.length > 0);
  assert.ok(got.program.equals(REFUSED));
  program.destroy();
});

test("a refusal waits for the end of what the server is saying", async () => {
  const { program, there, got, until } = await line();
  const sound = packet(0, Buffer.alloc(50, 1));
  there.write(sound.subarray(0, 40));
  await until(() => got.program.length === 40);
  program.write(command(RECORD, ANSWER));
  program.write(command(PLAY, 8));
  await until(() => got.server.length > 0);
  there.write(sound.subarray(40));
  await until(() => got.program.length > sound.length);
  assert.ok(got.program.equals(Buffer.concat([sound, REFUSED])));
  program.destroy();
});

test("no memory is shared with the server, which nothing could look into", async () => {
  const { program, got, until } = await line();
  program.write(command(AUTH, ANSWER, 0xc0000023));
  await until(() => got.server.length > 0);
  assert.ok(got.server.equals(command(AUTH, ANSWER, 35)));
  program.destroy();
  const other = await line();
  other.program.write(packet(0, Buffer.alloc(16), 0x80000000));
  await other.until(other.ended);
  assert.equal(other.got.server.length, 0);
});

test("what is no command ends the line", async () => {
  const { program, got, until, ended } = await line();
  program.write(packet(COMMANDS, Buffer.from("x".repeat(20))));
  await until(ended);
  assert.equal(got.server.length, 0);
  program.destroy();
});

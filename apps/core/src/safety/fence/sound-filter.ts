// Stands between a program in the fence and the sound server, in a process of its own while there is sound (sound.ts).
// The server speaks PulseAudio's protocol, runs outside the fence, and does everything for everyone who reaches it:
// it records, shows the camera, and loads modules, one of which opens it to the network. What a program asks for passes
// here one packet at a time, and only what playing needs goes on, or recording too for a studio that may. The rest is
// answered as the server would refuse it.
//
// A packet is a head of five numbers (length, channel, offset in two, flags) and its content: on the channel for
// commands a list of tagged values, starting with the command and the number its answer will have; on others, sound.
import { connect, type Socket } from "node:net";

const HEAD = 20;
const COMMANDS = 0xffffffff;
/** The longest packet the server itself takes. */
const LONGEST = 16 * 1024 * 1024;
/** Flags that say the content is in memory both sides share, which this could not look into. */
const SHARED = 0xff000000;
/** "L", before a number. */
const NUMBER = 0x4c;
const REFUSED = 1;

const AUTH = 8;
/** By their numbers in PulseAudio's native-common.h. */
const PLAY: ReadonlySet<number> = new Set([
  AUTH,
  ...[9, 82, 85], // the program's name and what it says of itself
  ...[13, 20, 35], // how the server is, and to hear of changes
  ...[10, 21, 22, 36, 39], // speakers: which there are, their volume
  ...[3, 4, 46, 72, 74, 81, 84], // a stream to play: make, end and change it
  ...[12, 14, 41, 42, 43, 60], // play it to its end, pause and go on
  ...[29, 37, 69], // how loud a stream plays
]);

/** For a studio whose person agreed to it. The microphone stays as loud, or as silent, as the person has it. */
const RECORD: ReadonlySet<number> = new Set([
  ...PLAY,
  ...[11, 23, 24], // microphones, and what plays: which there are
  ...[5, 6, 47, 73, 75, 80, 83], // a recording: make, end and change it
  ...[31, 57, 58, 59], // how it is, pause and go on
]);
const ALLOWED = { play: PLAY, record: RECORD } as const;

/** What a program may do with sound. One that records can play too. */
export type Sound = keyof typeof ALLOWED;

/** Cuts what comes into packets: a command is given whole, and sound as it comes. Throws at what it cannot read. */
export class Packets {
  #rest: Buffer = Buffer.alloc(0);
  /** What is still to come of the sound it is in. */
  #left = 0;

  /** Whether another packet may be put in here. */
  get between(): boolean {
    return this.#left === 0;
  }

  *cut(chunk: Buffer): Generator<{ bytes: Buffer; command: boolean }> {
    let bytes =
      this.#rest.length === 0 ? chunk : Buffer.concat([this.#rest, chunk]);
    while (bytes.length > 0) {
      if (this.#left > 0) {
        const part = bytes.subarray(0, this.#left);
        this.#left -= part.length;
        bytes = bytes.subarray(part.length);
        yield { bytes: part, command: false };
        continue;
      }
      if (bytes.length < HEAD) break;
      const length = bytes.readUInt32BE(0);
      if (length > LONGEST || (bytes.readUInt32BE(16) & SHARED) !== 0)
        throw new Error("Not a packet that can be looked into.");
      const command = bytes.readUInt32BE(4) === COMMANDS;
      const end = command ? HEAD + length : HEAD;
      if (bytes.length < end) break;
      if (!command) this.#left = length;
      const part = bytes.subarray(0, end);
      bytes = bytes.subarray(end);
      yield { bytes: part, command };
    }
    this.#rest = bytes;
  }
}

/** The command as it may go on, or the answer that refuses it. */
export function judge(
  packet: Buffer,
  sound: Sound,
): { pass: Buffer } | { refuse: Buffer } {
  if (
    packet.length < HEAD + 10 ||
    packet[HEAD] !== NUMBER ||
    packet[HEAD + 5] !== NUMBER
  )
    throw new Error("Not a command.");
  const command = packet.readUInt32BE(HEAD + 1);
  if (!ALLOWED[sound].has(command)) {
    const refuse = Buffer.alloc(HEAD + 15);
    refuse.writeUInt32BE(15, 0);
    refuse.writeUInt32BE(COMMANDS, 4);
    refuse[HEAD] = refuse[HEAD + 5] = refuse[HEAD + 10] = NUMBER;
    packet.copy(refuse, HEAD + 6, HEAD + 6, HEAD + 10);
    refuse.writeUInt32BE(REFUSED, HEAD + 11);
    return { refuse };
  }
  if (command === AUTH) {
    if (packet.length < HEAD + 15 || packet[HEAD + 10] !== NUMBER)
      throw new Error("Not a greeting.");
    // The two highest bits offer to share memory. Without them everything comes through here.
    const pass = Buffer.from(packet);
    pass.writeUInt32BE(
      (pass.readUInt32BE(HEAD + 11) & 0x3fffffff) >>> 0,
      HEAD + 11,
    );
    return { pass };
  }
  return { pass: packet };
}

export function filter(program: Socket, server: Socket, sound: Sound): void {
  const asked = new Packets();
  const answered = new Packets();
  const refusals: Buffer[] = [];
  const send = (to: Socket, from: Socket, bytes: Buffer) => {
    if (!to.write(bytes)) from.pause();
  };
  const refuse = () => {
    if (answered.between)
      for (const answer of refusals.splice(0)) program.write(answer);
  };
  const end = () => {
    program.destroy();
    server.destroy();
  };
  const reading = (from: Socket, to: Socket, take: (chunk: Buffer) => void) => {
    from.on("data", (chunk: Buffer) => {
      try {
        take(chunk);
      } catch {
        end();
      }
    });
    to.on("drain", () => from.resume());
    from.on("error", end);
    from.on("close", end);
  };
  reading(program, server, (chunk) => {
    for (const { bytes, command } of asked.cut(chunk)) {
      const said = command ? judge(bytes, sound) : { pass: bytes };
      if ("pass" in said) send(server, program, said.pass);
      else refusals.push(said.refuse);
    }
    refuse();
  });
  reading(server, program, (chunk) => {
    for (const { bytes } of answered.cut(chunk)) {
      send(program, server, bytes);
      refuse();
    }
  });
}

/** Without a sound for this long, the process ends. */
const IDLE_MS = 30_000;

if (process.send !== undefined && import.meta.main) {
  const [server = ""] = process.argv.slice(2);
  let open = 0;
  const idle = () => setTimeout(() => process.exit(), IDLE_MS);
  let ending = idle();
  process.on("message", (sound: Sound, program: Socket | undefined) => {
    if (program === undefined) return;
    open++;
    clearTimeout(ending);
    program.once("close", () => {
      if (--open === 0) ending = idle();
    });
    filter(program, connect(server), sound);
    program.resume();
  });
  process.on("disconnect", () => process.exit());
}

// The process that holds the model for speech and writes down what it hears, one sound after another (speech.ts). It is
// apart from Core, so that the library's compiled code cannot take Core down with it, and its memory goes back with it.
import { availableParallelism } from "node:os";
import {
  type BackendInfo,
  getAvailableBackendsAsync,
  TranscribeModel,
} from "transcribe-cpp";

/** A device that can compute, as the library names it. */
export type Device = { id: string; name: string; own: boolean };
/**
 * Samples of 16 bits, 16,000 a second; or so many seconds of noise, to get ready for sounds of that length and to see how
 * quick it is; or the number of a sound that nobody waits for any more.
 */
export type Ask =
  | { n: number; samples: Uint8Array }
  | { n: number; noise: number }
  | { stop: number };
export type Answer =
  /** `card`: the graphics card it ran on, as the library says; absent on the processor. */
  | { n: number; text: string; card?: string }
  | { n: number; problem: string }
  | { cards: Device[] };

/** The model's file, and the graphics card to run it on, or none for the processor. Without a file, it tells the cards. */
const [path = "", card] = process.argv.slice(2);

const isCard = ({ deviceType }: BackendInfo) =>
  deviceType === "gpu" || deviceType === "igpu";
/** Without what makers add, as in "Intel(R) UHD Graphics" and "GeForce RTX 3050 Laptop GPU". */
const nameOf = ({ description }: BackendInfo) =>
  description.replaceAll(/\((R|TM)\)| Laptop GPU$/g, "");
const idOf = ({ deviceId, name }: BackendInfo) => deviceId ?? name;

async function load() {
  const device =
    card === undefined
      ? undefined
      : (await getAvailableBackendsAsync()).find((one) => idOf(one) === card);
  if (card !== undefined && device === undefined)
    throw new Error("It was not found any more.");
  const model = await TranscribeModel.load(
    path,
    device === undefined ? { backend: "cpu" } : { device },
  );
  // More threads than these help little.
  return {
    session: await model.createSession({
      nThreads: Math.min(4, availableParallelism()),
    }),
    ...(isCard(model.device) ? { card: nameOf(model.device) } : {}),
  };
}

if (path === "") {
  const cards = (await getAvailableBackendsAsync())
    .filter(isCard)
    .map((one) => ({
      id: idOf(one),
      name: nameOf(one),
      own: one.deviceType === "gpu",
    }));
  process.send?.({ cards } satisfies Answer);
}
const loaded = path === "" ? undefined : load();
// Whoever asks is told.
loaded?.catch(() => {});

const waiting = new Map<number, AbortController>();
let last: Promise<void> = Promise.resolve();

/** The sound as the library takes it: from -1 to 1. */
function soundOf(ask: Exclude<Ask, { stop: number }>): Float32Array {
  if ("noise" in ask)
    return Float32Array.from(
      { length: ask.noise * 16_000 },
      () => (Math.random() - 0.5) / 50,
    );
  const { buffer, byteOffset, byteLength } = ask.samples;
  const at = new DataView(buffer, byteOffset);
  const sound = new Float32Array(byteLength >> 1);
  for (let i = 0; i < sound.length; i++)
    sound[i] = at.getInt16(i * 2, true) / 0x8000;
  return sound;
}

async function hear(ask: Exclude<Ask, { stop: number }>): Promise<Answer> {
  const { n } = ask;
  const signal = waiting.get(n)?.signal;
  try {
    if (loaded === undefined) throw new Error("It has no model.");
    const sound = soundOf(ask);
    signal?.throwIfAborted();
    const { session, card } = await loaded;
    const { text } = await session.run(sound, {
      timestamps: "none",
      ...(signal === undefined ? {} : { signal }),
    });
    return {
      ...{ n, text: text.trim() },
      ...(card === undefined ? {} : { card }),
    };
  } catch (error) {
    return { n, problem: error instanceof Error ? error.message : `${error}` };
  } finally {
    waiting.delete(n);
  }
}

process.on("message", (ask: Ask) => {
  if ("stop" in ask) return waiting.get(ask.stop)?.abort();
  waiting.set(ask.n, new AbortController());
  last = last.then(async () => {
    const answer = await hear(ask);
    if (process.connected) process.send?.(answer);
  });
});
// Ended outright, with nothing to save: a usual exit waits forever when the library is at work just then.
const end = () => process.kill(process.pid, "SIGKILL");
process.on("disconnect", end);
// Core may have ended while this was starting.
if (!process.connected) end();

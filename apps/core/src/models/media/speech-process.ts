// The process that holds the model for speech and writes down what it hears, one sound after another (speech.ts). It is
// apart from Core, so that the library's compiled code cannot take Core down with it, and its memory goes back with it.
import { availableParallelism } from "node:os";
import { TranscribeModel } from "transcribe-cpp";

/** Samples of 16 bits, 16,000 a second; or the number of a sound that nobody waits for any more. */
export type Ask = { n: number; samples: Uint8Array } | { stop: number };
export type Answer =
  | { n: number; text: string }
  | { n: number; problem: string };

const [path = ""] = process.argv.slice(2);
// The processor is quick enough, and is there on every computer. More threads than these help little.
const model = TranscribeModel.load(path, { backend: "cpu" });
const session = model.then((loaded) =>
  loaded.createSession({ nThreads: Math.min(4, availableParallelism()) }),
);
// Whoever asks is told.
session.catch(() => {});

const waiting = new Map<number, AbortController>();
let last: Promise<void> = Promise.resolve();

async function hear(n: number, samples: Uint8Array): Promise<Answer> {
  const signal = waiting.get(n)?.signal;
  try {
    const at = new DataView(samples.buffer, samples.byteOffset);
    const sound = new Float32Array(samples.byteLength >> 1);
    for (let i = 0; i < sound.length; i++)
      sound[i] = at.getInt16(i * 2, true) / 0x8000;
    signal?.throwIfAborted();
    const { text } = await (await session).run(sound, {
      timestamps: "none",
      ...(signal === undefined ? {} : { signal }),
    });
    return { n, text: text.trim() };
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
    const answer = await hear(ask.n, ask.samples);
    if (process.connected) process.send?.(answer);
  });
});
// Ended outright, with nothing to save: a usual exit waits forever when the library is at work just then.
const end = () => process.kill(process.pid, "SIGKILL");
process.on("disconnect", end);
// Core may have ended while this was starting.
if (!process.connected) end();

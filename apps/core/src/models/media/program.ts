// An engine that is a program on this computer, run inside the fence by a line the owner gave. The sound is a file at
// `$SOUND`, a WAV of 16 kHz with one channel where ffmpeg is there to make it, `$LANGUAGE` is the language or `auto`,
// and what it prints is what was said. To speak it reads the text from its
// input and writes the sound to `$OUT`, in the voice `$VOICE`.
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { systemProgram } from "../../base/shared/system-programs.ts";
import { endedWith, runBash, runProgram } from "../../safety/fence/bash.ts";
import { type Engine, endingOf, type Sound, soundType } from "./engine.ts";

async function inFolder<T>(work: (folder: string) => Promise<T>): Promise<T> {
  const folder = await mkdtemp(join(tmpdir(), "workstation-sound-"));
  try {
    return await work(folder);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

/** Writes the sound into the folder, as a plain WAV where ffmpeg is there to make it. */
async function written(
  { data, type }: Sound,
  cwd: string,
  signal: AbortSignal,
): Promise<{ path: string; plain: boolean }> {
  const given = join(cwd, `given.${endingOf(type)}`);
  await writeFile(given, data, { flag: "wx" });
  const path = join(cwd, "sound.wav");
  const ffmpeg = systemProgram("ffmpeg");
  const plain =
    ffmpeg !== undefined &&
    (
      await runProgram(
        ffmpeg,
        ["-v", "error", "-i", given, "-ac", "1", "-ar", "16000", path],
        { cwd, signal },
      )
    ).code === 0;
  return { path: plain ? path : given, plain };
}

/** The sound as a WAV of 16 kHz with one channel; undefined where it cannot be made into one. */
export const plainSound = (
  sound: Sound,
  signal: AbortSignal,
): Promise<Sound | undefined> =>
  inFolder(async (cwd) => {
    const { path, plain } = await written(sound, cwd, signal);
    signal.throwIfAborted();
    return plain
      ? { data: await readFile(path), type: "audio/wav" }
      : undefined;
  });

export const programHears = (
  command: string,
): NonNullable<Engine["hears"]>["run"] => {
  return (sound, { language, signal }) =>
    inFolder(async (cwd) => {
      const { path } = await written(sound, cwd, signal);
      const { code, out, err } = await runBash(command, {
        cwd,
        signal,
        env: { SOUND: path, LANGUAGE: language ?? "auto" },
      });
      signal.throwIfAborted();
      if (code !== 0) throw new Error(endedWith(code, err.trim().slice(-600)));
      return { text: out.trim() };
    });
};

export const programSpeaks = (
  command: string,
): NonNullable<Engine["speaks"]>["run"] => {
  return (text, { voice, signal }) =>
    inFolder(async (cwd) => {
      const made = join(cwd, "out.wav");
      const { code, err } = await runBash(command, {
        cwd,
        signal,
        input: text,
        env: { OUT: made, VOICE: voice ?? "" },
      });
      signal.throwIfAborted();
      if (code !== 0) throw new Error(endedWith(code, err.trim().slice(-600)));
      const data = await readFile(made).catch(() => undefined);
      const type = data === undefined ? undefined : soundType(data);
      if (data === undefined || type === undefined)
        throw new Error("It wrote no sound to $OUT.");
      return { data, type };
    });
};

// An engine that is a program on this computer, run inside the fence by a line the owner gave. The sound is a file at
// `$SOUND`, a WAV of 16 kHz with one channel where ffmpeg is there to make it, `$LANGUAGE` is the language or `auto`,
// and what it prints is what was said. To speak it reads the text from its
// input and writes the sound to `$OUT`, in the voice `$VOICE`.
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { systemProgram } from "../../base/shared/system-programs.ts";
import { endedWith, runBash, runProgram } from "../../safety/fence/bash.ts";
import { type Engine, endingOf, soundType } from "./engine.ts";

async function inFolder<T>(work: (folder: string) => Promise<T>): Promise<T> {
  const folder = await mkdtemp(join(tmpdir(), "workstation-sound-"));
  try {
    return await work(folder);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

export const programHears = (
  command: string,
): NonNullable<Engine["hears"]>["run"] => {
  return ({ data, type }, { language, signal }) =>
    inFolder(async (cwd) => {
      const given = join(cwd, `given.${endingOf(type)}`);
      await writeFile(given, data, { flag: "wx" });
      const plain = join(cwd, "sound.wav");
      const ffmpeg = systemProgram("ffmpeg");
      const made =
        ffmpeg !== undefined &&
        (
          await runProgram(
            ffmpeg,
            ["-v", "error", "-i", given, "-ac", "1", "-ar", "16000", plain],
            { cwd, signal },
          )
        ).code === 0;
      const { code, out, err } = await runBash(command, {
        cwd,
        signal,
        env: { SOUND: made ? plain : given, LANGUAGE: language ?? "auto" },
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

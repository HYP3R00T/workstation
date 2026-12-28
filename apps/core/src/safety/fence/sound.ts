// The ways to the sound server for programs in the fence: a socket of Core's on which only what playing needs gets
// through, and one for a studio that may record too (sound-filter.ts). The filter is a process of its own, so that sound
// does not stop while Core is busy, and it runs only while something plays.
import { type ChildProcess, fork } from "node:child_process";
import { once } from "node:events";
import { createServer, type Socket } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  LITTLE_MEMORY,
  LITTLE_MEMORY_ENV,
} from "../../base/shared/little-memory.ts";
import type { Sound } from "./sound-filter.ts";

const FILTER = fileURLToPath(new URL("./sound-filter.ts", import.meta.url));

/** Where programs look for the sound server, in the folder for what runs. */
export const SOUND = "pulse/native";

/**
 * Opens a socket in the folder `at` for each thing a program may do, for the sound server of the folder `runtime`. Where
 * it cannot, there is no sound.
 */
export async function openSound(at: string, runtime: string): Promise<void> {
  let filter: ChildProcess | undefined;
  const start = () => {
    const child = fork(FILTER, [join(runtime, SOUND)], {
      execArgv: [...LITTLE_MEMORY],
      env: LITTLE_MEMORY_ENV,
      stdio: ["ignore", "ignore", "ignore", "ipc"],
    });
    const ended = () => {
      if (filter === child) filter = undefined;
    };
    child.on("error", ended);
    child.on("exit", ended);
    child.unref();
    child.channel?.unref();
    return child;
  };
  for (const sound of ["play", "record"] satisfies Sound[]) {
    const server = createServer({ pauseOnConnect: true }, (program: Socket) => {
      filter ??= start();
      filter.send(sound, program);
    });
    try {
      server.listen(join(at, sound));
      await once(server, "listening");
      server.unref();
    } catch {
      // The path of a socket has a longest length.
    }
  }
}

// The way to the sound server for programs in the fence: a socket of Core's, on which only what playing needs gets
// through (sound-filter.ts). The filter is a process of its own, so that sound does not stop while Core is busy, and it
// runs only while something plays.
import { type ChildProcess, fork } from "node:child_process";
import { once } from "node:events";
import { createServer, type Socket } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { LITTLE_MEMORY, LITTLE_MEMORY_ENV } from "../shared/little-memory.ts";

const FILTER = fileURLToPath(new URL("./sound-filter.ts", import.meta.url));

/** Where programs look for the sound server, in the folder for what runs. */
export const SOUND = "pulse/native";

/** Opens the socket at `at`, for the sound server of the folder `runtime`. Where it cannot, there is no sound. */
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
  const server = createServer({ pauseOnConnect: true }, (program: Socket) => {
    filter ??= start();
    filter.send("sound", program);
  });
  try {
    server.listen(at);
    await once(server, "listening");
    server.unref();
  } catch {
    // The path of a socket has a longest length.
  }
}

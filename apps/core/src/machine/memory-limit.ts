// Keeps a browser an agent opens from filling the memory.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { systemProgram } from "../fence/system-programs.ts";

/** What the browser and all its pages may use together. */
const MOST_MEMORY = "1500M";

/** Runs the browser in a systemd scope with a memory limit, where there is a systemd to ask. */
export function limited(command: string): [string, string[]] {
  const runtime = process.env.XDG_RUNTIME_DIR;
  const scope = systemProgram("systemd-run");
  if (
    scope === undefined ||
    runtime === undefined ||
    !existsSync(join(runtime, "systemd", "private"))
  )
    return [command, []];
  return [
    scope,
    [
      "--user",
      "--scope",
      "--quiet",
      "--collect",
      `--property=MemoryMax=${MOST_MEMORY}`,
      "--property=MemorySwapMax=0",
      command,
    ],
  ];
}

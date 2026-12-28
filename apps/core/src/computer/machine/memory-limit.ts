// Runs a program in a systemd scope of its own, where there is a systemd to ask: it does not end with what started it,
// and can be kept from filling the memory.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { systemProgram } from "../../base/shared/system-programs.ts";
import { held, isHeld } from "../../safety/fence/hold.ts";

/** What a browser an agent opens and all its pages may use together. */
const MOST_BYTES = 1500 * 1024 ** 2;

/** The command, with what comes before its arguments. `most`: the memory it may use, with all it starts. */
export function scoped(
  command: string,
  most: string | undefined,
): [string, string[]] {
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
      ...(most === undefined
        ? []
        : [`--property=MemoryMax=${most}`, "--property=MemorySwapMax=0"]),
      command,
    ],
  ];
}

/** Runs the browser with a memory limit, inside the one of all that agents run. */
export const limited = (command: string): [string, string[]] =>
  isHeld()
    ? held([command, []], {}, { memory: MOST_BYTES, whole: true })
    : scoped(command, `${MOST_BYTES}`);

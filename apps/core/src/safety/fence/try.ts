// Whether bubblewrap works on this computer, and what to do when it does not. fence.ts makes the fence with it.
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import {
  type Blocked,
  blockedBy,
  type FenceHelp,
  fenceHelp,
} from "@workstation/protocol/fence-help";
import { systemProgram } from "../../base/shared/system-programs.ts";
import { devices } from "./devices.ts";

export type NoFence = { on: false; why: string; help: FenceHelp };

/** What on this computer keeps programs from making user namespaces, if anything does. */
export const blockedHere = (): Blocked | undefined =>
  blockedBy((path) => {
    try {
      return readFileSync(path, "utf8");
    } catch {
      return undefined;
    }
  });

/** Tries bubblewrap once, and gives its path. The desktop app and scripts/install.sh try the same before they install. */
export async function tryFence(): Promise<
  { on: true; program: string } | NoFence
> {
  const program = systemProgram("bwrap");
  if (program === undefined)
    // One in a folder of the owner's would not hold: an agent could put its own in its place.
    return {
      on: false,
      why: "bubblewrap is not installed among the system's programs",
      help: fenceHelp(undefined),
    };
  const why = await new Promise<string | undefined>((resolve) => {
    execFile(
      program,
      ["--bind", "/", "/", ...devices(), "--tmpfs", tmpdir(), "--", "true"],
      { timeout: 5000 },
      (error, _out, err) =>
        resolve(error === null ? undefined : err.trim() || error.message),
    );
  });
  return why === undefined
    ? { on: true, program }
    : { on: false, why, help: fenceHelp(why, blockedHere()) };
}

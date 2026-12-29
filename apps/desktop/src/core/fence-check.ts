// Whether this computer can hold agents in the fence, looked at before anything is downloaded, and what lets it when it
// cannot. Core tries the same (apps/core, safety/fence/try.ts).
import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import {
  type Blocked,
  blockedBy,
  type FenceHelp,
  fenceHelp,
} from "@workstation/protocol/fence-help";

/** By its whole path, as Core takes it: one in a folder of the owner's could be an agent's. */
const BWRAP = "/usr/bin/bwrap";
/**
 * On Ubuntu what the app starts has the app's own permission, so bubblewrap would work here and not for a Core that
 * something else starts. As a service of the owner's it has none.
 */
const AS_SERVICE = [
  ...["/usr/bin/systemd-run", "--user", "--wait", "--pipe", "--quiet"],
  "--collect",
];

export const blockedHere = (): Blocked | undefined =>
  blockedBy((path) => {
    try {
      return readFileSync(path, "utf8");
    } catch {
      return undefined;
    }
  });

/** Undefined where the fence works. */
export async function fenceProblem(
  program = BWRAP,
): Promise<FenceHelp | undefined> {
  if (!existsSync(program)) return fenceHelp(undefined);
  const blocked = blockedHere();
  const works = [
    ...[program, "--bind", "/", "/", "--dev", "/dev", "--tmpfs", "/tmp"],
    ...["--", "true"],
  ];
  let said =
    blocked === "apparmor" ? await tried([...AS_SERVICE, ...works]) : "";
  // Without systemd for the owner it was not bubblewrap that failed.
  if (said !== undefined && !said.includes("bwrap:")) said = await tried(works);
  return said === undefined ? undefined : fenceHelp(said, blocked);
}

/** What a command said when it failed; undefined when it did not. */
const tried = ([program = "", ...args]: string[]) =>
  new Promise<string | undefined>((done) => {
    execFile(program, args, { timeout: 5000 }, (error, _out, err) =>
      done(error === null ? undefined : err.trim() || error.message),
    );
  });

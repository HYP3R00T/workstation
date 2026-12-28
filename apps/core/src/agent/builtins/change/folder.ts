// The card on which the person lets agents change a file or folder of theirs: for one conversation (tool.ts), or for good
// as a project's folder (../admin/project-folder.ts).
import { accessSync, constants, existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, resolve } from "node:path";
import { STARTS_PROGRAMS } from "@workstation/protocol";
import { realSync } from "../../../safety/fence/guard.ts";
import { whyClosed } from "../../../safety/fence/reach.ts";
import { startsIn } from "../../../safety/fence/starts.ts";

/** The real path of what an agent named, from where it works. */
export function namedPath(path: string, cwd: string): string {
  const plain = path.trim().replace(/^~(?=\/|$)/, homedir());
  return realSync(isAbsolute(plain) ? plain : resolve(cwd, plain));
}

/** As the person writes it. */
export const shortPath = (path: string): string =>
  path.replace(new RegExp(`^${RegExp.escape(realSync(homedir()))}(?=/)`), "~");

export const isFolder = (path: string): boolean =>
  statSync(path, { throwIfNoEntry: false })?.isDirectory() === true;

/** Why nobody is asked: it stays closed, or the person's own account cannot change it. */
export function cannotBe(path: string): string | undefined {
  const why = whyClosed(path);
  if (why !== undefined) return why;
  let there = path;
  while (!existsSync(there)) there = dirname(there);
  try {
    accessSync(there, constants.W_OK);
    return undefined;
  } catch {
    return "it belongs to the system, and the person changes it themselves";
  }
}

/** What a yes to a place that starts programs means. */
export const startsLine = (path: string): string[] =>
  startsIn(path) ? [STARTS_PROGRAMS] : [];

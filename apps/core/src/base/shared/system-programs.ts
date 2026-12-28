// The programs Core starts outside the fence, such as the fence itself, systemd and tar. Core's PATH begins with folders
// an agent can write, so a file it left there under one of these names would run with everything the owner has. They are
// therefore taken only from where the system keeps its programs, and started by their full path.
import { accessSync, constants, lstatSync, realpathSync } from "node:fs";
import { delimiter, dirname, isAbsolute, join } from "node:path";

const found = new Map<string, string>();

/** Whether neither the file nor a folder above it is this user's to change. */
function fixed(path: string): boolean {
  for (let at = path; ; at = dirname(at)) {
    // Its owner could make it writable first.
    if (lstatSync(at).uid === process.getuid?.()) return false;
    try {
      if (!lstatSync(at).isSymbolicLink()) {
        accessSync(at, constants.W_OK);
        return false;
      }
    } catch {
      // Not writable, as it should be.
    }
    if (at === dirname(at)) return true;
  }
}

function look(name: string): string | undefined {
  const folders = (process.env.PATH ?? "").split(delimiter).filter(isAbsolute);
  for (const folder of [...folders, "/usr/bin", "/bin"])
    try {
      const path = join(realpathSync(folder), name);
      accessSync(path, constants.X_OK);
      if (fixed(path) && fixed(realpathSync(path))) return path;
    } catch {
      // Not here.
    }
  return undefined;
}

/** The full path of a program that only the computer's administrator can change. Once found it is not looked up again. */
export function systemProgram(name: string): string | undefined {
  const path = found.get(name) ?? look(name);
  if (path !== undefined) found.set(name, path);
  return path;
}

/** The same, for what cannot go on without it. */
export function needSystemProgram(name: string): string {
  const path = systemProgram(name);
  if (path === undefined)
    throw Object.assign(
      new Error(`${name} is not installed among the system's programs.`),
      { code: "ENOENT" },
    );
  return path;
}

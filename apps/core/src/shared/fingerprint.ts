// What the owner says yes to when they let a file's command run: the file, and the files its command names, exactly as
// they are. A change in any of them asks again.
import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { resolve } from "node:path";

const MOST_FILE = 1024 * 1024;

export const sha256 = (text: string): string =>
  createHash("sha256").update(text).digest("hex");

/** The files a command names, so a change in one asks for a new yes. */
async function namedFiles(command: string, base: string): Promise<string[]> {
  const words = new Set(
    command.split(/[\s"'`;|&()<>=]+/).filter((word) => /[./]/.test(word)),
  );
  const found: string[] = [];
  for (const word of [...words].slice(0, 200)) {
    const path = resolve(base, word.replace(/^~(?=\/)/, homedir()));
    const info = await stat(path).catch(() => undefined);
    if (info?.isFile() === true && info.size <= MOST_FILE) found.push(path);
  }
  return found.sort();
}

/** The mark of a text and, where it holds a command run in `base`, of the files that names. */
export async function fingerprint(
  text: string,
  command: string | undefined,
  base: string,
): Promise<string> {
  const hash = createHash("sha256").update(text);
  if (command !== undefined)
    for (const path of await namedFiles(command, base))
      hash
        .update(`\0${path.slice(base.length)}\0`)
        .update(await readFile(path).catch(() => ""));
  return hash.digest("hex");
}

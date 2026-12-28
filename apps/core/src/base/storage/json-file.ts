// Reading a JSON file that Workstation keeps. A crash or a hand's slip can leave one that cannot be read. What it held
// must not be written over, and Core must not end with an error nobody understands. So each reader is one of two:
//
// - `readOrSetAside`, for what can be set or done again: the file is copied beside itself as `.unread`, and its owner
//   starts with nothing.
// - `readOrStop`, for what cannot, such as secrets and keys: Core stops, and says which file it is.
//
// No message says what is wrong inside the file: that would quote it, and it may hold a key.
import { copyFileSync, readFileSync } from "node:fs";

/** A file that is there and cannot be read. Its message is for the owner. */
export class DamagedFile extends Error {
  constructor(path: string, why = "is damaged") {
    super(
      `${path} ${why}. Nothing of it was changed. Put it back from a backup, or move it away to start without what it holds.`,
    );
  }
}

/** What `take` makes of the file, or undefined when there is none. Throws a `DamagedFile`; so may `take` by failing. */
export function readOrStop<T>(
  path: string,
  take: (value: unknown) => T,
): T | undefined {
  const text = textOf(path);
  if (text === undefined) return undefined;
  try {
    return take(JSON.parse(text));
  } catch {
    throw new DamagedFile(path);
  }
}

/** The same, but a damaged file is copied to `<path>.unread` and counts as none. */
export function readOrSetAside<T>(
  path: string,
  take: (value: unknown) => T,
  log: { warn(message: string): void },
): T | undefined {
  const text = textOf(path);
  if (text === undefined) return undefined;
  try {
    return take(JSON.parse(text));
  } catch {
    copyFileSync(path, `${path}.unread`);
    log.warn(
      `${path} is damaged, so what it held is not used; a copy is in ${path}.unread`,
    );
    return undefined;
  }
}

/** Its text, or undefined when there is none. */
export function textOf(path: string): string | undefined {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    if (code === "ENOENT") return undefined;
    throw new DamagedFile(path, `cannot be read (${code})`);
  }
}

/** For `take`: an object with whatever is in it. */
export function asObject<T extends object>(value: unknown): Partial<T> {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new Error("It is no object.");
  return value as Partial<T>;
}

/** For `take`: a value of each name. */
export const asRecord = <T>(value: unknown): Record<string, T> =>
  asObject<Record<string, T>>(value) as Record<string, T>;

/** For `take`: a list. */
export function asList<T>(value: unknown): T[] {
  if (!Array.isArray(value)) throw new Error("It is no list.");
  return value as T[];
}

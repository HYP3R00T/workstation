// What agents must never reach: the owner token, sign-ins, secrets, the record of what the owner agreed to, and Core's
// own database. This side keeps Core itself from reading or writing those for an agent; fence.ts keeps programs away.
//
// A link may change between a check and its use, so a file is opened first and then asked where it really is.
import { constants, readlinkSync, realpathSync } from "node:fs";
import { type FileHandle, mkdtemp, open, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";

export type Guarded = {
  /** Folders and files no agent may read or change. */
  hidden: readonly string[];
  /** Those they may read only. */
  readOnly: readonly string[];
  /** One of `readOnly`, where Core puts files down that it then uses itself. */
  staging?: string | undefined;
};

/** The owner's files that decide what runs later outside the fence, which starts.ts finds: this file is below it. */
export const startFiles: {
  now: () => {
    /** Folders and files agents may read only. */
    readOnly: readonly string[];
    /** What in those they may change all the same. */
    open: readonly string[];
  };
} = { now: () => ({ readOnly: [], open: [] }) };

/** One entry per Core in this process: tests run several. */
const guarded = new Set<Guarded>();

/** The path with every link in it followed, as far as it exists. */
export function realSync(path: string): string {
  const whole = resolve(path);
  try {
    return realpathSync(whole);
  } catch {
    const parent = dirname(whole);
    return parent === whole ? whole : join(realSync(parent), basename(whole));
  }
}

/** Guards what `paths` names until the returned function is called. */
export function guard(paths: Guarded): () => void {
  const entry = {
    hidden: paths.hidden.map(realSync),
    readOnly: paths.readOnly.map(realSync),
    staging: paths.staging,
  };
  guarded.add(entry);
  return () => guarded.delete(entry);
}

export const guardedPaths = (): Required<Omit<Guarded, "staging">> => ({
  hidden: [...new Set([...guarded].flatMap((entry) => entry.hidden))],
  readOnly: [...new Set([...guarded].flatMap((entry) => entry.readOnly))],
});

/**
 * A new folder for files Core writes and then uses. Agents run as the same user, so in the system's temporary folder
 * they could put a link in Core's way, or change what it wrote before it is used. The caller removes it.
 */
export const staged = (name: string): Promise<string> =>
  mkdtemp(
    join(
      [...guarded].findLast(({ staging }) => staging !== undefined)?.staging ??
        tmpdir(),
      `workstation-${name}-`,
    ),
  );

export const within = (path: string, folder: string): boolean =>
  path === folder ||
  path.startsWith(folder.endsWith(sep) ? folder : folder + sep);

/** A project's sandbox adds its own rule: throws for a real path that is out of reach there. */
export type Rule = (real: string, change: boolean) => void;

/** Why agents may not change a file that starts.ts found. */
export const STARTS =
  "It decides what runs on this computer outside Workstation, so agents can only read it. Do not look for a way round it: show the person the exact change you want there, and let them make it.";

export class NotForAgents extends Error {
  readonly code = "EACCES";
  constructor(path: string, change = false, why?: string) {
    super(
      why !== undefined
        ? `${path} is out of reach. ${why}`
        : change
          ? `${path} is Workstation's own: its settings, its records or the copy that runs. Agents cannot change it.`
          : `${path} holds Workstation's own keys and records. Agents cannot reach it.`,
    );
  }
}

/** Refuses a real path that is guarded. `whole` also refuses a folder that holds something guarded. */
export function refuseGuarded(
  real: string,
  {
    change = false,
    whole = false,
    rule,
  }: { change?: boolean; whole?: boolean; rule?: Rule | undefined } = {},
): void {
  rule?.(real, change);
  if (within(real, "/dev"))
    throw new NotForAgents(real, change, "Devices are not for agents.");
  const { hidden, readOnly } = guardedPaths();
  const meets = (path: string) =>
    within(real, path) || (whole && within(path, real));
  for (const path of change ? [...hidden, ...readOnly] : hidden)
    if (meets(path))
      throw new NotForAgents(real, change && !hidden.includes(path));
  if (!change) return;
  const starts = startFiles.now();
  if (starts.readOnly.some(meets) && !starts.open.includes(real))
    throw new NotForAgents(real, change, STARTS);
}

/** The real path of something that may not exist yet. */
async function real(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return realSync(path);
  }
}

/** Checks where a path leads; gives the real one. */
export async function free(
  path: string,
  options?: Parameters<typeof refuseGuarded>[1],
): Promise<string> {
  const found = await real(path);
  refuseGuarded(found, options);
  return found;
}

/** Where an open file or folder really is. */
const placeOf = (file: FileHandle, fallback: string) => {
  try {
    return readlinkSync(`/proc/self/fd/${file.fd}`);
  } catch {
    return fallback; // Not Linux.
  }
};

const steady = (file: FileHandle, fallback: string) =>
  process.platform === "linux" ? `/proc/self/fd/${file.fd}` : fallback;

/** Opens a file and passes on a path that stays that file, whatever happens to the links that led to it. */
export async function withFile<T>(
  path: string,
  change: boolean,
  use: (path: string) => Promise<T>,
  rule?: Rule,
): Promise<T> {
  const found = await free(path, { change, rule });
  const file = await open(
    found,
    constants.O_NOFOLLOW |
      constants.O_NONBLOCK |
      (change ? constants.O_WRONLY | constants.O_CREAT : constants.O_RDONLY),
    0o666,
  );
  try {
    refuseGuarded(placeOf(file, found), { change, rule });
    return await use(steady(file, found));
  } finally {
    await file.close();
  }
}

/** The same for a name in a folder, to move or remove what has it, link or not. */
export async function withName<T>(
  path: string,
  use: (path: string) => Promise<T>,
  rule?: Rule,
): Promise<T> {
  const name = basename(resolve(path));
  const parent = await free(dirname(resolve(path)));
  refuseGuarded(join(parent, name), { change: true, whole: true, rule });
  const folder = await open(
    parent,
    constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW,
  );
  try {
    refuseGuarded(join(placeOf(folder, parent), name), {
      change: true,
      whole: true,
      rule,
    });
    return await use(join(steady(folder, parent), name));
  } finally {
    await folder.close();
  }
}

/** The rule of the sandbox a folder is in, which sandbox.ts sets: this file is below it. */
export const rules: { of: (folder: string) => Rule | undefined } = {
  of: () => undefined,
};

/** Reads a file that an agent may have put there, such as a skill's, which could be a link to something guarded. */
export const readBytes = (path: string): Promise<Buffer> =>
  withFile(
    path,
    false,
    async (steadyPath) => {
      const file = await open(steadyPath, "r");
      try {
        return await file.readFile();
      } finally {
        await file.close();
      }
    },
    rules.of(dirname(path)),
  );

export const readOpen = async (path: string): Promise<string> =>
  (await readBytes(path)).toString("utf8");

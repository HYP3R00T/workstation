// The parts of the owner's folder that had another name before, moved once when Core starts. Nothing is deleted: a copy
// is kept in the machine folder's backups first, and what is at the new place already stays. See
// docs/develop/data-and-settings.md.
import { constants, existsSync } from "node:fs";
import {
  cp,
  mkdir,
  readdir,
  readFile,
  rename,
  rmdir,
  writeFile,
} from "node:fs/promises";
import { basename, join, sep } from "node:path";
import { type Logger, silentLogger } from "../logging/logger.ts";
import { given } from "../shared/given.ts";
import {
  DATA_LAYOUT,
  type DataFolder,
  GITIGNORE,
  type Home,
  noteComputer,
  prepareDataFolder,
  writePrivateFile,
} from "./home.ts";
import { asRecord, readOrSetAside } from "./json-file.ts";
import { acquireLock, type Lock } from "./lock.ts";

/** Layout 1 to 2. */
const RENAMED = [
  ["studio-code", "studio"],
  ["studios", "data"],
] as const;
/** Made again when needed. */
const REBUILT = new Set(["node_modules", ".build", ".venv", "__pycache__"]);

/** What was moved, and where the copy from before is. */
export type Moved = { folders: string[]; left: string[]; copy: string };

/** Takes the owner's folder for this Core, brings it to the layout, and makes what is missing. */
export async function openDataFolder(
  home: Home,
  data: DataFolder,
  log: Pick<Logger, "warn">,
): Promise<{ lock: Lock; moved?: Moved; newComputer: boolean }> {
  await mkdir(data.state, { recursive: true, mode: 0o700 });
  const lock = acquireLock(join(data.state, "core.lock"));
  try {
    const moved = await moveToLayout(home, data, log);
    await prepareDataFolder(data);
    const newComputer = await noteComputer(home, data, log);
    return { lock, ...given({ moved }), newComputer };
  } catch (error) {
    lock.release();
    throw error;
  }
}

/**
 * Brings the owner's folder to the layout of this Workstation. Before anything of it is open. It can stop anywhere and
 * go on at the next start: the marker is written last.
 */
export async function moveToLayout(
  home: Home,
  data: DataFolder,
  log: Pick<Logger, "warn"> = silentLogger,
): Promise<Moved | undefined> {
  const marker = readOrSetAside(data.marker, asRecord<unknown>, log);
  if (Number(marker?.layout) >= DATA_LAYOUT) return undefined;
  const old = RENAMED.filter(([from]) => existsSync(join(data.root, from)));
  const done: Moved = { folders: [], left: [], copy: "" };
  if (old.length > 0) {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    done.copy = join(home.root, "backups", `layout-1-${stamp}`);
    await mkdir(done.copy, { recursive: true, mode: 0o700 });
    for (const name of [
      ...old.map(([from]) => from),
      ...["settings", "workstation.json", ".gitignore"],
    ])
      if (existsSync(join(data.root, name)))
        await cp(join(data.root, name), join(done.copy, name), {
          recursive: true,
          verbatimSymlinks: true,
          preserveTimestamps: true,
          // Takes no time or space where the disk can share what is the same.
          mode: constants.COPYFILE_FICLONE,
          filter: (path) => !REBUILT.has(basename(path)),
        });
    for (const [from, to] of old) {
      const before = join(data.root, from);
      const after = join(data.root, to);
      if (!existsSync(after)) await rename(before, after);
      else {
        for (const name of await readdir(before))
          if (existsSync(join(after, name))) done.left.push(join(before, name));
          else await rename(join(before, name), join(after, name));
        await rmdir(before).catch(() => {});
      }
      done.folders.push(`${from} to ${to}`);
    }
    for (const name of await readdir(data.settings)) {
      if (!name.endsWith(".json")) continue;
      const path = join(data.settings, name);
      const text = await readFile(path, "utf8");
      try {
        const now = JSON.parse(text);
        const next = movedPaths(now, data.root);
        if (next !== now)
          await writePrivateFile(path, `${JSON.stringify(next, null, 2)}\n`);
      } catch {
        // Whoever reads it says what is wrong with it.
      }
    }
  }
  await completeIgnore(join(data.root, ".gitignore"));
  await writePrivateFile(
    data.marker,
    `${JSON.stringify({ ...marker, layout: DATA_LAYOUT }, null, 2)}\n`,
  );
  return old.length === 0 ? undefined : done;
}

/** Adds what git should leave alone and is not named yet. The owner's own lines stay. */
async function completeIgnore(path: string): Promise<void> {
  const now = await readFile(path, "utf8").catch(() => undefined);
  if (now === undefined) return;
  const there = new Set(now.split("\n").map((line) => line.trim()));
  const missing = GITIGNORE.split("\n").filter(
    (line) => line !== "" && !line.startsWith("#") && !there.has(line),
  );
  if (missing.length > 0)
    await writeFile(path, `${now.trimEnd()}\n${missing.join("\n")}\n`);
}

/**
 * `value` with every path into a renamed folder of `root` made the new one, or `value` itself when it names none. Only
 * where the old place is gone and the new one is there, so a folder the owner makes under an old name stays theirs.
 */
export function movedPaths<T>(value: T, root: string): T {
  const names = RENAMED.map(([from, to]) => [join(root, from), join(root, to)]);
  const change = (item: unknown): unknown => {
    if (typeof item === "string") {
      for (const [from = "", to = ""] of names)
        if (item === from || item.startsWith(from + sep)) {
          const next = to + item.slice(from.length);
          if (!existsSync(item) && existsSync(next)) return next;
        }
      return item;
    }
    if (Array.isArray(item)) {
      const next = item.map(change);
      return next.some((one, at) => one !== item[at]) ? next : item;
    }
    if (typeof item !== "object" || item === null) return item;
    const entries = Object.entries(item);
    const next = entries.map(([key, one]) => [key, change(one)] as const);
    return next.some(([, one], at) => one !== entries[at]?.[1])
      ? Object.fromEntries(next)
      : item;
  };
  return change(value) as T;
}

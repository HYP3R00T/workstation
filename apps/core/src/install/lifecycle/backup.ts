// Backups: one file with the owner's folder, a consistent copy of the conversation store, and what is worth keeping of
// this computer's own folder. Secrets go in as they are stored, encrypted, and their key does not; sign-ins, the owner
// token and settings for this computer are left out. Putting one back is restore.ts.
import { execFile, spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import {
  chmod,
  cp,
  lstat,
  mkdir,
  open,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  statfs,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import { needSystemProgram } from "../../base/shared/system-programs.ts";
import {
  copyDatabase,
  STUDIO_DATABASE,
} from "../../base/storage/database-copy.ts";
import { flush } from "../../base/storage/flush.ts";
import { copyHistory } from "../../base/storage/history.ts";
import type { DataFolder, Home } from "../../base/storage/home.ts";
import { durableVersion } from "../../models/engine/durable-info.ts";
import { gzipTo } from "./gzip.ts";

const FORMAT = 1;
export const STORE = "durable.sqlite";
const MANIFEST = "manifest.json";
const NAME =
  /^workstation-(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)(-daily|-update)?(?:-(\d+))?\.tar\.gz$/;

/** Folders that are built or installed again from what is beside them. */
/** A studio's database with the files SQLite keeps beside it. */
const DATABASE_FILE = /^(studios|data)\/[^/]+\/data\.sqlite(-wal|-shm)?$/;
const REBUILT = new Set(["node_modules", ".build", ".venv", "__pycache__"]);
/** What is kept of the machine folder, from its `core/`. */
export const MACHINE = ["secrets.json", "usage-days.json", "activity.json"];

/** What ran and what the owner agreed to. A restore never takes the place of the one that is there. */
export const RECORD = "record.sqlite";
/** How instructions, notes and settings were before: the same goes for it. */
export const HISTORY = "history";

export type Manifest = {
  format: number;
  at: number;
  /** The Pi Durable that wrote the store: an older one cannot open it. */
  pi: string;
  /** The owner's folder's name in the archive. */
  folder: string;
  files: number;
  bytes: number;
  store?: { sha256: string };
};

export type BackupFile = {
  name: string;
  at: number;
  size: number;
  daily: boolean;
  /** Made before an update. */
  update: boolean;
};

/** Why it was made, when not by hand. These are thinned out, each kind by itself. */
export type BackupKind = "daily" | "update";

const run = promisify(execFile);
const tar = (args: readonly string[]) =>
  run(needSystemProgram("tar"), args, {
    maxBuffer: 4 * 1024 * 1024,
    env: { ...process.env, LC_ALL: "C" },
  });

/**
 * How many processor cores compress. The owner waits for an update, with Core stopped; the others are made while the
 * owner works. Node's thread pool has four.
 */
const coresFor = (kind: BackupKind | undefined) => (kind === "update" ? 4 : 2);

/** Runs tar and writes the archive it makes, compressed, to the new file `to`. */
async function pack(
  args: readonly string[],
  to: string,
  cores: number,
): Promise<void> {
  const child = spawn(needSystemProgram("tar"), ["-cf", "-", ...args], {
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, LC_ALL: "C" },
  });
  let said = "";
  child.stderr.setEncoding("utf8").on("data", (text: string) => {
    // It may name every file that changed.
    said = (said + text).slice(-64 * 1024);
  });
  const ended = new Promise<number | null>((done, fail) => {
    child.on("error", fail).on("close", done);
  });
  // When writing fails, tar's output closes, and tar ends by itself.
  const [written, code] = await Promise.allSettled([
    gzipTo(child.stdout, to, cores),
    ended,
  ]);
  if (written.status === "rejected") throw written.reason;
  if (code.status === "rejected") throw code.reason;
  // 1 says that a file changed or went while it was read.
  if (code.value !== 0 && code.value !== 1)
    throw new Error(said || `tar ended with ${code.value ?? "a signal"}.`);
}

/** The backups in a folder, newest first. */
export async function listBackups(folder: string): Promise<BackupFile[]> {
  const found = [];
  for (const name of await readdir(folder).catch(() => [] as string[])) {
    const [, day, h, m, s, kind, count] = NAME.exec(name) ?? [];
    if (day === undefined) continue;
    const { size } = await stat(join(folder, name));
    found.push({
      name,
      count: Number(count ?? 1),
      at: Date.parse(`${day}T${h}:${m}:${s}Z`),
      size,
      daily: kind === "-daily",
      update: kind === "-update",
    });
  }
  return found
    .sort((a, b) => b.at - a.at || b.count - a.count)
    .map(({ count: _, ...file }) => file);
}

async function sha256(path: string): Promise<string> {
  const hash = createHash("sha256");
  await pipeline(createReadStream(path), hash);
  return hash.digest("hex");
}

const inside = (folder: string, path: string): boolean => {
  const from = relative(folder, path);
  return from === "" || (!from.startsWith("..") && !isAbsolute(from));
};

/** Every file, link and empty folder below `root`, from it, with their size together. */
async function filesOf(
  root: string,
): Promise<{ paths: string[]; databases: string[]; bytes: number }> {
  const paths: string[] = [];
  const databases: string[] = [];
  let bytes = 0;
  const walk = async (folder: string): Promise<void> => {
    const entries = await readdir(join(root, folder), { withFileTypes: true });
    if (entries.length === 0 && folder !== "") paths.push(folder);
    for (const entry of entries) {
      const path = folder === "" ? entry.name : join(folder, entry.name);
      if (entry.isDirectory()) {
        // The live store changes as it is copied; a copy of its own goes in instead.
        if (REBUILT.has(entry.name) || path === "state") continue;
        // Studios' old data and half-made copies of it.
        if (/^(studios|data)$/.test(folder) && entry.name.startsWith("."))
          continue;
        await walk(path);
      } else if (entry.isFile() || entry.isSymbolicLink()) {
        // A studio's database may change as it is copied too.
        if (DATABASE_FILE.test(path)) {
          if (path.endsWith(STUDIO_DATABASE)) databases.push(path);
          continue;
        }
        paths.push(path);
        bytes +=
          (await lstat(join(root, path)).catch(() => undefined))?.size ?? 0;
      }
    }
  };
  await walk("");
  return { paths, databases, bytes };
}

/** Makes a backup in `into` while Core may be running, then removes those of its kind beyond `keep`; returns its file. */
export async function makeBackup(options: {
  home: Home;
  data: DataFolder;
  into: string;
  kind?: BackupKind | undefined;
  keep?: number;
  /** Those that are still needed, however old. */
  spare?: readonly string[];
  now?: Date;
}): Promise<string> {
  const { home, data, into, kind } = options;
  if (inside(data.root, into))
    throw new Error("Backups cannot be kept inside the folder they are of.");
  await mkdir(into, { recursive: true, mode: 0o700 });
  const stage = join(into, `.making-${randomUUID()}`);
  try {
    await mkdir(join(stage, "machine"), { recursive: true, mode: 0o700 });
    const store = join(stage, STORE);
    const kept = existsSync(data.durable);
    if (kept) copyDatabase(data.durable, store);
    for (const name of MACHINE)
      await cp(join(home.core, name), join(stage, "machine", name)).catch(
        (error: NodeJS.ErrnoException) => {
          if (error.code !== "ENOENT") throw error;
        },
      );
    if (existsSync(home.record))
      copyDatabase(home.record, join(stage, "machine", RECORD));
    if (existsSync(join(home.history, ".git")))
      await copyHistory(home.history, join(stage, "machine", HISTORY));
    if (existsSync(home.studios))
      await cp(home.studios, join(stage, "machine/studios"), {
        recursive: true,
        verbatimSymlinks: true,
        filter: (path) => !REBUILT.has(basename(path)),
      });
    const { paths, databases, bytes } = await filesOf(data.root);
    const { bavail, bsize } = await statfs(into);
    if (bavail * bsize < bytes)
      throw new Error("There is not enough free space for a backup.");
    const now = options.now ?? new Date();
    const folder = basename(data.root);
    const copies = join(stage, "copies");
    await mkdir(copies);
    for (const path of databases) {
      await mkdir(join(copies, folder, dirname(path)), { recursive: true });
      copyDatabase(join(data.root, path), join(copies, folder, path));
    }
    const manifest: Manifest = {
      format: FORMAT,
      at: now.getTime(),
      pi: durableVersion,
      folder,
      files: paths.length + databases.length,
      bytes,
      ...(kept ? { store: { sha256: await sha256(store) } } : {}),
    };
    await writeFile(join(stage, MANIFEST), JSON.stringify(manifest, null, 2));
    await writeFile(
      join(stage, "list"),
      paths.map((path) => `${join(folder, path)}\0`).join(""),
    );
    // The name says the second. One of the same second may be a way back, so it is never replaced, and a number that has
    // been removed is not used again: the newest would then count as the oldest, and be removed at once.
    const start = `workstation-${now.toISOString().slice(0, 19).replaceAll(":", "-")}${kind === undefined ? "" : `-${kind}`}`;
    const numbers = (await readdir(into)).map((file) =>
      file === `${start}.tar.gz`
        ? 1
        : file.startsWith(`${start}-`)
          ? Number.parseInt(file.slice(start.length + 1), 10) || 0
          : 0,
    );
    const number = Math.max(0, ...numbers) + 1;
    const name = `${start}${number === 1 ? "" : `-${number}`}.tar.gz`;
    const part = join(stage, "part");
    await pack(
      [
        "-C",
        stage,
        MANIFEST,
        ...(kept ? [STORE] : []),
        "machine",
        "-C",
        copies,
        ...databases.map((path) => join(folder, path)),
        "-C",
        dirname(data.root),
        "--no-recursion",
        // A file that changes or goes while it is read does not spoil the rest.
        "--warning=no-file-changed",
        "--ignore-failed-read",
        "--null",
        "--verbatim-files-from",
        "-T",
        join(stage, "list"),
      ],
      part,
      coresFor(kind),
    );
    await chmod(part, 0o600);
    // On the disk before anything counts on it.
    const written = await open(part, "r+");
    await written.sync().finally(() => written.close());
    await rename(part, join(into, name));
    await flush(into);
    if (kind !== undefined && options.keep !== undefined)
      for (const old of (await listBackups(into))
        .filter((item) => item[kind])
        .slice(options.keep)
        .filter(
          ({ name }) => options.spare?.includes(join(into, name)) !== true,
        ))
        await rm(join(into, old.name), { force: true });
    return join(into, name);
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

const newer = (one: string, two: string): boolean =>
  one.localeCompare(two, "en", { numeric: true }) > 0;

/** Unpacks a backup into the empty folder `into` and checks all of it; throws, in plain words, when it is not whole. */
export async function unpack(file: string, into: string): Promise<Manifest> {
  let manifest: Manifest;
  try {
    const { stdout } = await tar(["-xzOf", file, MANIFEST]);
    manifest = JSON.parse(stdout) as Manifest;
  } catch {
    throw new Error("The file is damaged or is not a backup of Workstation.");
  }
  if (manifest.format !== FORMAT || newer(manifest.pi, durableVersion))
    throw new Error(
      "The backup was made by a newer Workstation. Update this one first.",
    );
  await mkdir(into, { recursive: true, mode: 0o700 });
  const { bavail, bsize } = await statfs(into);
  if (bavail * bsize < manifest.bytes * 1.1)
    throw new Error("There is not enough free space to unpack it.");
  await tar(["-xzf", file, "-C", into, "--no-same-owner"]).catch(() => {
    throw new Error("The file is damaged.");
  });
  const folder = join(into, manifest.folder);
  if (basename(folder) !== manifest.folder || !existsSync(folder))
    throw new Error("The backup has no Workstation folder in it.");
  if (manifest.store !== undefined) {
    const store = join(into, STORE);
    if (!existsSync(store) || (await sha256(store)) !== manifest.store.sha256)
      throw new Error("The conversations in the backup are damaged.");
    const db = new DatabaseSync(store, { readOnly: true });
    try {
      const [found] = db.prepare("PRAGMA integrity_check").all();
      if (Object.values(found ?? {})[0] !== "ok")
        throw new Error("The conversations in the backup are damaged.");
    } finally {
      db.close();
    }
  }
  return manifest;
}

/** Whether a backup is whole and this Workstation can use it; throws when not. Changes nothing. */
export async function checkBackup(
  file: string,
): Promise<{ at: number; files: number }> {
  const stage = join(dirname(file), `.checking-${randomUUID()}`);
  try {
    const { at, files } = await unpack(file, stage);
    return { at, files };
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

/** The lines of a report file, newest last; for the last outcome. */
export async function lastLine<T>(
  path: string,
  which: (line: string) => boolean = () => true,
): Promise<T | undefined> {
  const line = (await readFile(path, "utf8").catch(() => ""))
    .trim()
    .split("\n")
    .findLast(which);
  try {
    return line === undefined || line === ""
      ? undefined
      : (JSON.parse(line) as T);
  } catch {
    return undefined;
  }
}
